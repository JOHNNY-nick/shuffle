// Parcours principal : charger → lire → shuffle → précédent → recharger → reprise (cahier technique § 7)
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  addVideos,
  currentName,
  currentRow,
  expectClean,
  fixture,
  fixturePath,
  needsMediaDecoding,
  open,
  reload,
  rows,
  toast,
  watch,
} from "./helpers";

test.beforeEach(async ({ page }) => {
  await open(page);
});

test("état vide explicite (F-41)", async ({ page }) => {
  const w = watch(page);
  await expect(page.getByText("Aucune vidéo pour l'instant")).toBeVisible();
  await expect(page.locator("#playlist-empty")).toBeVisible();
  await expect(page.locator("#btn-clear")).toBeDisabled();
  expectClean(w);
});

test("charge des vidéos, affiche durée et miniature (F-01, F-20, F-40)", async ({
  page,
  browserName,
}) => {
  needsMediaDecoding(browserName);
  const w = watch(page);
  await addVideos(page, ["alpha", "bravo", "charlie"]);
  await expect(rows(page).locator(".row-name")).toHaveText([
    "alpha.webm",
    "bravo.webm",
    "charlie.webm",
  ]);
  await expect(rows(page).first().locator(".row-dur")).toHaveText("00:02");
  await expect(rows(page).first().locator(".row-thumb img")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator("#playlist-total")).toContainText("3 vidéos");
  expectClean(w);
});

test("glisser-déposer de fichiers sur la fenêtre (F-02)", async ({ page }) => {
  await open(page);
  const data = readFileSync(fixturePath("alpha")).toString("base64");
  const dt = await page.evaluateHandle((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "depose.webm", { type: "video/webm" }));
    transfer.items.add(new File(["texte"], "notes.txt", { type: "text/plain" }));
    return transfer;
  }, data);
  await page.dispatchEvent("body", "dragenter", { dataTransfer: dt });
  await expect(page.locator("#drop-overlay")).toBeVisible();
  await page.dispatchEvent("body", "drop", { dataTransfer: dt });
  await expect(page.locator("#drop-overlay")).toBeHidden();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(".row-name")).toHaveText("depose.webm");
  await expect(toast(page, /1 fichier\(s\) ignoré\(s\)/)).toBeVisible();
});

