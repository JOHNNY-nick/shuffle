import { describe, expect, it } from "vitest";
import {
  clamp,
  formatBytes,
  formatTime,
  matchesQuery,
  normalizeForSearch,
  percent,
  prettyTitle,
} from "../../src/core/format";
import {
  extensionOf,
  guessMimeType,
  interpretCanPlay,
  looksLikeVideo,
} from "../../src/core/media-types";

describe("formatTime", () => {
  it.each([
    [0, "00:00"],
    [75, "01:15"],
    [665.9, "11:05"],
    [3725, "1:02:05"],
  ])("%d s → %s", (s, out) => {
    expect(formatTime(s)).toBe(out);
  });

  it("valeurs inconnues", () => {
    expect(formatTime(undefined)).toBe("--:--");
    expect(formatTime(Number.NaN)).toBe("--:--");
    expect(formatTime(Infinity)).toBe("--:--");
    expect(formatTime(-1)).toBe("--:--");
  });
});

describe("formatBytes", () => {
  it("formate en français", () => {
    expect(formatBytes(512)).toBe("512 octets");
    expect(formatBytes(1536)).toBe("1,5 Ko");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5 Go");
    expect(formatBytes(-1)).toBe("—");
  });
});

describe("titres et recherche (F-28)", () => {
  it("prettyTitle", () => {
    expect(prettyTitle("concert-paris_2019.mp4")).toBe("concert paris 2019");
    expect(prettyTitle(".mp4")).toBe(".mp4");
  });

  it("recherche insensible à la casse et aux accents", () => {
    expect(normalizeForSearch("Randonnée ÉTÉ")).toBe("randonnee ete");
    expect(matchesQuery("randonnée-atlas.webm", "RANDONNEE")).toBe(true);
    expect(matchesQuery("concert.mp4", "atlas")).toBe(false);
    expect(matchesQuery("concert.mp4", "   ")).toBe(true);
  });

  it("percent et clamp", () => {
    expect(percent(0.704)).toBe(70);
    expect(percent(2)).toBe(100);
    expect(percent(Number.NaN)).toBe(0);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
  });
});

describe("types de médias (F-03)", () => {
  it("déduit le type depuis l'extension si le navigateur ne le fournit pas", () => {
    expect(extensionOf("Film.MKV")).toBe("mkv");
    expect(extensionOf("sans-extension")).toBe("");
    expect(guessMimeType("a.mkv", "")).toBe("video/x-matroska");
    expect(guessMimeType("a.webm", "video/webm")).toBe("video/webm");
    expect(guessMimeType("a.txt", "text/plain")).toBe("text/plain");
  });

  it("reconnaît les vidéos", () => {
    expect(looksLikeVideo("a.mp4", "")).toBe(true);
    expect(looksLikeVideo("x", "video/ogg")).toBe(true);
    expect(looksLikeVideo("notes.txt", "text/plain")).toBe(false);
  });

  it("interprète canPlayType", () => {
    expect(interpretCanPlay("probably")).toBe("yes");
    expect(interpretCanPlay("maybe")).toBe("yes");
    expect(interpretCanPlay("")).toBe("no");
  });
});
