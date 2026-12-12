// Bibliothèque + persistance IndexedDB (F-30 → F-35, S-04)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB, openDB } from "idb";
import { Library } from "../../src/app/library";
import { DB_NAME, DB_VERSION, Persistence } from "../../src/services/persistence";
import type { MediaInfo } from "../../src/services/thumbnails";
import { currentId } from "../../src/core/queue";

const video = (name: string, size = 10, lastModified = 1_700_000_000_000): File =>
  new File([new Uint8Array(size)], name, {
    type: name.endsWith(".mkv") ? "" : "video/webm",
    lastModified,
  });

function fakeThumbnails(info: MediaInfo = { duration: 42 }) {
  return {
    analyzeFile: vi.fn(() => Promise.resolve(info)),
    analyzeUrl: vi.fn(() => Promise.resolve({ duration: 7 })),
    clear: vi.fn(),
  };
}

const canPlay = (mime: string): string => (mime === "video/x-matroska" ? "" : "maybe");

function makeLibrary(
  persistence: Persistence | null = new Persistence(),
  info?: MediaInfo,
): Library {
  return new Library({
    persistence,
    thumbnails: fakeThumbnails(info),
    canPlayType: canPlay,
    now: () => 1000,
  });
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  await deleteDB(DB_NAME);
  window.localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ajout de fichiers (F-01, F-03)", () => {
  it("ajoute les vidéos lisibles et refuse les formats non pris en charge", async () => {
    const lib = makeLibrary(null);
    const listener = vi.fn();
    lib.subscribe(listener);
    const r = lib.addFiles([
      { file: video("a.webm") },
      { file: video("film.mkv") },
      { file: video("b.webm", 20) },
    ]);
    expect(r).toEqual({ added: 2, rejected: ["film.mkv"], duplicates: 0, relinked: 0 });
    expect(lib.ordered().map((i) => i.entry.name)).toEqual(["a.webm", "b.webm"]);
    expect(listener).toHaveBeenCalled();
    await tick();
    expect(lib.ordered()[0]?.entry.duration).toBe(42);
    expect(lib.ordered()[0]?.analyzing).toBe(false);
  });

  it("ne duplique pas un fichier déjà présent", () => {
    const lib = makeLibrary(null);
    lib.addFiles([{ file: video("a.webm") }]);
    const r = lib.addFiles([{ file: video("a.webm") }]);
    expect(r.duplicates).toBe(1);
    expect(lib.size).toBe(1);
  });

  it("conserve un nom de fichier hostile tel quel (donnée, pas du code)", () => {
    const lib = makeLibrary(null);
    lib.addFiles([{ file: video("<img src=x onerror=alert(1)>.webm") }]);
    expect(lib.ordered()[0]?.entry.name).toBe("<img src=x onerror=alert(1)>.webm");
  });
});

describe("URL distantes (F-05, S-05)", () => {
  it("accepte https et dérive un nom", () => {
    const lib = makeLibrary(null);
    const r = lib.addUrl("https://cdn.exemple.org/clips/mon%20clip.webm");
    expect(r.ok).toBe(true);
    const item = lib.ordered()[0];
    expect(item?.entry.name).toBe("mon clip.webm");
    expect(item?.entry.source).toBe("url");
  });

  it.each(["javascript:alert(1)", "http://exemple.org/a.mp4", "data:video/mp4;base64,AA"])(
    "refuse %s",
    (u) => {
      const lib = makeLibrary(null);
      expect(lib.addUrl(u).ok).toBe(false);
      expect(lib.size).toBe(0);
    },
  );
});

describe("lecture", () => {
  it("next / previous / play / shuffle / repeat", () => {
    const lib = makeLibrary(null);
    lib.addFiles(["a", "b", "c"].map((n) => ({ file: video(`${n}.webm`, n.charCodeAt(0)) })));
    expect(lib.current).toBeUndefined();
    expect(lib.ensureCurrent()?.entry.name).toBe("a.webm");
    expect(lib.next()).toBe(true);
    expect(lib.current?.entry.name).toBe("b.webm");
    expect(lib.previous(0)).toBe(false);
    expect(lib.current?.entry.name).toBe("a.webm");
    expect(lib.previous(10)).toBe(true);
    const cId = lib.ordered()[2]?.entry.id ?? "";
    lib.play(cId);
    expect(lib.current?.entry.id).toBe(cId);
    expect(lib.next()).toBe(false); // fin sans répétition
    lib.cycleRepeat();
    expect(lib.queue.repeat).toBe("all");
    lib.toggleShuffle();
    expect(lib.queue.shuffle).toBe(true);
    expect(currentId(lib.queue)).toBe(cId);
    lib.reshuffle();
    expect(currentId(lib.queue)).toBe(cId);
    lib.move(0, 2);
    expect(lib.queue.order[2]).toBe(lib.ordered()[2]?.entry.id);
  });

  it("volume borné et préférences", () => {
    const lib = makeLibrary(null);
    lib.setVolume(4, true);
    expect(lib.volume).toBe(1);
    expect(lib.muted).toBe(true);
    lib.setPrefs({ theme: "light", playbackRate: 1.5 });
    expect(lib.prefs).toEqual({ theme: "light", playbackRate: 1.5 });
  });

  it("marque une vidéo illisible", () => {
    const lib = makeLibrary(null);
    lib.addFiles([{ file: video("a.webm") }]);
    const id = lib.ordered()[0]?.entry.id ?? "";
    lib.markError(id);
    expect(lib.items.get(id)?.status).toBe("error");
  });

  it("source de lecture : fichier, URL, ou rien si fichier manquant", async () => {
    const lib = makeLibrary(null);
    lib.addFiles([{ file: video("a.webm") }]);
    lib.addUrl("https://exemple.org/v.webm");
    const [fileItem, urlItem] = lib.ordered();
    expect((await lib.sourceFor(fileItem!))?.kind).toBe("blob");
    expect(await lib.sourceFor(urlItem!)).toEqual({
      kind: "url",
      url: "https://exemple.org/v.webm",
    });
    delete fileItem!.file;
    expect(await lib.sourceFor(fileItem!)).toBeUndefined();
  });
});