test("lecture, passage automatique et fin de file (F-10, F-11, F-21)", async ({
  page,
  browserName,
}) => {
  needsMediaDecoding(browserName);
  const w = watch(page);
  await addVideos(page, ["alpha", "bravo"]);
  await page.locator("#btn-play").click();
  await expect(currentRow(page)).toContainText("alpha.webm");
  await expect(page.locator("#btn-play")).toHaveAttribute("aria-label", "Pause");
  // `ended` → vidéo suivante automatiquement
  await expect(currentRow(page)).toContainText("bravo.webm", { timeout: 10_000 });
  // fin de la file sans répétition
  await expect(toast(page, "Fin de la file de lecture.")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#btn-play")).toHaveAttribute("aria-label", "Lecture");
  expectClean(w);
});

test("shuffle sans répétition et précédent réel (F-22, F-23, F-24)", async ({
  page,
  browserName,
}) => {
  needsMediaDecoding(browserName);
  const w = watch(page);
  await addVideos(page, ["alpha", "bravo", "charlie", "delta"]);
  await page.locator("#btn-shuffle").click();
  await expect(page.locator("#btn-shuffle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#playlist-count")).toContainText("shuffle");

  const seen: string[] = [];
  await page.locator("#btn-play").click();
  await page.locator("#btn-play").click(); // pause : on navigue manuellement
  seen.push(await currentName(page));
  for (let i = 0; i < 3; i++) {
    await page.locator("#btn-next").click();
    await expect.poll(() => currentName(page)).not.toBe(seen.at(-1));
    seen.push(await currentName(page));
  }
  expect(new Set(seen).size).toBe(4);

  // « Précédent » remonte l'historique réel, dans l'ordre inverse du tirage.
  await page.locator("#btn-prev").click();
  await expect.poll(() => currentName(page)).toBe(seen[2]);
  await page.locator("#btn-prev").click();
  await expect.poll(() => currentName(page)).toBe(seen[1]);
  await expect(currentRow(page).locator(".row-meta")).toHaveText("En cours");
  expectClean(w);
});

test("modes de répétition (F-25)", async ({ page }) => {
  await addVideos(page, ["alpha"]);
  const btn = page.locator("#btn-repeat");
  await expect(btn).toHaveAccessibleName("Répétition désactivée");
  await btn.click();
  await expect(btn).toHaveAccessibleName("Répéter la playlist");
  await btn.click();
  await expect(btn).toHaveAccessibleName("Répéter cette vidéo");
  expect(await page.locator("#video").evaluate((v: HTMLVideoElement) => v.loop)).toBe(true);
  await btn.click();
  await expect(btn).toHaveAccessibleName("Répétition désactivée");
});

test("raccourcis clavier (F-13)", async ({ page, browserName }) => {
  needsMediaDecoding(browserName);
  await addVideos(page, ["alpha", "bravo", "charlie"]);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("k");
  await expect(page.locator("#btn-play")).toHaveAttribute("aria-label", "Pause");
  await page.keyboard.press("k");
  await expect(page.locator("#btn-play")).toHaveAttribute("aria-label", "Lecture");
  await page.keyboard.press("m");
  await expect(page.locator("#btn-mute")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("n");
  await expect(currentRow(page)).toContainText("bravo.webm");
  await page.keyboard.press("p");
  await expect(currentRow(page)).toContainText("alpha.webm");
  await page.keyboard.press("s");
  await expect(page.locator("#btn-shuffle")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Shift+?");
  await expect(page.locator("#dlg-help")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#dlg-help")).toBeHidden();
});

test("vitesse de lecture (F-14)", async ({ page, browserName }) => {
  needsMediaDecoding(browserName);
  await addVideos(page, ["alpha"]);
  await page.locator("#rate").selectOption("1.5");
  await page.locator("#btn-play").click();
  await expect
    .poll(() => page.locator("#video").evaluate((v: HTMLVideoElement) => v.playbackRate))
    .toBe(1.5);
});

test("réordonner au clavier et filtrer (F-26, F-28)", async ({ page }) => {
  await addVideos(page, ["alpha", "bravo", "charlie"]);
  await rows(page).first().locator(".row-handle").focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).locator(".row-name")).toHaveText([
    "bravo.webm",
    "alpha.webm",
    "charlie.webm",
  ]);
  // le focus suit l'élément déplacé
  await expect(rows(page).nth(1).locator(".row-handle")).toBeFocused();
  await page.keyboard.press("End");
  await expect(rows(page).locator(".row-name")).toHaveText([
    "bravo.webm",
    "charlie.webm",
    "alpha.webm",
  ]);

  await page.locator("#filter").fill("CHAR");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(".row-handle")).toBeDisabled();
  await page.locator("#filter").fill("");
  await expect(rows(page)).toHaveCount(3);
});

test("réordonner à la souris (F-26)", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "Le glisser-déposer HTML5 simulé n'est pas fiable sous WebKit",
  );
  await addVideos(page, ["alpha", "bravo", "charlie"]);
  await rows(page)
    .nth(0)
    .dragTo(rows(page).nth(2), { targetPosition: { x: 50, y: 50 } });
  await expect(rows(page).locator(".row-name")).toHaveText([
    "bravo.webm",
    "charlie.webm",
    "alpha.webm",
  ]);
});

test("retirer et vider la playlist (F-27)", async ({ page }) => {
  await addVideos(page, ["alpha", "bravo", "charlie"]);
  await page.getByRole("button", { name: "Retirer « bravo.webm » de la playlist" }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.locator("#btn-clear").click();
  await page.locator("#dlg-confirm-ok").click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("#playlist-empty")).toBeVisible();
});

