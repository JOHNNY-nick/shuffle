/**
 * Lecteur (F-10 → F-15, F-25, F-31) et vue cinéma plein écran (direction C).
 */
import { formatTime, percent, prettyTitle } from "../core/format";
import { drawPosition, recentHistory, upcoming } from "../core/queue";
import type { Library, LibraryItem } from "../app/library";
import type { ObjectUrlRegistry } from "../services/object-urls";
import { cspViolationCount, logDiagnostic, outboundRequestCount } from "../services/diagnostics";
import { byId, h, setText } from "./dom";
import { setIcon } from "./icons";
import type { Toasts } from "./toasts";

const RESUME_SAVE_INTERVAL_MS = 5000;
const SEEK_STEP_S = 5;
const VOLUME_STEP = 0.05;
const IDLE_DELAY_MS = 2500;

export interface PlayerCallbacks {
  requestRelink(): void;
  cspActive(): boolean | undefined;
}

export class PlayerView {
  readonly video: HTMLVideoElement;
  private readonly stage: HTMLElement;
  private readonly el: Record<string, HTMLElement>;
  private loadedId: string | undefined;
  private showingMissing = false;
  private loadSeq = 0;
  private wantPlay = false;
  private consecutiveErrors = 0;
  private lastResumeSave = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    root: Document,
    private readonly library: Library,
    private readonly urls: ObjectUrlRegistry,
    private readonly toasts: Toasts,
    private readonly cb: PlayerCallbacks,
  ) {
    this.video = byId(root, "#video", HTMLVideoElement);
    this.stage = byId(root, "#stage");
    const ids = [
      "stage-empty",
      "stage-missing",
      "stage-meta",
      "resume-prompt",
      "resume-text",
      "time-current",
      "time-duration",
      "seek",
      "btn-shuffle",
      "btn-prev",
      "btn-play",
      "btn-next",
      "btn-repeat",
      "repeat-label",
      "btn-mute",
      "volume",
      "rate",
      "btn-pip",
      "btn-fullscreen",
      "btn-help",
      "btn-resume",
      "btn-restart",
      "btn-stage-relink",
      "cinema-draw",
      "cinema-title",
      "cinema-time",
      "cinema-duration",
      "cinema-fill",
      "cinema-history",
      "cinema-next",
      "cinema-diag-text",
      "cine-prev",
      "cine-play",
      "cine-next",
      "cine-reshuffle",
    ];
    this.el = Object.fromEntries(ids.map((id) => [id, byId(root, `#${id}`)]));

    setIcon(this.btn("btn-shuffle"), "shuffle");
    setIcon(this.btn("btn-prev"), "prev");
    setIcon(this.btn("btn-play"), "play", 20);
    setIcon(this.btn("btn-next"), "next");
    setIcon(this.btn("btn-repeat"), "repeat");
    setIcon(this.btn("btn-mute"), "volume");
    setIcon(this.btn("btn-pip"), "pip");
    setIcon(this.btn("btn-fullscreen"), "fullscreen");
    setIcon(this.btn("btn-help"), "keyboard");
    setIcon(this.btn("cine-prev"), "prev");
    setIcon(this.btn("cine-play"), "play", 22);
    setIcon(this.btn("cine-next"), "next");

    this.video.volume = library.volume;
    this.video.muted = library.muted;
    this.btn("btn-pip").hidden = !document.pictureInPictureEnabled;
    this.bindEvents();
  }

  private btn(id: string): HTMLButtonElement {
    return this.el[id] as HTMLButtonElement;
  }

  private input(id: string): HTMLInputElement {
    return this.el[id] as HTMLInputElement;
  }

  // ───────────────────────── Actions publiques (boutons + raccourcis) ─────────────────────────

  togglePlay(): void {
    const item = this.library.current ?? this.library.ensureCurrent();
    if (!item) {
      this.toasts.show("Ajoutez d'abord des vidéos.");
      return;
    }
    if (item.status === "missing") {
      this.cb.requestRelink();
      return;
    }
    if (this.loadedId !== item.entry.id) {
      this.wantPlay = true;
      this.sync();
      return;
    }
    if (this.video.paused || this.video.ended) {
      this.wantPlay = true;
      this.safePlay();
    } else {
      this.wantPlay = false;
      this.video.pause();
    }
  }

  playId(id: string): void {
    this.wantPlay = true;
    if (this.library.current?.entry.id === id && this.loadedId === id) {
      this.safePlay();
      return;
    }
    this.library.play(id);
  }

  next(): void {
    this.wantPlay = this.wantPlay || !this.video.paused;
    const before = this.library.current?.entry.id;
    if (!this.library.next()) {
      this.toasts.show("Fin de la file de lecture.");
      return;
    }
    if (this.library.current?.entry.id === before) this.restartCurrent();
  }

  previous(): void {
    this.wantPlay = this.wantPlay || !this.video.paused;
    if (this.library.previous(this.video.currentTime)) this.restartCurrent();
  }

  seekBy(delta: number): void {
    if (!this.hasMedia()) return;
    const d = Number.isFinite(this.video.duration) ? this.video.duration : Infinity;
    this.video.currentTime = Math.min(d, Math.max(0, this.video.currentTime + delta));
  }

  seekStep(direction: 1 | -1): void {
    this.seekBy(direction * SEEK_STEP_S);
  }

  volumeStep(direction: 1 | -1): void {
    this.video.muted = false;
    this.video.volume = Math.min(
      1,
      Math.max(0, Math.round((this.video.volume + direction * VOLUME_STEP) * 100) / 100),
    );
    this.toasts.announce(`Volume ${String(percent(this.video.volume))} %`);
  }

  toggleMute(): void {
    this.video.muted = !this.video.muted;
  }

  async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.stage.requestFullscreen({ navigationUI: "hide" });
    } catch {
      this.toasts.show("Plein écran indisponible dans ce contexte.", "error");
    }
  }

  async togglePip(): Promise<void> {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (this.hasMedia()) await this.video.requestPictureInPicture();
    } catch {
      this.toasts.show("Image dans l'image indisponible pour cette vidéo.", "error");
    }
  }

  // ───────────────────────── Synchronisation avec la bibliothèque ─────────────────────────

  sync(): void {
    const q = this.library.queue;
    const shuffleBtn = this.btn("btn-shuffle");
    shuffleBtn.setAttribute("aria-pressed", String(q.shuffle));
    shuffleBtn.title = q.shuffle ? "Mode aléatoire activé (S)" : "Mode aléatoire désactivé (S)";

    const repeatBtn = this.btn("btn-repeat");
    const repeatText = {
      off: "Répétition désactivée",
      all: "Répéter la playlist",
      one: "Répéter cette vidéo",
    }[q.repeat];
    setIcon(repeatBtn, q.repeat === "one" ? "repeatOne" : "repeat");
    repeatBtn.classList.toggle("is-active", q.repeat !== "off");
    repeatBtn.title = `${repeatText} (R)`;
    setText(this.el["repeat-label"] as HTMLElement, repeatText);
    this.video.loop = q.repeat === "one";

    const empty = this.library.size === 0;
    for (const id of ["btn-prev", "btn-next", "btn-shuffle", "btn-repeat"])
      this.btn(id).disabled = empty;
    const rateSel = this.el["rate"] as HTMLSelectElement;
    if (rateSel.value !== String(this.library.prefs.playbackRate))
      rateSel.value = String(this.library.prefs.playbackRate);
    this.video.defaultPlaybackRate = this.library.prefs.playbackRate;
    this.video.playbackRate = this.library.prefs.playbackRate;

    const item = this.library.current;
    if (item?.entry.id !== this.loadedId || (this.showingMissing && item?.status !== "missing")) {
      void this.load(item);
    }
    this.renderCinema();
  }

  private async load(item: LibraryItem | undefined): Promise<void> {
    const seq = ++this.loadSeq;
    this.hideResume();
    this.loadedId = item?.entry.id;
    if (!item) {
      this.detach();
      this.stage.classList.remove("has-video");
      (this.el["stage-missing"] as HTMLElement).hidden = true;
      this.showingMissing = false;
      setText(this.el["stage-meta"] as HTMLElement, "");
      this.updateTime();
      return;
    }
    const source = await this.library.sourceFor(item).catch(() => undefined);
    if (seq !== this.loadSeq) return;
    if (!source) {
      this.detach();
      this.stage.classList.add("has-video");
      (this.el["stage-missing"] as HTMLElement).hidden = false;
      this.showingMissing = true;
      setText(this.el["stage-meta"] as HTMLElement, item.entry.name);
      return;
    }
    this.showingMissing = false;
    (this.el["stage-missing"] as HTMLElement).hidden = true;
    this.stage.classList.add("has-video");
    if (source.kind === "blob") {
      this.video.src = this.urls.set("playback", source.blob);
    } else {
      this.urls.revoke("playback");
      this.video.src = source.url;
    }
    this.video.playbackRate = this.library.prefs.playbackRate;
    setText(this.el["stage-meta"] as HTMLElement, item.entry.name);
    const resumeAt = item.entry.resumeAt;
    if (resumeAt !== undefined && resumeAt > 0) this.showResume(resumeAt);
    if (this.wantPlay) this.safePlay();
  }

  private detach(): void {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.urls.revoke("playback");
  }

  private hasMedia(): boolean {
    return this.video.currentSrc !== "" && this.video.readyState > 0;
  }

  private safePlay(): void {
    this.video.play().catch((err: unknown) => {
      if (err instanceof DOMException && err.name === "AbortError") return; // source changée entre-temps
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.wantPlay = false;
        return; // lecture automatique bloquée : l'utilisateur cliquera sur Lecture
      }
      logDiagnostic("warn", `Lecture refusée : ${err instanceof Error ? err.message : "?"}`);
    });
  }

  private restartCurrent(): void {
    this.video.currentTime = 0;
    if (this.wantPlay) this.safePlay();
  }

  // ───────────────────────── Reprise (F-31) ─────────────────────────

  private showResume(at: number): void {
    setText(this.el["resume-text"] as HTMLElement, `Reprendre à ${formatTime(at)} ?`);
    const prompt = this.el["resume-prompt"] as HTMLElement;
    prompt.dataset["at"] = String(at);
    prompt.hidden = false;
  }

  private hideResume(): void {
    (this.el["resume-prompt"] as HTMLElement).hidden = true;
  }

  private saveResume(force = false): void {
    const id = this.loadedId;
    if (id === undefined || !this.hasMedia()) return;
    const now = Date.now();
    if (!force && now - this.lastResumeSave < RESUME_SAVE_INTERVAL_MS) return;
    this.lastResumeSave = now;
    this.library.saveResume(id, this.video.currentTime, this.video.duration);
  }

  // ───────────────────────── Affichage du temps ─────────────────────────

  private updateTime(): void {
    const t = this.video.currentTime;
    const d = this.video.duration;
    const known = Number.isFinite(d) && d > 0;
    const seek = this.input("seek");
    seek.disabled = !known;
    seek.max = known ? String(d) : "0";
    seek.value = String(t);
    const pct = known ? `${String((t / d) * 100)}%` : "0%";
    seek.style.setProperty("--progress", pct);
    seek.setAttribute(
      "aria-valuetext",
      `${formatTime(t)} sur ${formatTime(known ? d : undefined)}`,
    );
    setText(this.el["time-current"] as HTMLElement, formatTime(t));
    setText(
      this.el["time-duration"] as HTMLElement,
      formatTime(known ? d : this.library.current?.entry.duration),
    );
    setText(this.el["cinema-time"] as HTMLElement, formatTime(t));
    setText(this.el["cinema-duration"] as HTMLElement, formatTime(known ? d : undefined));
    (this.el["cinema-fill"] as HTMLElement).style.setProperty("--progress", pct);
  }

  private updatePlayState(): void {
    const playing = !this.video.paused && !this.video.ended;
    const label = playing ? "Pause" : "Lecture";
    for (const id of ["btn-play", "cine-play"]) {
      const b = this.btn(id);
      setIcon(b, playing ? "pause" : "play", id === "btn-play" ? 20 : 22);
      b.setAttribute("aria-label", label);
    }
  }

  private updateVolume(): void {
    const vol = this.input("volume");
    const v = this.video.muted ? 0 : this.video.volume;
    vol.value = String(v);
    vol.style.setProperty("--progress", `${String(v * 100)}%`);
    vol.setAttribute("aria-valuetext", this.video.muted ? "Son coupé" : `${String(percent(v))} %`);
    const mute = this.btn("btn-mute");
    setIcon(mute, this.video.muted || v === 0 ? "muted" : "volume");
    mute.setAttribute("aria-label", this.video.muted ? "Rétablir le son" : "Couper le son");
    mute.setAttribute("aria-pressed", String(this.video.muted));
  }

  // ───────────────────────── Vue cinéma ─────────────────────────

  renderCinema(): void {
    const q = this.library.queue;
    const item = this.library.current;
    const pos = drawPosition(q);
    setText(
      this.el["cinema-draw"] as HTMLElement,
      item
        ? `${q.shuffle ? "Tirage" : "Vidéo"} ${String(pos.index)} sur ${String(pos.total)}${q.shuffle ? " · sans répétition" : ""}`
        : "",
    );
    setText(this.el["cinema-title"] as HTMLElement, item ? prettyTitle(item.entry.name) : "");
    this.fillList(this.el["cinema-history"] as HTMLElement, recentHistory(q, 3));
    this.fillList(this.el["cinema-next"] as HTMLElement, upcoming(q, 3));
    const csp = this.cb.cspActive();
    const cspText =
      csp === undefined ? "CSP : vérification…" : csp ? "CSP stricte active" : "CSP non détectée";
    const out = outboundRequestCount();
    const violations = cspViolationCount();
    setText(
      this.el["cinema-diag-text"] as HTMLElement,
      `${cspText} · ${String(out)} requête${out > 1 ? "s" : ""} sortante${out > 1 ? "s" : ""}` +
        `${violations > 0 ? ` · ${String(violations)} violation(s) CSP` : ""} · Aléa : crypto.getRandomValues`,
    );
  }

  private fillList(list: HTMLElement, ids: readonly string[]): void {
    const nodes = ids.flatMap((id) => {
      const it = this.library.items.get(id);
      if (!it) return [];
      return [
        h("li", {}, h("span", {}, it.entry.name), h("span", {}, formatTime(it.entry.duration))),
      ];
    });
    if (nodes.length === 0) nodes.push(h("li", {}, h("span", {}, "—")));
    list.replaceChildren(...nodes);
  }

  private poke(): void {
    this.stage.classList.remove("is-idle");
    clearTimeout(this.idleTimer);
    if (document.fullscreenElement === this.stage && !this.video.paused) {
      this.idleTimer = setTimeout(() => {
        this.stage.classList.add("is-idle");
      }, IDLE_DELAY_MS);
    }
  }

  // ───────────────────────── Événements ─────────────────────────

  private bindEvents(): void {
    const v = this.video;
    v.addEventListener("play", () => {
      this.updatePlayState();
      this.poke();
    });
    v.addEventListener("pause", () => {
      this.updatePlayState();
      this.saveResume(true);
      this.poke();
    });
    v.addEventListener("playing", () => {
      this.consecutiveErrors = 0;
      this.hideResumeAfterProgress();
    });
    v.addEventListener("timeupdate", () => {
      this.updateTime();
      this.saveResume();
    });
    v.addEventListener("durationchange", () => {
      this.updateTime();
    });
    v.addEventListener("loadedmetadata", () => {
      this.updateTime();
      const id = this.loadedId;
      if (id === undefined) return;
      this.library.updateMediaInfo(id, {
        duration: v.duration,
        width: v.videoWidth,
        height: v.videoHeight,
      });
      const item = this.library.items.get(id);
      if (item) {
        const dims = v.videoWidth > 0 ? ` · ${String(v.videoWidth)}×${String(v.videoHeight)}` : "";
        const kind = item.entry.type.split("/")[1]?.toUpperCase() ?? "";
        setText(
          this.el["stage-meta"] as HTMLElement,
          `${item.entry.name}${dims}${kind ? ` · ${kind}` : ""}`,
        );
      }
    });
    v.addEventListener("volumechange", () => {
      this.updateVolume();
      this.library.setVolume(v.volume, v.muted);
    });
    v.addEventListener("ended", () => {
      const id = this.loadedId;
      if (id !== undefined) this.library.saveResume(id, 0, v.duration);
      this.wantPlay = true;
      const before = this.library.current?.entry.id;
      if (!this.library.next()) {
        this.wantPlay = false;
        this.toasts.show("Fin de la file de lecture.");
      } else if (this.library.current?.entry.id === before) {
        this.restartCurrent();
      }
    });
    v.addEventListener("error", () => {
      const id = this.loadedId;
      if (id === undefined || !v.getAttribute("src")) return;
      const item = this.library.items.get(id);
      this.library.markError(id);
      this.toasts.show(
        `Impossible de lire « ${item?.entry.name ?? "?"} » : format non pris en charge ou fichier endommagé.`,
        "error",
      );
      logDiagnostic("error", `Erreur média (code ${String(v.error?.code ?? "?")})`);
      this.consecutiveErrors++;
      // Passage automatique à la suivante, sans boucle infinie si tout est illisible (T10).
      if (this.wantPlay && this.consecutiveErrors < this.library.queue.queue.length) {
        if (!this.library.next()) this.wantPlay = false;
      } else {
        this.wantPlay = false;
      }
    });

    this.btn("btn-play").addEventListener("click", () => {
      this.togglePlay();
    });
    this.btn("cine-play").addEventListener("click", () => {
      this.togglePlay();
    });
    this.btn("btn-next").addEventListener("click", () => {
      this.next();
    });
    this.btn("cine-next").addEventListener("click", () => {
      this.next();
    });
    this.btn("btn-prev").addEventListener("click", () => {
      this.previous();
    });
    this.btn("cine-prev").addEventListener("click", () => {
      this.previous();
    });
    this.btn("btn-shuffle").addEventListener("click", () => {
      this.library.toggleShuffle();
      this.toasts.announce(
        this.library.queue.shuffle ? "Mode aléatoire activé" : "Mode aléatoire désactivé",
      );
    });
    this.btn("cine-reshuffle").addEventListener("click", () => {
      this.library.reshuffle();
      this.toasts.announce("Nouveau tirage effectué");
    });
    this.btn("btn-repeat").addEventListener("click", () => {
      this.library.cycleRepeat();
    });
    this.btn("btn-mute").addEventListener("click", () => {
      this.toggleMute();
    });
    this.btn("btn-fullscreen").addEventListener("click", () => {
      void this.toggleFullscreen();
    });
    this.btn("btn-pip").addEventListener("click", () => {
      void this.togglePip();
    });
    this.btn("btn-resume").addEventListener("click", () => {
      const at = Number((this.el["resume-prompt"] as HTMLElement).dataset["at"]);
      if (Number.isFinite(at)) v.currentTime = at;
      this.hideResume();
      this.wantPlay = true;
      this.safePlay();
    });
    this.btn("btn-restart").addEventListener("click", () => {
      this.hideResume();
      v.currentTime = 0;
      this.wantPlay = true;
      this.safePlay();
    });
    this.btn("btn-stage-relink").addEventListener("click", () => {
      this.cb.requestRelink();
    });

    const seek = this.input("seek");
    seek.addEventListener("input", () => {
      v.currentTime = Number(seek.value);
      this.updateTime();
    });
    const vol = this.input("volume");
    vol.addEventListener("input", () => {
      v.muted = false;
      v.volume = Number(vol.value);
    });
    const rate = this.el["rate"] as HTMLSelectElement;
    rate.addEventListener("change", () => {
      const r = Number(rate.value);
      if ([0.5, 0.75, 1, 1.25, 1.5, 2].includes(r)) {
        this.library.setPrefs({ playbackRate: r as 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2 });
      }
    });

    // Clic sur la vidéo : lecture / pause. Double-clic : plein écran.
    v.addEventListener("click", () => {
      this.togglePlay();
    });
    v.addEventListener("dblclick", () => {
      void this.toggleFullscreen();
    });

    document.addEventListener("fullscreenchange", () => {
      const fs = document.fullscreenElement === this.stage;
      const b = this.btn("btn-fullscreen");
      setIcon(b, fs ? "exitFullscreen" : "fullscreen");
      b.setAttribute("aria-label", fs ? "Quitter le plein écran" : "Plein écran (mode cinéma)");
      this.renderCinema();
      this.poke();
    });
    this.stage.addEventListener("pointermove", () => {
      this.poke();
    });
    this.stage.addEventListener("focusin", () => {
      this.poke();
    });

    this.updatePlayState();
    this.updateVolume();
    this.updateTime();
  }

  private hideResumeAfterProgress(): void {
    const prompt = this.el["resume-prompt"] as HTMLElement;
    if (prompt.hidden) return;
    const seq = this.loadSeq;
    setTimeout(() => {
      if (seq === this.loadSeq) prompt.hidden = true;
    }, 8000);
  }
}
