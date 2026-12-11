/**
 * Bibliothèque : état de l'application (playlist, file de lecture, préférences) et
 * orchestration des services. Aucune manipulation du DOM ici : l'UI s'abonne aux changements.
 */
import {
  addItems,
  clearAll,
  currentId,
  cycleRepeat,
  emptyQueue,
  jumpTo,
  moveItem,
  next,
  previous,
  reconcile,
  removeItem,
  reshuffleUpcoming,
  setShuffle,
  type QueueState,
} from "../core/queue";
import { guessMimeType, interpretCanPlay } from "../core/media-types";
import { clamp } from "../core/format";
import {
  DEFAULT_PREFS,
  MAX_ENTRIES,
  RemoteUrlSchema,
  parsePlaylistImport,
  type ExportEntry,
  type PlaylistExport,
  type PlayerState,
  type Prefs,
  type VideoEntry,
} from "../schemas";
import { Persistence } from "../services/persistence";
import { ThumbnailQueue, type MediaInfo } from "../services/thumbnails";
import { ensureReadPermission, matchFiles, type PickedFile } from "../services/files";
import { logDiagnostic } from "../services/diagnostics";

export type ItemStatus = "ready" | "missing" | "error";

export interface LibraryItem {
  entry: VideoEntry;
  /** Fichier disponible dans cette session (jamais persisté). */
  file?: File;
  /** Handle File System Access (Chromium), persisté pour la réassociation. */
  handle?: FileSystemFileHandle;
  status: ItemStatus;
  analyzing: boolean;
  width?: number;
  height?: number;
}

export interface AddResult {
  added: number;
  rejected: string[];
  duplicates: number;
  /** Fichiers qui correspondaient à une entrée « à réassocier » (F-33). */
  relinked: number;
}

export type PlaybackSource = { kind: "blob"; blob: Blob } | { kind: "url"; url: string };

export interface LibraryDeps {
  persistence?: Persistence | null;
  thumbnails?: {
    analyzeFile(f: Blob): Promise<MediaInfo>;
    analyzeUrl(u: string): Promise<MediaInfo>;
    clear(): void;
  };
  canPlayType?: (mime: string) => string;
  now?: () => number;
}

function defaultCanPlayType(mime: string): string {
  return document.createElement("video").canPlayType(mime);
}

const SAVE_DELAY_MS = 250;

export class Library {
  readonly items = new Map<string, LibraryItem>();
  queue: QueueState = emptyQueue();
  volume = 0.8;
  muted = false;
  prefs: Prefs = { ...DEFAULT_PREFS };

  private readonly listeners = new Set<() => void>();
  private readonly persistence: Persistence | null;
  private readonly thumbnails: NonNullable<LibraryDeps["thumbnails"]>;
  private readonly canPlayType: (mime: string) => string;
  private readonly now: () => number;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingEntries = new Set<string>();
  private generation = 0;

  constructor(deps: LibraryDeps = {}) {
    this.persistence =
      deps.persistence === undefined
        ? Persistence.available
          ? new Persistence()
          : null
        : deps.persistence;
    this.thumbnails = deps.thumbnails ?? new ThumbnailQueue();
    this.canPlayType = deps.canPlayType ?? defaultCanPlayType;
    this.now = deps.now ?? Date.now;
  }

  // ───────────────────────── Abonnement ─────────────────────────

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  // ───────────────────────── Lecture de l'état ─────────────────────────

  get current(): LibraryItem | undefined {
    const id = currentId(this.queue);
    return id === undefined ? undefined : this.items.get(id);
  }

  get size(): number {
    return this.items.size;
  }

  /** Éléments dans l'ordre manuel de la playlist. */
  ordered(): LibraryItem[] {
    return this.queue.order.flatMap((id) => {
      const item = this.items.get(id);
      return item ? [item] : [];
    });
  }

  missingItems(): LibraryItem[] {
    return this.ordered().filter((i) => i.status === "missing");
  }

  // ───────────────────────── Persistance ─────────────────────────