describe("persistance (F-30 → F-32)", () => {
  it("restaure playlist, ordre, modes, volume, préférences et position de reprise", async () => {
    const lib = makeLibrary();
    lib.addFiles(["a", "b", "c"].map((n, i) => ({ file: video(`${n}.webm`, 10 + i) })));
    await tick();
    lib.toggleShuffle();
    lib.cycleRepeat();
    lib.setVolume(0.3, false);
    lib.ensureCurrent();
    const cur = lib.current?.entry.id ?? "";
    lib.saveResume(cur, 125.6, 600);
    lib.setPrefs({ theme: "light" });
    await lib.flush();
    await tick();

    const again = makeLibrary();
    const r = await again.restore();
    expect(r).toEqual({ restored: 3, rejected: 0 });
    expect(again.size).toBe(3);
    expect(again.queue.shuffle).toBe(true);
    expect(again.queue.repeat).toBe("all");
    expect(again.volume).toBe(0.3);
    expect(again.prefs.theme).toBe("light");
    expect(again.current?.entry.id).toBe(cur);
    expect(again.current?.entry.resumeAt).toBe(125);
    expect(again.current?.entry.duration).toBe(42);
    // Les fichiers ne sont pas persistés : ils doivent être réassociés.
    expect(again.missingItems()).toHaveLength(3);
  });

  it("ne garde pas de position de reprise trop près du début ou de la fin", () => {
    const lib = makeLibrary(null);
    lib.addFiles([{ file: video("a.webm") }]);
    const id = lib.ordered()[0]?.entry.id ?? "";
    lib.saveResume(id, 3, 600);
    expect(lib.items.get(id)?.entry.resumeAt).toBeUndefined();
    lib.saveResume(id, 598, 600);
    expect(lib.items.get(id)?.entry.resumeAt).toBeUndefined();
    lib.saveResume(id, 300, 600);
    expect(lib.items.get(id)?.entry.resumeAt).toBe(300);
    lib.saveResume(id, 0, 600);
    expect(lib.items.get(id)?.entry.resumeAt).toBeUndefined();
  });

  it("ignore les enregistrements empoisonnés dans IndexedDB (T2)", async () => {
    const lib = makeLibrary();
    lib.addFiles([{ file: video("ok.webm") }]);
    await lib.flush();

    const db = await openDB(DB_NAME, DB_VERSION);
    await db.put("videos", { id: "x", name: "<script>alert(1)</script>", evil: true }, "x");
    await db.put(
      "videos",
      {
        id: "4f9a3b2c-1d2e-4f5a-8b6c-7d8e9f0a1b2c",
        name: "u",
        size: 0,
        lastModified: 0,
        type: "",
        source: "url",
        url: "javascript:alert(1)",
      },
      "4f9a3b2c-1d2e-4f5a-8b6c-7d8e9f0a1b2c",
    );
    await db.put("state", { theme: "hacker" }, "prefs");
    await db.put("state", { order: "nope" }, "player");
    db.close();

    const again = makeLibrary();
    const r = await again.restore();
    expect(r.restored).toBe(1);
    expect(r.rejected).toBe(4);
    expect(again.ordered().map((i) => i.entry.name)).toEqual(["ok.webm"]);
    expect(again.prefs.theme).toBe("dark");
  });

  it("réassocie les fichiers re-sélectionnés (F-33)", async () => {
    const lib = makeLibrary();
    lib.addFiles([{ file: video("a.webm", 11) }, { file: video("b.webm", 12) }]);
    await lib.flush();
    const again = makeLibrary(new Persistence(), {});
    await again.restore();
    expect(again.reassociate([video("a.webm", 11), video("zzz.webm", 1)])).toBe(1);
    expect(again.missingItems().map((i) => i.entry.name)).toEqual(["b.webm"]);
    // Déposer à nouveau le fichier manquant le relie au lieu de le dupliquer.
    const r = again.addFiles([{ file: video("b.webm", 12) }]);
    expect(r.relinked).toBe(1);
    expect(again.size).toBe(2);
    expect(again.missingItems()).toHaveLength(0);
  });

  it("retire, vide et efface tout (F-27, F-34)", async () => {
    const lib = makeLibrary();
    lib.addFiles(["a", "b", "c"].map((n, i) => ({ file: video(`${n}.webm`, 20 + i) })));
    await lib.flush();
    await lib.remove(lib.ordered()[0]?.entry.id ?? "");
    expect(lib.size).toBe(2);
    await lib.remove("absent");
    await lib.clear();
    expect(lib.size).toBe(0);

    lib.addFiles([{ file: video("z.webm") }]);
    lib.setPrefs({ theme: "light" });
    await lib.flush();
    await lib.eraseEverything();
    expect(lib.size).toBe(0);
    expect(lib.prefs.theme).toBe("dark");
    const dbs = await indexedDB.databases();
    expect(dbs.map((d) => d.name)).not.toContain(DB_NAME);

    const again = makeLibrary();
    expect((await again.restore()).restored).toBe(0);
  });
});

