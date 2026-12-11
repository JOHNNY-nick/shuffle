// Tests de sécurité E2E (cahier technique § 5 et § 7) — exécutés sous la CSP de production.
import { expect, test } from "@playwright/test";
import { addVideos, expectClean, fixture, open, reload, rows, toast, watch } from "./helpers";

test("en-têtes de sécurité servis (S-01, S-02)", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  const csp = h["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain("unsafe-inline");
  expect(csp).not.toContain("unsafe-eval");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("require-trusted-types-for 'script'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["cross-origin-opener-policy"]).toBe("same-origin");
  expect(h["permissions-policy"]).toContain("camera=()");
});

test("XSS par nom de fichier : affiché littéralement, jamais exécuté (S-03, T1)", async ({
  page,
}) => {
  const w = watch(page);
  await open(page);
  const evil = "<img src=x onerror=alert(1)>.webm";
  await page.locator("#input-files").setInputFiles({ ...fixture("alpha"), name: evil });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(".row-name")).toHaveText(evil);
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await page.locator("#btn-play").click();
  await expect(page.locator("#stage-meta")).toContainText(evil);
  await page.waitForTimeout(500);
  expect(w.dialogs).toEqual([]);
  expectClean(w);
});

test("Trusted Types : toute affectation innerHTML est bloquée (S-01, S-03)", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Trusted Types : vérification sur Chromium");
  await open(page);
  const result = await page.evaluate(() => {
    try {
      document.body.insertAdjacentHTML("beforeend", "<b id=tt-probe>x</b>");
      return "autorisé";
    } catch (e) {
      return e instanceof TypeError ? "bloqué" : "autre";
    }
  });
  expect(result).toBe("bloqué");
});

test("CSP : un script inline injecté ne s'exécute pas (S-01)", async ({ page }) => {
  await open(page);
  // NB : page.evaluate passe par le protocole DevTools, qui n'est pas soumis à la CSP ;
  // on vérifie donc le comportement d'un <script> inline inséré dans le document.
  await page.evaluate(() => {
    const s = document.createElement("script");
    try {
      s.text = "window.__pwned = true";
    } catch {
      // Trusted Types refuse déjà l'affectation du texte du script.
    }
    document.head.append(s);
  });
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>)["__pwned"]),
  ).toBeUndefined();
});

test("URL distante : seules les adresses https:// sont acceptées (S-05)", async ({ page }) => {
  const w = watch(page);
  await open(page);
  for (const bad of [
    "javascript:alert(1)",
    "data:video/mp4;base64,AAAA",
    "http://exemple.org/v.mp4",
  ]) {
    await page.locator("#btn-url").click();
    await page.locator("#url-input").fill(bad);
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.locator("#url-error")).toContainText("https://");
    await page.keyboard.press("Escape");
  }
  await expect(rows(page)).toHaveCount(0);
  expectClean(w);
});

test("import JSON malveillant refusé (S-04, T3)", async ({ page }) => {
  await open(page);
  const evil = {
    format: "shuffle-playlist",
    version: 1,
    exportedAt: "2026-12-11T10:00:00.000Z",
    entries: [
      {
        id: "4f9a3b2c-1d2e-4f5a-8b6c-7d8e9f0a1b2c",
        name: "piège",
        size: 0,
        lastModified: 0,
        type: "video/mp4",
        source: "url",
        url: "javascript:alert(document.domain)",
      },
    ],
  };
  await page.locator("#input-import").setInputFiles({
    name: "playlist.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(evil)),
  });
  await expect(toast(page, "Ce fichier n'est pas une playlist Shuffle valide.")).toBeVisible();
  await page.locator("#input-import").setInputFiles({
    name: "cassé.json",
    mimeType: "application/json",
    buffer: Buffer.from("{pas du json"),
  });
  await expect(toast(page, "Ce fichier n'est pas un JSON valide.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("IndexedDB empoisonnée : données invalides ignorées (S-04, T2)", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await addVideos(page, ["alpha"]);
  await page.waitForTimeout(400);
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("shuffle", 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("videos", "readwrite");
          tx.objectStore("videos").put(
            { id: "evil", name: "<svg onload=alert(1)>", source: "file" },
            "evil",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            reject(new Error("tx"));
          };
        };
      }),
  );
  await reload(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(".row-name")).toHaveText("alpha.webm");
  expect(w.dialogs).toEqual([]);
});

test("aucune requête sortante ; les vidéos ne quittent pas le navigateur (O4, S-42)", async ({
  page,
}) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD") sent.push(`${r.method()} ${r.url()}`);
  });
  const w = watch(page);
  await open(page);
  await addVideos(page, ["alpha", "bravo"]);
  await page.locator("#btn-play").click();
  await page.waitForTimeout(1500);
  expect(sent).toEqual([]);
  expectClean(w);
});

test("Object URLs révoquées après suppression (S-06, T11)", async ({ page, browserName }) => {
  // Firefox peut resservir une image révoquée depuis son cache ; la révocation elle-même
  // est vérifiée en test unitaire (ObjectUrlRegistry).
  test.skip(browserName !== "chromium", "Vérification par chargement d'image : Chromium");
  await open(page);
  await addVideos(page, ["alpha", "bravo"]);
  await expect(rows(page).first().locator(".row-thumb img")).toHaveAttribute("src", /^blob:/);
  const thumb = await rows(page).first().locator(".row-thumb img").getAttribute("src");
  await page.getByRole("button", { name: "Retirer « alpha.webm » de la playlist" }).click();
  await expect(rows(page)).toHaveCount(1);
  // Une URL révoquée ne peut plus être chargée.
  const loadable = await page.evaluate(
    (src) =>
      new Promise<boolean>((resolve) => {
        const img = new Image();
        img.onload = () => {
          resolve(true);
        };
        img.onerror = () => {
          resolve(false);
        };
        img.src = src ?? "";
      }),
    thumb,
  );
  expect(loadable).toBe(false);
});
