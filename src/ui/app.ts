/** Assemblage de l'interface : relie la bibliothèque, les vues et les entrées utilisateur. */
import { formatTime } from "../core/format";
import type { Library, AddResult } from "../app/library";
import { ObjectUrlRegistry } from "../services/object-urls";
import {
  pickDirectoryWithHandles,
  pickFilesWithHandles,
  supportsDirectoryPicker,
  supportsFileSystemAccess,
  videoFilesOnly,
  type PickedFile,
} from "../services/files";
import { logDiagnostic, onDiagnosticsChange } from "../services/diagnostics";
import { MAX_IMPORT_BYTES } from "../schemas";
import { byId, setText } from "./dom";
import { confirmDialog, openModal, wireCloseButtons } from "./dialogs";
import { bindDropzone } from "./dropzone";
import { icon, setIcon } from "./icons";
import { PlayerView } from "./player-view";
import { PlaylistView } from "./playlist-view";
import { SettingsView, applyTheme } from "./settings-view";
import { bindShortcuts } from "./shortcuts";
import { Toasts } from "./toasts";

export function mountApp(root: Document, library: Library): void {
  const urls = new ObjectUrlRegistry();
  const toasts = new Toasts(byId(root, "#toasts"), byId(root, "#announcer"));
  const settings = new SettingsView(root, library, urls);

  const inputFiles = byId(root, "#input-files", HTMLInputElement);
  const inputFolder = byId(root, "#input-folder", HTMLInputElement);
  const inputRelink = byId(root, "#input-relink", HTMLInputElement);
  const inputImport = byId(root, "#input-import", HTMLInputElement);

  // ───────────── Réassociation (F-33) ─────────────
  async function relink(): Promise<void> {
    const hasHandles = library.missingItems().some((i) => i.handle);
    if (hasHandles) {
      const n = await library.resolveHandles(true);
      if (n > 0) toasts.show(`${String(n)} fichier(s) retrouvé(s).`);
      if (library.missingItems().length === 0) return;
    }
    inputRelink.click();
  }

  const player = new PlayerView(root, library, urls, toasts, {
    requestRelink: () => {
      void relink();
    },
    cspActive: () => settings.cspActive,
  });

  const playlist = new PlaylistView(byId(root, "#playlist", HTMLOListElement), library, urls, {
    play: (id) => {
      const item = library.items.get(id);
      if (item?.status === "missing") {
        library.play(id);
        void relink();
        return;
      }
      player.playId(id);
    },
    remove: (id) => {
      const name = library.items.get(id)?.entry.name ?? "";
      void library.remove(id).then(() => {
        toasts.announce(`« ${name} » retirée de la playlist.`);
      });
    },
    announce: (m) => {
      toasts.announce(m);
    },
  });

  // ───────────── Ajout de vidéos ─────────────
  function reportAdd(r: AddResult): void {
    if (r.relinked > 0) toasts.show(`${String(r.relinked)} fichier(s) réassocié(s).`);
    if (r.added > 0)
      toasts.show(
        `${String(r.added)} vidéo${r.added > 1 ? "s" : ""} ajoutée${r.added > 1 ? "s" : ""}.`,
      );
    if (r.rejected.length > 0) {
      const names = r.rejected.slice(0, 3).join(", ");
      const more = r.rejected.length > 3 ? ` et ${String(r.rejected.length - 3)} autre(s)` : "";
      toasts.show(`Format non lisible par ce navigateur : ${names}${more}.`, "error");
    }
    if (r.added === 0 && r.rejected.length === 0 && r.duplicates > 0) {
      toasts.show("Ces vidéos sont déjà dans la playlist.");
    }
  }

  function addPicked(picked: PickedFile[]): void {
    if (picked.length === 0) return;
    reportAdd(library.addFiles(picked));
  }

  async function addVideos(): Promise<void> {
    if (supportsFileSystemAccess()) {
      try {
        addPicked(await pickFilesWithHandles());
        return;
      } catch (err) {
        logDiagnostic(
          "warn",
          `Sélecteur natif indisponible : ${err instanceof Error ? err.message : "?"}`,
        );
      }
    }
    inputFiles.click();
  }

  async function addFolder(): Promise<void> {
    if (supportsDirectoryPicker()) {
      try {
        const picked = await pickDirectoryWithHandles();
        if (picked.length === 0) return;
        addPicked(picked);
        return;
      } catch (err) {
        logDiagnostic(
          "warn",
          `Sélecteur de dossier indisponible : ${err instanceof Error ? err.message : "?"}`,
        );
      }
    }
    inputFolder.click();
  }

  inputFiles.addEventListener("change", () => {
    addPicked([...(inputFiles.files ?? [])].map((file) => ({ file })));
    inputFiles.value = "";
  });
  inputFolder.addEventListener("change", () => {
    const files = videoFilesOnly(inputFolder.files ?? []);
    if (files.length === 0) toasts.show("Aucune vidéo trouvée dans ce dossier.");
    addPicked(files.map((file) => ({ file })));
    inputFolder.value = "";
  });
  inputRelink.addEventListener("change", () => {
    const files = [...(inputRelink.files ?? [])];
    inputRelink.value = "";
    const n = library.reassociate(files);
    const left = library.missingItems().length;
    toasts.show(
      n > 0
        ? `${String(n)} fichier(s) réassocié(s)${left > 0 ? ` — ${String(left)} encore manquant(s)` : ""}.`
        : "Aucun fichier ne correspond (nom, taille et date doivent être identiques).",
      n > 0 ? "info" : "error",
    );
  });

  bindDropzone(byId(root, "#drop-overlay"), (files) => {
    const videos = videoFilesOnly(files);
    const ignored = files.length - videos.length;
    // Un fichier qui correspond à une entrée « à réassocier » est relié plutôt que dupliqué.
    addPicked(videos.map((file) => ({ file })));
    if (ignored > 0)
      toasts.show(`${String(ignored)} fichier(s) ignoré(s) : ce ne sont pas des vidéos.`);
  });

  const btnAdd = byId(root, "#btn-add", HTMLButtonElement);
  btnAdd.addEventListener("click", () => {
    void addVideos();
  });
  const btnFolder = byId(root, "#btn-folder", HTMLButtonElement);
  btnFolder.prepend(icon("folder", 16));
  btnFolder.addEventListener("click", () => {
    void addFolder();
  });

  // ───────────── URL distante (F-05) ─────────────
  const dlgUrl = byId(root, "#dlg-url", HTMLDialogElement);
  wireCloseButtons(dlgUrl);
  const urlInput = byId(dlgUrl, "#url-input", HTMLInputElement);
  const urlError = byId(dlgUrl, "#url-error");
  const btnUrl = byId(root, "#btn-url", HTMLButtonElement);
  btnUrl.prepend(icon("link", 16));
  btnUrl.addEventListener("click", () => {
    urlInput.value = "";
    setText(urlError, "");
    openModal(dlgUrl);
  });
  // form-action 'none' : on n'envoie jamais le formulaire, on le traite localement.
  byId(dlgUrl, "#form-url", HTMLFormElement).addEventListener("submit", (e) => {
    e.preventDefault();
    const r = library.addUrl(urlInput.value);
    if (!r.ok) {
      setText(urlError, r.error);
      urlInput.setAttribute("aria-invalid", "true");
      urlInput.focus();
      return;
    }
    urlInput.removeAttribute("aria-invalid");
    dlgUrl.close();
    toasts.show("Vidéo distante ajoutée.");
  });

  // ───────────── Aide & préférences ─────────────
  const dlgHelp = byId(root, "#dlg-help", HTMLDialogElement);
  wireCloseButtons(dlgHelp);
  byId(root, "#btn-help").addEventListener("click", () => {
    openModal(dlgHelp);
  });

  wireCloseButtons(settings.dialog);
  const btnSettings = byId(root, "#btn-settings", HTMLButtonElement);
  setIcon(btnSettings, "settings");
  btnSettings.addEventListener("click", () => {
    openModal(settings.dialog);
    void settings.refresh();
  });

  byId(root, "#btn-export").addEventListener("click", () => {
    const data = JSON.stringify(library.exportPlaylist(), null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = urls.set("export", blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shuffle-playlist-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => {
      urls.revoke("export");
    }, 1000);
  });
  byId(root, "#btn-import").addEventListener("click", () => {
    inputImport.click();
  });
  inputImport.addEventListener("change", () => {
    const file = inputImport.files?.[0];
    inputImport.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toasts.show("Fichier trop volumineux (1 Mo maximum).", "error");
      return;
    }
    void (async () => {
      if (library.size > 0) {
        const ok = await confirmDialog(root, {
          title: "Remplacer la playlist ?",
          text: "L'import remplace la playlist actuelle. Vous devrez ensuite retrouver les fichiers correspondants sur votre appareil.",
          confirm: "Importer",
        });
        if (!ok) return;
      }
      const r = await library.importPlaylist(await file.text());
      if (r.ok) {
        toasts.show(
          `${String(r.count)} vidéo(s) importée(s). Utilisez « Retrouver mes fichiers » pour les relier.`,
        );
        void settings.refresh();
      } else {
        toasts.show(r.error, "error");
      }
    })();
  });

  byId(root, "#btn-erase").addEventListener("click", () => {
    void (async () => {
      const ok = await confirmDialog(root, {
        title: "Effacer toutes vos données locales ?",
        text: "La playlist, les miniatures, les positions de reprise, l'historique et les préférences seront supprimés de ce navigateur. Vos fichiers vidéo ne sont pas touchés.",
        confirm: "Tout effacer",
      });
      if (!ok) return;
      await library.eraseEverything();
      urls.revokeAll();
      settings.dialog.close();
      toasts.show("Toutes les données locales ont été effacées.");
    })();
  });

  // ───────────── Vider la playlist (F-27) ─────────────
  const btnClear = byId(root, "#btn-clear", HTMLButtonElement);
  btnClear.addEventListener("click", () => {
    void (async () => {
      const ok = await confirmDialog(root, {
        title: "Vider la playlist ?",
        text: "Toutes les vidéos seront retirées de la file. Vos fichiers ne sont pas supprimés.",
        confirm: "Vider",
      });
      if (ok) await library.clear();
    })();
  });

  // ───────────── Filtre (F-28) ─────────────
  const filter = byId(root, "#filter", HTMLInputElement);
  filter.addEventListener("input", () => {
    playlist.setQuery(filter.value);
    renderPanel();
  });

  // ───────────── Rendu ─────────────
  const relinkBox = byId(root, "#relink");
  byId(root, "#btn-relink").addEventListener("click", () => {
    void relink();
  });

  function renderPanel(): void {
    const total = library.size;
    const q = library.queue;
    const pos = q.cursor >= 0 ? q.cursor + 1 : 0;
    setText(
      byId(root, "#playlist-count"),
      total === 0 ? "" : `${q.shuffle ? "shuffle · " : ""}${String(pos)} / ${String(total)}`,
    );
    byId(root, "#playlist-empty").hidden = total > 0;
    btnClear.disabled = total === 0;
    filter.disabled = total === 0;
    const duration = library.ordered().reduce((s, i) => s + (i.entry.duration ?? 0), 0);
    const filtered = playlist.filtering ? ` · ${String(playlist.visibleCount)} affichée(s)` : "";
    setText(
      byId(root, "#playlist-total"),
      total === 0
        ? ""
        : `${String(total)} vidéo${total > 1 ? "s" : ""} · ${formatTime(duration)}${filtered}`,
    );
    const missing = library.missingItems().length;
    relinkBox.hidden = missing === 0;
    setText(
      byId(root, "#relink-text"),
      `${String(missing)} vidéo${missing > 1 ? "s" : ""} à réassocier : le navigateur a besoin d'un nouvel accès à vos fichiers après un rechargement.`,
    );
  }

  let frame = 0;
  function scheduleRender(): void {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      applyTheme(library.prefs.theme);
      playlist.render();
      player.sync();
      renderPanel();
      if (settings.dialog.open) settings.renderDiagnostics();
    });
  }
  library.subscribe(scheduleRender);
  onDiagnosticsChange(() => {
    if (settings.dialog.open) settings.renderDiagnostics();
    player.renderCinema();
  });
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    applyTheme(library.prefs.theme);
  });

  bindShortcuts({
    togglePlay: () => {
      player.togglePlay();
    },
    seek: (d) => {
      player.seekStep(d);
    },
    volume: (d) => {
      player.volumeStep(d);
    },
    mute: () => {
      player.toggleMute();
    },
    fullscreen: () => {
      void player.toggleFullscreen();
    },
    next: () => {
      player.next();
    },
    previous: () => {
      player.previous();
    },
    shuffle: () => {
      if (library.size === 0) return;
      library.toggleShuffle();
      toasts.announce(library.queue.shuffle ? "Mode aléatoire activé" : "Mode aléatoire désactivé");
    },
    repeat: () => {
      if (library.size === 0) return;
      library.cycleRepeat();
    },
    add: () => {
      void addVideos();
    },
    help: () => {
      openModal(dlgHelp);
    },
  });

  // Sauvegarde finale lorsque l'onglet est masqué ou fermé (F-31).
  const flush = (): void => {
    const id = library.current?.entry.id;
    if (id !== undefined && player.video.currentSrc) {
      library.saveResume(id, player.video.currentTime, player.video.duration);
    }
    void library.flush();
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });

  void settings.loadHeaders().then(() => {
    player.renderCinema();
  });
  scheduleRender();
  // Signal « interface prête » (utilisé par les tests E2E et pour le style éventuel).
  document.documentElement.dataset["ready"] = "true";
}
