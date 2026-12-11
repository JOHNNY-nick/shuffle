// Validation de la frontière de confiance (S-04, S-05 — menaces T2, T3)
import { describe, expect, it } from "vitest";
import {
  MAX_IMPORT_BYTES,
  PlayerStateSchema,
  RemoteUrlSchema,
  VideoEntrySchema,
  parsePlaylistImport,
} from "../../src/schemas";

const ID = "4f9a3b2c-1d2e-4f5a-8b6c-7d8e9f0a1b2c";
const ID2 = "5f9a3b2c-1d2e-4f5a-8b6c-7d8e9f0a1b2c";

const validEntry = {
  id: ID,
  name: "concert.mp4",
  size: 1000,
  lastModified: 1700000000000,
  type: "video/mp4",
  source: "file" as const,
};

describe("RemoteUrlSchema (S-05)", () => {
  it.each(["https://exemple.org/video.webm", "  https://cdn.exemple.org/a/b.mp4?x=1  "])(
    "accepte %s",
    (u) => {
      expect(RemoteUrlSchema.safeParse(u).success).toBe(true);
    },
  );

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:video/mp4;base64,AAAA",
    "http://exemple.org/video.mp4",
    "blob:https://exemple.org/uuid",
    "file:///etc/passwd",
    "https://user:pass@exemple.org/v.mp4",
    "pas une url",
    `https://exemple.org/${"a".repeat(3000)}`,
  ])("refuse %s", (u) => {
    expect(RemoteUrlSchema.safeParse(u).success).toBe(false);
  });
});

describe("VideoEntrySchema (T2 : IndexedDB empoisonnée)", () => {
  it("accepte une entrée valide", () => {
    expect(VideoEntrySchema.safeParse(validEntry).success).toBe(true);
  });

  it("refuse les clés inconnues", () => {
    expect(VideoEntrySchema.safeParse({ ...validEntry, onload: "alert(1)" }).success).toBe(false);
  });

  it("refuse un nom géant", () => {
    expect(VideoEntrySchema.safeParse({ ...validEntry, name: "a".repeat(5000) }).success).toBe(
      false,
    );
  });

  it("refuse un id qui n'est pas un UUID", () => {
    expect(VideoEntrySchema.safeParse({ ...validEntry, id: "../../etc" }).success).toBe(false);
  });

  it("refuse une URL javascript: même dans une entrée « url »", () => {
    const e = { ...validEntry, source: "url", url: "javascript:alert(1)" };
    expect(VideoEntrySchema.safeParse(e).success).toBe(false);
  });

  it("impose la cohérence source / url", () => {
    expect(VideoEntrySchema.safeParse({ ...validEntry, source: "url" }).success).toBe(false);
    expect(VideoEntrySchema.safeParse({ ...validEntry, url: "https://a.org/v.mp4" }).success).toBe(
      false,
    );
    expect(
      VideoEntrySchema.safeParse({ ...validEntry, source: "url", url: "https://a.org/v.mp4" })
        .success,
    ).toBe(true);
  });

  it("valide la miniature (type et taille)", () => {
    const jpeg = new Blob([new Uint8Array(100)], { type: "image/jpeg" });
    const svg = new Blob(["<svg onload=alert(1)>"], { type: "image/svg+xml" });
    const huge = new Blob([new Uint8Array(300 * 1024)], { type: "image/jpeg" });
    expect(VideoEntrySchema.safeParse({ ...validEntry, thumbnail: jpeg }).success).toBe(true);
    expect(VideoEntrySchema.safeParse({ ...validEntry, thumbnail: svg }).success).toBe(false);
    expect(VideoEntrySchema.safeParse({ ...validEntry, thumbnail: huge }).success).toBe(false);
    expect(VideoEntrySchema.safeParse({ ...validEntry, thumbnail: "data:..." }).success).toBe(
      false,
    );
  });

  it("refuse des nombres non finis", () => {
    expect(VideoEntrySchema.safeParse({ ...validEntry, duration: Infinity }).success).toBe(false);
    expect(VideoEntrySchema.safeParse({ ...validEntry, size: -1 }).success).toBe(false);
  });
});

describe("PlayerStateSchema", () => {
  const state = {
    order: [ID],
    queue: [ID],
    history: [],
    cursor: 0,
    shuffle: true,
    repeat: "all",
    volume: 0.5,
    muted: false,
  };
  it("valide un état correct", () => {
    expect(PlayerStateSchema.safeParse(state).success).toBe(true);
  });
  it("refuse un volume hors bornes ou un mode inconnu", () => {
    expect(PlayerStateSchema.safeParse({ ...state, volume: 3 }).success).toBe(false);
    expect(PlayerStateSchema.safeParse({ ...state, repeat: "forever" }).success).toBe(false);
  });
});

describe("parsePlaylistImport (F-35, T3)", () => {
  const playlist = {
    format: "shuffle-playlist",
    version: 1,
    exportedAt: "2026-12-11T10:00:00.000Z",
    entries: [validEntry],
  };

  it("importe une playlist valide", () => {
    const r = parsePlaylistImport(JSON.stringify(playlist));
    expect(r.ok).toBe(true);
  });

  it("refuse un JSON invalide", () => {
    expect(parsePlaylistImport("{nope")).toEqual({
      ok: false,
      error: expect.any(String) as string,
    });
  });

  it("refuse un fichier trop gros avant même de le parser", () => {
    const r = parsePlaylistImport(" ".repeat(MAX_IMPORT_BYTES + 1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/volumineux/);
  });

  it("refuse une URL javascript: dans une entrée importée", () => {
    const evil = {
      ...playlist,
      entries: [{ ...validEntry, source: "url", url: "javascript:alert(document.cookie)" }],
    };
    expect(parsePlaylistImport(JSON.stringify(evil)).ok).toBe(false);
  });

  it("refuse les identifiants en double", () => {
    const dup = { ...playlist, entries: [validEntry, validEntry] };
    expect(parsePlaylistImport(JSON.stringify(dup)).ok).toBe(false);
    const ok = { ...playlist, entries: [validEntry, { ...validEntry, id: ID2 }] };
    expect(parsePlaylistImport(JSON.stringify(ok)).ok).toBe(true);
  });

  it("refuse la pollution de prototype et les clés inattendues", () => {
    const evil = `{"format":"shuffle-playlist","version":1,"exportedAt":"2026-12-11T10:00:00.000Z","entries":[],"__proto__":{"polluted":true}}`;
    expect(parsePlaylistImport(evil).ok).toBe(false);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("refuse un autre format", () => {
    expect(parsePlaylistImport(JSON.stringify({ ...playlist, format: "m3u" })).ok).toBe(false);
  });
});
