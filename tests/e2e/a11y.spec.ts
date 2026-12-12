// Accessibilité automatisée (NF-10 → NF-13) : 0 violation « serious » ou « critical ».
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addVideos, needsMediaDecoding, open } from "./helpers";

async function audit(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const blocking = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    blocking.map(
      (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`,
    ),
  ).toEqual([]);
}

test("page vide", async ({ page }) => {
  await open(page);
  await audit(page);
});

test("playlist remplie, thème sombre puis clair", async ({ page, browserName }) => {
  needsMediaDecoding(browserName); // lance une lecture : sinon les notifications d'erreur faussent l'audit
  test.slow(); // trois audits axe complets pendant la lecture
  await open(page);
  await addVideos(page, ["alpha", "bravo", "charlie"]);
  await page.locator("#btn-play").click();
  await audit(page);
  await page.locator("#btn-settings").click();
  await audit(page);
  await page.getByLabel("Clair").check();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400); // fin des transitions de couleur (0,15 s) avant de mesurer le contraste
  await audit(page);
});

test("tous les contrôles sont atteignables au clavier (NF-11)", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "WebKit ne tabule pas sur les boutons par défaut (réglage système)",
  );
  await open(page);
  await addVideos(page, ["alpha"]);
  const reached = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(() => document.activeElement?.id ?? "");
    if (id) reached.add(id);
  }
  for (const id of [
    "btn-add",
    "btn-settings",
    "btn-shuffle",
    "btn-play",
    "btn-next",
    "volume",
    "rate",
    "filter",
  ]) {
    expect(reached, `#${id} atteignable`).toContain(id);
  }
});
