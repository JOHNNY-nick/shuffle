import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

export const FIXTURES = ["alpha", "bravo", "charlie", "delta"] as const;

export function fixture(name: string): { name: string; mimeType: string; buffer: Buffer } {
  return {
    name: `${name}.webm`,
    mimeType: "video/webm",
    buffer: readFileSync(`tests/fixtures/${name}.webm`),
  };
}

/** Problèmes de sécurité détectés pendant un test (console, dialogues, requêtes sortantes). */
export interface Watch {
  cspErrors: string[];
  dialogs: string[];
  outbound: string[];
}

/**
 * Surveille la page : toute violation CSP / Trusted Types, tout dialogue (alert) et toute
 * requête vers une autre origine sont enregistrés pour être vérifiés en fin de test.
 */
export function watch(page: Page): Watch {
  const w: Watch = { cspErrors: [], dialogs: [], outbound: [] };
  page.on("console", (msg) => {
    const text = msg.text();
    if (/content security policy|trusted ?type|csp/i.test(text)) w.cspErrors.push(text);
  });
  page.on("dialog", (d) => {
    w.dialogs.push(d.message());
    void d.dismiss();
  });
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.protocol === "blob:" || url.protocol === "data:") return;
    if (url.origin !== "http://localhost:4173") w.outbound.push(req.url());
  });
  return w;
}

export function expectClean(w: Watch): void {
  expect(w.cspErrors, "violations CSP").toEqual([]);
  expect(w.dialogs, "dialogues inattendus (XSS ?)").toEqual([]);
  expect(w.outbound, "requêtes sortantes").toEqual([]);
}

/** Chemin réel : la date de modification reste stable (nécessaire à la réassociation F-33). */
export function fixturePath(name: string): string {
  return `tests/fixtures/${name}.webm`;
}

export async function addVideos(page: Page, names: readonly string[]): Promise<void> {
  await page.locator("#input-files").setInputFiles(names.map(fixturePath));
  await expect(page.locator("#playlist > li")).toHaveCount(names.length);
}

export function rows(page: Page) {
  return page.locator("#playlist > li");
}

export function currentRow(page: Page) {
  return page.locator('#playlist > li[aria-current="true"]');
}

export async function currentName(page: Page): Promise<string> {
  return (await currentRow(page).locator(".row-name").textContent()) ?? "";
}

/** Notification visible (le même texte peut aussi être présent dans la région aria-live). */
export function toast(page: Page, text: string | RegExp) {
  return page.locator("#toasts").getByText(text);
}

/** Ouvre l'application et attend la fin de son initialisation (restauration IndexedDB). */
export async function open(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
}

/** Recharge et attend que l'application soit de nouveau prête. */
export async function reload(page: Page): Promise<void> {
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
}

/**
 * Le WebKit de Playwright sous Windows (portage WinCairo) ne décode pas la vidéo.
 * Les tests qui lisent réellement un média sont ignorés dans ce seul cas ; ils tournent
 * sous WebKit Linux (GStreamer) en CI.
 */
export function needsMediaDecoding(browserName: string): void {
  test.skip(
    browserName === "webkit" && process.platform === "win32",
    "WebKit Windows (WinCairo) : pas de décodage vidéo",
  );
}
