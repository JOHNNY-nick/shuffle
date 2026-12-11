import { afterEach, describe, expect, it, vi } from "vitest";
import { ObjectUrlRegistry } from "../../src/services/object-urls";
import { identityKey, matchFiles, videoFilesOnly } from "../../src/services/files";
import {
  diagnosticLog,
  isOutbound,
  logDiagnostic,
  onDiagnosticsChange,
} from "../../src/services/diagnostics";
import { ThumbnailQueue, captureTime, containRect } from "../../src/services/thumbnails";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ObjectUrlRegistry (S-06, T11)", () => {
  it("révoque l'ancienne URL lors d'un remplacement et à la suppression", () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const reg = new ObjectUrlRegistry();
    const a = reg.set("playback", new Blob(["a"]));
    expect(reg.size).toBe(1);
    reg.set("playback", new Blob(["b"]));
    expect(revoke).toHaveBeenCalledWith(a);
    expect(reg.size).toBe(1);
    reg.revoke("playback");
    expect(reg.size).toBe(0);
    reg.revoke("absent");
    expect(revoke).toHaveBeenCalledTimes(2);
  });

  it("ensure réutilise l'URL existante ; revokeAll vide tout", () => {
    const reg = new ObjectUrlRegistry();
    const blob = new Blob(["x"]);
    const u1 = reg.ensure("k", blob);
    expect(reg.ensure("k", blob)).toBe(u1);
    expect(reg.get("k")).toBe(u1);
    reg.set("k2", blob);
    reg.revokeAll();
    expect(reg.size).toBe(0);
  });
});

describe("réassociation des fichiers (F-33)", () => {
  const file = (name: string, size: number, lastModified: number): File =>
    new File([new Uint8Array(size)], name, { lastModified, type: "video/webm" });

  it("associe par (nom, taille, date) et n'utilise chaque fichier qu'une fois", () => {
    const entries = [
      { id: "1", name: "a.webm", size: 3, lastModified: 10 },
      { id: "2", name: "a.webm", size: 3, lastModified: 10 },
      { id: "3", name: "b.webm", size: 5, lastModified: 20 },
    ];
    const files = [file("a.webm", 3, 10), file("b.webm", 5, 99), file("c.webm", 1, 1)];
    const m = matchFiles(entries, files);
    expect([...m.keys()]).toEqual(["1"]);
  });

  it("clé d'identité stable", () => {
    expect(identityKey({ name: "a", size: 1, lastModified: 2 })).toBe("a\u00001\u00002");
  });

  it("filtre les fichiers non vidéo", () => {
    const files = [file("a.webm", 1, 1), new File(["x"], "notes.txt", { type: "text/plain" })];
    expect(videoFilesOnly(files).map((f) => f.name)).toEqual(["a.webm"]);
  });
});

describe("diagnostic", () => {
  it("détecte les requêtes sortantes", () => {
    const origin = "https://shuffle.example";
    expect(isOutbound("https://shuffle.example/assets/a.js", origin)).toBe(false);
    expect(isOutbound("/assets/a.js", origin)).toBe(false);
    expect(isOutbound("blob:https://shuffle.example/uuid", origin)).toBe(false);
    expect(isOutbound("data:image/png;base64,AA", origin)).toBe(false);
    expect(isOutbound("https://fonts.googleapis.com/css", origin)).toBe(true);
    expect(isOutbound("http://[invalid", origin)).toBe(true);
  });

  it("journalise localement, borne la taille et notifie", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const listener = vi.fn();
    const off = onDiagnosticsChange(listener);
    for (let i = 0; i < 120; i++) logDiagnostic(i % 2 ? "warn" : "info", `m${String(i)}`);
    logDiagnostic("error", "x".repeat(1000));
    expect(diagnosticLog().length).toBe(100);
    expect(diagnosticLog().at(-1)?.message.length).toBe(500);
    expect(listener).toHaveBeenCalled();
    off();
  });
});

describe("miniatures (F-40)", () => {
  it("instant de capture : 10 % plafonné à 5 s", () => {
    expect(captureTime(20)).toBe(2);
    expect(captureTime(600)).toBe(5);
    expect(captureTime(Number.NaN)).toBe(0.1);
    expect(captureTime(Infinity)).toBe(0.1);
    expect(captureTime(0)).toBe(0.1);
  });

  it("cadrage « contain »", () => {
    expect(containRect(1920, 1080, 320, 180)).toEqual({ x: 0, y: 0, w: 320, h: 180 });
    expect(containRect(1080, 1920, 320, 180)).toEqual({ x: 110, y: 0, w: 101, h: 180 });
    expect(containRect(0, 0, 320, 180)).toEqual({ x: 0, y: 0, w: 320, h: 180 });
  });

  it("la file traite les analyses une par une et annule proprement", async () => {
    const q = new ThumbnailQueue();
    // Remplace l'analyse réelle (qui nécessite un vrai décodeur vidéo).
    let running = 0;
    let maxRunning = 0;
    const proto = q as unknown as { enqueue(t: () => Promise<object>): Promise<object> };
    const tasks = [1, 2, 3].map((n) =>
      proto.enqueue(async () => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        if (n === 2) throw new Error("boom");
        return { duration: n };
      }),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const results = await Promise.all(tasks);
    expect(maxRunning).toBe(1);
    expect(results).toEqual([{ duration: 1 }, {}, { duration: 3 }]);

    const pending = [
      proto.enqueue(() => new Promise(() => undefined)),
      proto.enqueue(() => Promise.resolve({ duration: 9 })),
    ];
    expect(q.pending).toBe(1);
    q.clear();
    expect(q.pending).toBe(0);
    await expect(pending[1]).resolves.toEqual({});
  });
});
