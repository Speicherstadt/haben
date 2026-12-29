import { expect, test, type Page } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { HANDY, LAPTOP, kopfUnterkante } from "./kopfzeile.ts";
import { gehe } from "./warten.ts";
import { kombinationen } from "./nacht.ts";

test.use({ storageState: SESSION });

async function sichtbarUnterKopf(page: Page, id: string) {
  const ziel = page.locator(id);
  await expect(ziel).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await ziel.evaluate((el) => el.getBoundingClientRect().top)) - (await kopfUnterkante(page))).toBeGreaterThanOrEqual(-1);
}

// Die Farben ändern nur Farb-Tokens, nicht den Kopf; dunkel gibt der Navigation einen Rand und damit am Handy eine andere Höhe.
// Am Laptop läuft dunkel deshalb nur nachts
for (const [geraet, viewport, modus] of kombinationen(
  [
    ["Laptop", LAPTOP, "hell"],
    ["Laptop", LAPTOP, "dunkel"],
    ["Handy", HANDY, "hell"],
    ["Handy", HANDY, "dunkel"],
  ] as const,
  ([geraet, , modus]) => geraet === "Handy" || modus === "hell",
)) {
  test(`Ankerziel unter dem Seitenkopf am ${geraet} (${modus})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((modus) => localStorage.setItem("haben-modus", modus), modus);
    await gehe(page, "/rechnungen/mahnwesen");
    await expect(page.locator("html")).toHaveAttribute("data-mode", modus === "hell" ? "light" : "dark");
    await page.locator('a[href$="#company-dunning"]').click();
    await sichtbarUnterKopf(page, "#company-dunning");
    const adresse = page.url();
    await page.goto("about:blank");
    await gehe(page, adresse);
    await sichtbarUnterKopf(page, "#company-dunning");
    await page.evaluate(() => {
      location.hash = "company-tax";
    });
    await sichtbarUnterKopf(page, "#company-tax");
  });
}
