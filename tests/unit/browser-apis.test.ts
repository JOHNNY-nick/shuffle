// Adaptateurs d'API navigateur, testés avec des doubles (File System Access, fetch, observateurs).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ensureReadPermission,
  pickDirectoryWithHandles,
  pickFilesWithHandles,
  supportsDirectoryPicker,
  supportsFileSystemAccess,
} from "../../src/services/files";
import {
  cspViolationCount,
  fetchHeaderReport,
  outboundRequestCount,
  startMonitoring,
} from "../../src/services/diagnostics";

type Win = Record<string, unknown>;
const win = window as unknown as Win;

afterEach(() => {
  delete win["showOpenFilePicker"];
  delete win["showDirectoryPicker"];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fileHandle(name: string, permission: PermissionState = "granted") {
  return {
    kind: "file" as const,
    name,
    getFile: vi.fn(() => Promise.resolve(new File(["x"], name, { type: "video/webm" }))),
    queryPermission: vi.fn(() => Promise.resolve(permission)),
    requestPermission: vi.fn(() => Promise.resolve("granted" as PermissionState)),
  };
}

function dirHandle(name: string, children: unknown[]) {
  return {
    kind: "directory" as const,
    name,
    async *values() {
      for (const c of children) yield await Promise.resolve(c);
    },
  };
}

describe("File System Access (F-01, F-04)", () => {
  it("détecte la prise en charge", () => {
    expect(supportsFileSystemAccess()).toBe(false);
    expect(supportsDirectoryPicker()).toBe(false);
    win["showOpenFilePicker"] = vi.fn();
    win["showDirectoryPicker"] = vi.fn();
    expect(supportsFileSystemAccess()).toBe(true);
    expect(supportsDirectoryPicker()).toBe(true);
  });

  it("renvoie une liste vide sans API", async () => {
    expect(await pickFilesWithHandles()).toEqual([]);
    expect(await pickDirectoryWithHandles()).toEqual([]);
  });

  it("récupère fichiers et handles", async () => {
    win["showOpenFilePicker"] = vi.fn(() =>
      Promise.resolve([fileHandle("a.webm"), fileHandle("b.webm")]),
    );
    const picked = await pickFilesWithHandles();
    expect(picked.map((p) => p.file.name)).toEqual(["a.webm", "b.webm"]);
    expect(picked[0]?.handle).toBeDefined();
  });

  it("annulation utilisateur = aucune sélection ; autre erreur = propagée", async () => {
    win["showOpenFilePicker"] = vi.fn(() =>
      Promise.reject(new DOMException("annulé", "AbortError")),
    );
    expect(await pickFilesWithHandles()).toEqual([]);
    win["showOpenFilePicker"] = vi.fn(() =>
      Promise.reject(new DOMException("non", "SecurityError")),
    );
    await expect(pickFilesWithHandles()).rejects.toThrow();
    win["showDirectoryPicker"] = vi.fn(() =>
      Promise.reject(new DOMException("annulé", "AbortError")),
    );
    expect(await pickDirectoryWithHandles()).toEqual([]);
    win["showDirectoryPicker"] = vi.fn(() => Promise.reject(new Error("boom")));
    await expect(pickDirectoryWithHandles()).rejects.toThrow("boom");
  });

  it("parcourt un dossier récursivement, ne garde que les vidéos, trie par nom", async () => {
    const tree = dirHandle("root", [
      fileHandle("clip10.webm"),
      fileHandle("notes.txt"),
      dirHandle("sous-dossier", [fileHandle("clip2.mp4")]),
    ]);
    win["showDirectoryPicker"] = vi.fn(() => Promise.resolve(tree));
    const picked = await pickDirectoryWithHandles();
    expect(picked.map((p) => p.file.name)).toEqual(["clip2.mp4", "clip10.webm"]);
  });

  it("permissions de lecture (F-33)", async () => {
    const granted = fileHandle("a", "granted");
    expect(await ensureReadPermission(granted as unknown as FileSystemFileHandle, false)).toBe(
      true,
    );
    const prompt = fileHandle("b", "prompt");
    expect(await ensureReadPermission(prompt as unknown as FileSystemFileHandle, false)).toBe(
      false,
    );
    expect(await ensureReadPermission(prompt as unknown as FileSystemFileHandle, true)).toBe(true);
    expect(prompt.requestPermission).toHaveBeenCalledOnce();
    const legacy = { kind: "file", name: "c", getFile: vi.fn() };
    expect(await ensureReadPermission(legacy as unknown as FileSystemFileHandle, false)).toBe(true);
  });
});

describe("diagnostic réseau et CSP", () => {
  it("compte les ressources sortantes et les violations CSP", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let observerCb: ((list: { getEntries(): { name: string }[] }) => void) | undefined;
    class FakeObserver {
      constructor(cb: typeof observerCb) {
        observerCb = cb;
      }
      observe(): void {}
    }
    vi.stubGlobal("PerformanceObserver", FakeObserver);
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { name: `${location.origin}/assets/a.js` } as PerformanceEntry,
    ]);
    const before = outboundRequestCount();
    startMonitoring();
    observerCb?.({
      getEntries: () => [{ name: "https://tracker.example/pixel.gif" }, { name: "/local" }],
    });
    expect(outboundRequestCount()).toBe(before + 1);

    const v = cspViolationCount();
    const ev = new Event("securitypolicyviolation") as Event & Record<string, string>;
    Object.assign(ev, { effectiveDirective: "script-src", blockedURI: "inline" });
    document.dispatchEvent(ev);
    expect(cspViolationCount()).toBe(v + 1);
  });

  it("résiste à un PerformanceObserver défaillant", () => {
    vi.stubGlobal(
      "PerformanceObserver",
      class {
        observe(): void {
          throw new Error("non pris en charge");
        }
      },
    );
    expect(() => {
      startMonitoring();
    }).not.toThrow();
  });

  it("lit les en-têtes de sécurité servis", async () => {
    const csp = "default-src 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'";
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(new Response(null, { headers: { "content-security-policy": csp } })),
      ),
    );
    expect(await fetchHeaderReport()).toEqual({
      csp,
      trustedTypes: true,
      frameAncestorsNone: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null))),
    );
    expect(await fetchHeaderReport()).toEqual({
      csp: null,
      trustedTypes: false,
      frameAncestorsNone: false,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("hors ligne"))),
    );
    expect(await fetchHeaderReport()).toBeNull();
  });
});