test("format illisible signalé avant l'ajout (F-03)", async ({ page }) => {
  // Type MIME inexistant : refusé par canPlayType sur tous les moteurs (un .avi peut être
  // accepté par WebKit/GStreamer sous Linux).
  await page.locator("#input-files").setInputFiles({
    name: "inconnu.xyz",
    mimeType: "video/x-format-inexistant",
    buffer: Buffer.from("RIFF"),
  });
  await expect(toast(page, /Format non lisible par ce navigateur : inconnu\.xyz/)).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("fichier corrompu : erreur explicite et passage au suivant (F-41, T10)", async ({
  page,
  browserName,
}) => {
  needsMediaDecoding(browserName);
  await page.locator("#input-files").setInputFiles([fixture("corrompu"), fixture("alpha")]);
  await expect(rows(page)).toHaveCount(2);
  await page.locator("#btn-play").click();
  await expect(toast(page, /Impossible de lire « corrompu\.webm »/)).toBeVisible();
  await expect(rows(page).first().locator(".row-meta")).toContainText("Illisible");
  await expect(currentRow(page)).toContainText("alpha.webm");
});

test("persistance, réassociation et reprise (F-30 → F-33)", async ({ page, browserName }) => {
  needsMediaDecoding(browserName);
  await addVideos(page, ["alpha", "bravo"]);
  await expect(rows(page).first().locator(".row-dur")).toHaveText("00:02");
  await page.locator("#btn-shuffle").click();
  await page.locator("#btn-repeat").click();
  await page.locator("#volume").fill("0.4");
  await page.waitForTimeout(400); // laisse passer la sauvegarde différée

  await reload(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator("#btn-shuffle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#btn-repeat")).toHaveAccessibleName("Répéter la playlist");
  await expect(page.locator("#volume")).toHaveValue("0.4");
  await expect(rows(page).first().locator(".row-meta")).toHaveText("À réassocier");
  await expect(page.locator("#relink")).toBeVisible();

  await page.locator("#input-relink").setInputFiles([fixturePath("alpha"), fixturePath("bravo")]);
  await expect(page.locator("#relink")).toBeHidden();
  await expect(toast(page, "2 fichier(s) réassocié(s).")).toBeVisible();
  await page.locator("#btn-play").click();
  await expect(page.locator("#btn-play")).toHaveAttribute("aria-label", "Pause");
});

test("aucune trace sans utilisation : pas de base créée à la simple visite", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(300);
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(dbs).not.toContain("shuffle");
});

test("effacer toutes les données locales (F-34)", async ({ page }) => {
  await addVideos(page, ["alpha"]);
  await page.waitForTimeout(400);
  await page.locator("#btn-settings").click();
  await expect(page.locator("#stat-count")).toHaveText("1");
  await page.locator("#btn-erase").click();
  await page.locator("#dlg-confirm-ok").click();
  await expect(toast(page, "Toutes les données locales ont été effacées.")).toBeVisible();
  await reload(page);
  await expect(rows(page)).toHaveCount(0);
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(dbs).not.toContain("shuffle");
});

test("export puis import JSON (F-35)", async ({ page }) => {
  await addVideos(page, ["alpha", "bravo"]);
  await page.locator("#btn-settings").click();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#btn-export").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^shuffle-playlist-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  await page.keyboard.press("Escape");

  await page.locator("#btn-clear").click();
  await page.locator("#dlg-confirm-ok").click();
  await expect(rows(page)).toHaveCount(0);

  await page.locator("#input-import").setInputFiles(path);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first().locator(".row-meta")).toHaveText("À réassocier");
});

test("thème clair (F-42)", async ({ page }) => {
  await page.locator("#btn-settings").click();
  await page.getByLabel("Clair").check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await reload(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("mode cinéma plein écran (F-12)", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Fullscreen API non disponible en WebKit headless");
  await addVideos(page, ["alpha", "bravo"]);
  await page.locator("#btn-fullscreen").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe("stage");
  await expect(page.locator("#cinema")).toBeVisible();
  await expect(page.locator("#cinema-diag-text")).toContainText("CSP stricte active");
  await expect(page.locator("#cinema-diag-text")).toContainText("0 requête sortante");
  await page.keyboard.press("f");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
});