  async restore(): Promise<{ restored: number; rejected: number }> {
    if (!this.persistence) return { restored: 0, rejected: 0 };
    try {
      const data = await this.persistence.load();
      for (const entry of data.entries) {
        const handle = data.handles.get(entry.id);
        const item: LibraryItem = {
          entry,
          status: entry.source === "url" ? "ready" : "missing",
          analyzing: false,
        };
        if (handle) item.handle = handle;
        this.items.set(entry.id, item);
      }
      // Ordre d'ajout par défaut si l'état du lecteur est absent ou invalide.
      const ids = data.entries
        .slice()
        .sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0))
        .map((e) => e.id);
      if (data.player) {
        const { volume, muted, ...q } = data.player;
        this.queue = reconcile(q, ids);
        this.volume = volume;
        this.muted = muted;
      } else {
        this.queue = reconcile(emptyQueue(), ids);
      }
      if (data.prefs) this.prefs = data.prefs;
      // Handles dont la permission est déjà accordée : fichiers disponibles immédiatement.
      await this.resolveHandles(false);
      this.emit();
      return { restored: data.entries.length, rejected: data.rejected };
    } catch (err) {
      logDiagnostic(
        "error",
        `Restauration impossible : ${err instanceof Error ? err.message : "?"}`,
      );
      return { restored: 0, rejected: 0 };
    }
  }

  private schedulePlayerSave(): void {
    if (!this.persistence) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void this.flush();
    }, SAVE_DELAY_MS);
  }

  private markEntryDirty(id: string): void {
    this.pendingEntries.add(id);
    this.schedulePlayerSave();
  }

  /** Écrit immédiatement les modifications en attente (appelé aussi sur `pagehide`). */
  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.persistence) return;
    const ids = [...this.pendingEntries];
    this.pendingEntries.clear();
    const entries = ids.flatMap((id) => {
      const item = this.items.get(id);
      return item ? [item.entry] : [];
    });
    try {
      if (entries.length > 0) await this.persistence.putEntries(entries);
      await this.persistence.savePlayer(this.playerSnapshot());
    } catch (err) {
      logDiagnostic("error", `Sauvegarde impossible : ${err instanceof Error ? err.message : "?"}`);
    }
  }

  private playerSnapshot(): PlayerState {
    const q = this.queue;
    return {
      order: [...q.order],
      queue: [...q.queue],
      history: [...q.history],
      cursor: q.cursor,
      shuffle: q.shuffle,
      repeat: q.repeat,
      volume: this.volume,
      muted: this.muted,
    };
  }

  private setQueue(q: QueueState): void {
    if (q === this.queue) return;
    this.queue = q;
    this.schedulePlayerSave();
    this.emit();
  }

  // ───────────────────────── Ajout ─────────────────────────

  /** F-01 / F-02 / F-03 / F-04 : ajoute des fichiers après vérification du format. */
  addFiles(picked: readonly PickedFile[]): AddResult {
    const result: AddResult = { added: 0, rejected: [], duplicates: 0, relinked: 0 };
    const known = new Set(
      [...this.items.values()].map(
        (i) => `${i.entry.name}|${String(i.entry.size)}|${String(i.entry.lastModified)}`,
      ),
    );
    const ids: string[] = [];
    const gen = this.generation;
    for (const { file, handle } of picked) {
      if (this.items.size >= MAX_ENTRIES) {
        result.rejected.push(file.name);
        continue;
      }
      const key = `${file.name}|${String(file.size)}|${String(file.lastModified)}`;
      if (known.has(key)) {
        // Même fichier déjà présent : on le réassocie s'il manquait, sans doublon.
        const existing = [...this.items.values()].find(
          (i) =>
            i.entry.name === file.name &&
            i.entry.size === file.size &&
            i.entry.lastModified === file.lastModified,
        );
        if (existing?.status === "missing") {
          existing.file = file;
          existing.status = "ready";
          if (handle) existing.handle = handle;
          result.relinked++;
        } else {
          result.duplicates++;
        }
        continue;
      }
      const type = guessMimeType(file.name, file.type);
      if (interpretCanPlay(this.canPlayType(type)) === "no") {
        result.rejected.push(file.name);
        continue;
      }
      known.add(key);
      const entry: VideoEntry = {
        id: crypto.randomUUID(),
        name: file.name.slice(0, 1024) || "sans-nom",
        size: file.size,
        lastModified: Math.max(0, Math.trunc(file.lastModified)),
        type,
        source: "file",
        addedAt: this.now(),
      };
      const item: LibraryItem = { entry, file, status: "ready", analyzing: true };
      if (handle) {
        item.handle = handle;
        void this.persistence?.putHandle(entry.id, handle).catch(() => {
          logDiagnostic("warn", "Handle de fichier non persistable dans ce navigateur.");
        });
      }
      this.items.set(entry.id, item);
      ids.push(entry.id);
      this.markEntryDirty(entry.id);
      void this.thumbnails.analyzeFile(file).then((info) => {
        this.applyInfo(entry.id, info, gen);
      });
    }
    result.added = ids.length;
    if (ids.length > 0) this.setQueue(addItems(this.queue, ids));
    else if (result.relinked > 0) this.emit();
    return result;
  }

  /** F-05 : ajoute une vidéo distante (HTTPS uniquement, S-05). */
  addUrl(raw: string): { ok: true; id: string } | { ok: false; error: string } {
    const parsed = RemoteUrlSchema.safeParse(raw);
    if (!parsed.success)
      return { ok: false, error: "Adresse refusée : seules les URL https:// sont acceptées." };
    if (this.items.size >= MAX_ENTRIES) return { ok: false, error: "Playlist pleine." };
    const url = parsed.data;
    const u = new URL(url);
    const lastSegment = decodeURIComponent(u.pathname.split("/").pop() ?? "").trim();
    const name = (lastSegment || u.hostname).slice(0, 1024);
    const entry: VideoEntry = {
      id: crypto.randomUUID(),
      name,
      size: 0,
      lastModified: 0,
      type: guessMimeType(name, ""),
      source: "url",
      url,
      addedAt: this.now(),
    };
    this.items.set(entry.id, { entry, status: "ready", analyzing: true });
    this.markEntryDirty(entry.id);
    const gen = this.generation;
    void this.thumbnails.analyzeUrl(url).then((info) => {
      this.applyInfo(entry.id, info, gen);
    });
    this.setQueue(addItems(this.queue, [entry.id]));
    return { ok: true, id: entry.id };
  }

  private applyInfo(id: string, info: MediaInfo, gen: number): void {
    const item = this.items.get(id);
    if (!item || gen !== this.generation) return;
    item.analyzing = false;
    if (info.duration !== undefined) item.entry = { ...item.entry, duration: info.duration };
    if (info.thumbnail) item.entry = { ...item.entry, thumbnail: info.thumbnail };
    if (info.width !== undefined) item.width = info.width;
    if (info.height !== undefined) item.height = info.height;
    this.markEntryDirty(id);
    this.emit();
  }

  /** Mise à jour de métadonnées découvertes pendant la lecture (durée, dimensions). */
  updateMediaInfo(id: string, info: { duration?: number; width?: number; height?: number }): void {
    const item = this.items.get(id);
    if (!item) return;
    let changed = false;
    if (
      info.duration !== undefined &&
      Number.isFinite(info.duration) &&
      item.entry.duration !== info.duration
    ) {
      item.entry = { ...item.entry, duration: info.duration };
      this.markEntryDirty(id);
      changed = true;
    }
    if (info.width && item.width !== info.width) {
      item.width = info.width;
      item.height = info.height;
      changed = true;
    }
    if (changed) this.emit();
  }

  // ───────────────────────── Playlist ─────────────────────────

  /** F-27 */
  async remove(id: string): Promise<void> {
    if (!this.items.delete(id)) return;
    this.pendingEntries.delete(id);
    this.setQueue(removeItem(this.queue, id));
    await this.persistence?.deleteEntry(id).catch(() => undefined);
  }

  /** F-27 : vide la playlist (les préférences sont conservées). */
  async clear(): Promise<void> {
    this.generation++;
    this.thumbnails.clear();
    this.items.clear();
    this.pendingEntries.clear();
    this.queue = clearAll(this.queue);
    this.emit();
    await this.persistence?.replaceAll([], this.playerSnapshot()).catch(() => undefined);
  }

  /** F-26 */
  move(from: number, to: number): void {
    this.setQueue(moveItem(this.queue, from, to));
  }

  // ───────────────────────── Lecture ─────────────────────────

  toggleShuffle(): void {
    this.setQueue(setShuffle(this.queue, !this.queue.shuffle));
  }

  reshuffle(): void {
    this.setQueue(reshuffleUpcoming(this.queue));
  }

  cycleRepeat(): void {
    this.setQueue(cycleRepeat(this.queue));
  }

  /** Avance dans la file. Renvoie faux si la lecture doit s'arrêter. */
  next(): boolean {
    const r = next(this.queue);
    this.setQueue(r.state);
    return !r.ended;
  }

  /** Renvoie vrai si l'UI doit revenir au début de la vidéo courante. */
  previous(currentTime: number): boolean {
    const r = previous(this.queue, currentTime);
    this.setQueue(r.state);
    return r.restart;
  }

  /** Lecture d'une vidéo choisie dans la playlist (en shuffle, sans casser le tirage). */
  play(id: string): void {
    this.setQueue(jumpTo(this.queue, id));
  }

  /** Positionne le curseur sur la première vidéo si rien n'est sélectionné. */
  ensureCurrent(): LibraryItem | undefined {
    if (currentId(this.queue) === undefined && this.queue.queue.length > 0) {
      this.setQueue({ ...this.queue, cursor: 0 });
    }
    return this.current;
  }

  setVolume(volume: number, muted: boolean): void {
    const v = clamp(volume, 0, 1);
    if (v === this.volume && muted === this.muted) return;
    this.volume = v;
    this.muted = muted;
    this.schedulePlayerSave();
    this.emit();
  }

  setPrefs(patch: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    void this.persistence?.savePrefs(this.prefs).catch(() => undefined);
    this.emit();
  }

  /** F-31 : position de reprise (on ne la garde pas trop près du début ou de la fin). */
  saveResume(id: string, time: number, duration: number): void {
    const item = this.items.get(id);
    if (!item || !Number.isFinite(time)) return;
    const meaningful = time > 5 && (!Number.isFinite(duration) || time < duration - 5);
    const resumeAt = meaningful ? Math.floor(time) : undefined;
    if (item.entry.resumeAt === resumeAt) return;
    const { resumeAt: _old, ...rest } = item.entry;
    item.entry = resumeAt === undefined ? rest : { ...rest, resumeAt };
    this.markEntryDirty(id);
  }

  markError(id: string): void {
    const item = this.items.get(id);
    if (!item || item.status === "error") return;
    item.status = "error";
    this.emit();
  }

  /** Source de lecture de l'élément courant, en récupérant le fichier via son handle si besoin. */
  async sourceFor(item: LibraryItem): Promise<PlaybackSource | undefined> {
    if (item.entry.source === "url" && item.entry.url) return { kind: "url", url: item.entry.url };
    if (item.file) return { kind: "blob", blob: item.file };
    if (item.handle && (await ensureReadPermission(item.handle, false))) {
      item.file = await item.handle.getFile();
      item.status = "ready";
      this.emit();
      return { kind: "blob", blob: item.file };
    }
    return undefined;
  }

  // ───────────────────────── Réassociation (F-33) ─────────────────────────

  /**
   * Chromium : retrouve les fichiers via les handles stockés. Avec `request`, demande la
   * permission (doit suivre un geste utilisateur) ; un refus laisse l'élément « à réassocier ».
   */
  async resolveHandles(request: boolean): Promise<number> {
    let resolved = 0;
    for (const item of this.items.values()) {
      if (item.status !== "missing" || !item.handle) continue;
      try {
        if (await ensureReadPermission(item.handle, request)) {
          const file = await item.handle.getFile();
          if (file.size === item.entry.size && file.name === item.entry.name) {
            item.file = file;
            item.status = "ready";
            resolved++;
          }
        }
      } catch {
        // Fichier déplacé / supprimé, ou activation utilisateur épuisée : reste « à réassocier ».
      }
    }
    if (resolved > 0) this.emit();
    return resolved;
  }

  /** Firefox / Safari : association des fichiers re-sélectionnés par (nom, taille, date). */
  reassociate(files: readonly File[]): number {
    const missing = this.missingItems().map((i) => ({ ...i.entry }));
    const matched = matchFiles(missing, files);
    for (const [id, file] of matched) {
      const item = this.items.get(id);
      if (item) {
        item.file = file;
        item.status = "ready";
        if (item.entry.duration === undefined || item.entry.thumbnail === undefined) {
          item.analyzing = true;
          const gen = this.generation;
          void this.thumbnails.analyzeFile(file).then((info) => {
            this.applyInfo(id, info, gen);
          });
        }
      }
    }
    if (matched.size > 0) this.emit();
    return matched.size;
  }

  // ───────────────────────── Export / import (F-35) ─────────────────────────

  exportPlaylist(): PlaylistExport {
    const entries: ExportEntry[] = this.ordered().map(({ entry }) => {
      const { thumbnail: _t, resumeAt: _r, ...rest } = entry;
      return rest;
    });
    return {
      format: "shuffle-playlist",
      version: 1,
      exportedAt: new Date(this.now()).toISOString(),
      entries,
    };
  }

  async importPlaylist(
    text: string,
  ): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
    const result = parsePlaylistImport(text);
    if (!result.ok) return result;
    this.generation++;
    this.thumbnails.clear();
    this.items.clear();
    this.pendingEntries.clear();
    const ids: string[] = [];
    for (const e of result.playlist.entries) {
      const entry: VideoEntry = { ...e };
      this.items.set(entry.id, {
        entry,
        status: entry.source === "url" ? "ready" : "missing",
        analyzing: false,
      });
      ids.push(entry.id);
    }
    const base = reconcile({ ...clearAll(this.queue), shuffle: false }, ids);
    this.queue = this.queue.shuffle ? setShuffle(base, true) : base;
    this.emit();
    await this.persistence
      ?.replaceAll(
        [...this.items.values()].map((i) => i.entry),
        this.playerSnapshot(),
      )
      .catch(() => undefined);
    return { ok: true, count: ids.length };
  }

  // ───────────────────────── Effacement (F-34) ─────────────────────────

  async eraseEverything(): Promise<void> {
    this.generation++;
    this.thumbnails.clear();
    clearTimeout(this.saveTimer);
    this.items.clear();
    this.pendingEntries.clear();
    this.queue = emptyQueue();
    this.volume = 0.8;
    this.muted = false;
    this.prefs = { ...DEFAULT_PREFS };
    await this.persistence?.eraseEverything();
    this.emit();
  }
}