describe("export / import JSON (F-35)", () => {
  it("exporte sans miniature ni contenu, puis réimporte", async () => {
    const lib = makeLibrary(new Persistence(), {
      duration: 12,
      thumbnail: new Blob([new Uint8Array(10)], { type: "image/jpeg" }),
    });
    lib.addFiles([{ file: video("a.webm") }]);
    lib.addUrl("https://exemple.org/b.webm");
    await tick();
    const exported = lib.exportPlaylist();
    expect(exported.format).toBe("shuffle-playlist");
    expect(exported.entries).toHaveLength(2);
    expect(JSON.stringify(exported)).not.toContain("thumbnail");

    const other = makeLibrary();
    other.toggleShuffle();
    const r = await other.importPlaylist(JSON.stringify(exported));
    expect(r).toEqual({ ok: true, count: 2 });
    expect(other.size).toBe(2);
    expect(other.queue.shuffle).toBe(true);
    expect(other.missingItems().map((i) => i.entry.name)).toEqual(["a.webm"]);
  });

  it("refuse un import invalide sans toucher à la playlist", async () => {
    const lib = makeLibrary(null);
    lib.addFiles([{ file: video("a.webm") }]);
    const r = await lib.importPlaylist('{"format":"shuffle-playlist","version":1,"entries":"x"}');
    expect(r.ok).toBe(false);
    expect(lib.size).toBe(1);
  });
});

describe("Persistence", () => {
  it("stocke les miniatures en ArrayBuffer (WebKit privé refuse les Blob) et les restaure", async () => {
    const thumb = new Blob([new Uint8Array(64)], { type: "image/jpeg" });
    const lib = makeLibrary(new Persistence(), { duration: 3, thumbnail: thumb });
    lib.addFiles([{ file: video("a.webm") }, { file: video("b.webm", 11) }]);
    await tick();
    await lib.flush();

    const db = await openDB(DB_NAME, DB_VERSION);
    const raw = (await db.getAll("videos")) as { id: string; thumbnail?: unknown }[];
    expect(raw.every((r) => r.thumbnail instanceof ArrayBuffer)).toBe(true);
    // Miniature empoisonnée : trop volumineuse → l'entrée est rejetée à la lecture.
    const victim = raw[1];
    await db.put("videos", { ...victim, thumbnail: new ArrayBuffer(300 * 1024) }, victim?.id ?? "");
    db.close();

    const again = makeLibrary();
    const r = await again.restore();
    expect(r).toEqual({ restored: 1, rejected: 1 });
    const restored = again.ordered()[0]?.entry.thumbnail;
    expect(restored).toBeInstanceOf(Blob);
    expect(restored?.type).toBe("image/jpeg");
    expect(restored?.size).toBe(64);
  });

  it("restaure même si indexedDB.databases() ne liste pas la base (WebKit)", async () => {
    const lib = makeLibrary();
    lib.addFiles([{ file: video("a.webm") }]);
    await lib.flush();
    expect(window.localStorage.getItem("shuffle:db")).toBe("1");
    const spy = vi.spyOn(indexedDB, "databases").mockResolvedValue([]);
    const again = makeLibrary();
    expect((await again.restore()).restored).toBe(1);
    spy.mockRestore();
    await again.eraseEverything();
    expect(window.localStorage.getItem("shuffle:db")).toBeNull();
  });

  it("est disponible avec IndexedDB", () => {
    expect(Persistence.available).toBe(true);
  });

  it("refuse d'écrire une entrée invalide", async () => {
    const p = new Persistence();
    await expect(
      p.putEntries([
        { id: "pas-un-uuid", name: "a", size: 0, lastModified: 0, type: "", source: "file" },
      ]),
    ).rejects.toThrow();
  });
});
