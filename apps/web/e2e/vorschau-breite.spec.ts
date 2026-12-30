import { expect, type Locator, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { receiptJpeg } from "./belegbild.ts";
import { axeVerstoesse, belegLoeschen } from "./einrichtung.ts";
import { HANDY, LAPTOP } from "./kopfzeile.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { bilder, gehe, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/** Griff zwischen Formular und angehefteter Vorschau (#3618): ziehen, Tastatur, merken, zurücksetzen, Mindestbreiten */

test.use({ storageState: SESSION, viewport: LAPTOP });

const DATEIEN = ["breite-eins.jpg", "breite-zwei.jpg"] as const;
const griff = (page: Page) => page.getByRole("separator", { name: /^Breite de[rs] / });
const rechnung = (page: Page) => page.getByRole("region", { name: "Vorschau", exact: true });
const beleg = (page: Page) => page.getByRole("region", { name: "Beleg", exact: true });
const breite = async (element: Locator) => (await element.boundingBox())!.width;

/** Zieht den Griff waagerecht mit der Maus, auf der Höhe seines Strichs */
async function ziehen(page: Page, um: number) {
  const box = (await griff(page).locator(".preview-splitter-grip").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + um, y, { steps: 6 });
  await page.mouse.up();
  await bilder(page);
}

test("Rechnung: Vorschau breiter ziehen behält die Eingaben, bleibt nach dem Neuladen, Doppelklick setzt zurück", async ({ page }) => {
  await gehe(page, "/rechnungen/neu");
  await expect(rechnung(page)).toBeVisible();
  await bezeichnungFeld(page, 1).fill("Breite prüfen");
  await page.evaluate(() => window.scrollTo(0, 80));
  const oben = await page.evaluate(() => window.scrollY);
  const formular = page.locator("#invoice-form");
  const abWerk = await breite(rechnung(page));

  await ziehen(page, -30);
  expect(Math.abs((await breite(rechnung(page))) - abWerk - 30)).toBeLessThanOrEqual(2);
  await expect(bezeichnungFeld(page, 1)).toHaveValue("Breite prüfen");
  expect(await page.evaluate(() => window.scrollY)).toBe(oben);

  // Weiter als erlaubt: Das Formular behält seine 640 px, die Vorschau ihre 420 px
  await ziehen(page, -900);
  expect(await breite(formular)).toBeGreaterThanOrEqual(640);
  await expect(griff(page)).toHaveAttribute("aria-valuenow", (await griff(page).getAttribute("aria-valuemax"))!);
  await ziehen(page, 900);
  expect(Math.round(await breite(rechnung(page)))).toBe(420);

  await ziehen(page, -30);
  const gewaehlt = await breite(rechnung(page));
  await page.reload();
  await warteAufHydrierung(page);
  await expect.poll(async () => Math.abs((await breite(rechnung(page))) - gewaehlt)).toBeLessThanOrEqual(1);

  await griff(page).dblclick();
  await expect.poll(() => breite(rechnung(page))).toBe(abWerk);
  expect(await page.evaluate(() => localStorage.getItem("haben-vorschau-breite"))).toBeNull();
});

test("Rechnung: Griff 16 px breit (am Tablet 24 px), Klick, rechte Taste und Strg+Pfeil merken nichts, Tastatur mit Namen und Wert, am Handy und ohne Vorschau keiner", async ({
  page,
  browser,
}) => {
  await gehe(page, "/rechnungen/neu");
  await test.step("Rechnung am Tablet quer: Der Griff ist mit dem Finger 24 px breit, mit der Maus so breit wie der Abstand", async () => {
    expect(await breite(griff(page))).toBe(16);
    const tablet = await browser.newPage({ storageState: SESSION, viewport: { width: 1470, height: 900 }, hasTouch: true, isMobile: true });
    await gehe(tablet, "/rechnungen/neu");
    expect(await breite(griff(tablet))).toBe(24);
    await tablet.close();
  });
  await test.step("Rechnung: Klick ohne Ziehen, Ziehen mit der rechten Taste und Strg+Pfeil merken sich keine Breite", async () => {
    const gemerkt = () => page.evaluate(() => localStorage.getItem("haben-vorschau-breite"));
    const box = (await griff(page).locator(".preview-splitter-grip").boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.up();
    await bilder(page);
    expect(await gemerkt(), "Klick").toBeNull();

    await page.mouse.down({ button: "right" });
    await page.mouse.move(x - 40, y, { steps: 4 });
    await page.mouse.up({ button: "right" });
    await bilder(page);
    expect(await gemerkt(), "rechte Taste").toBeNull();

    await griff(page).focus();
    await page.keyboard.press("Control+ArrowLeft");
    await bilder(page);
    expect(await gemerkt(), "Strg+Pfeil").toBeNull();
  });
  await test.step("Rechnung: Griff mit der Tastatur, benannt und mit Wert; am Handy und ohne angeheftete Vorschau fehlt er", async () => {
    await expect(rechnung(page)).toBeVisible();
    const wert = async () => Number(await griff(page).getAttribute("aria-valuenow"));
    const vorher = await wert();
    await griff(page).focus();
    // Die Vorschau steht rechts: Pfeil nach links verschiebt die Grenze nach links und macht sie breiter
    await page.keyboard.press("ArrowLeft");
    await expect.poll(wert).toBeGreaterThan(vorher);
    await page.keyboard.press("ArrowRight");
    await expect.poll(wert).toBe(vorher);
    await page.keyboard.press("Home");
    await expect.poll(() => breite(rechnung(page)).then(Math.round)).toBe(420);
    await page.keyboard.press("End");
    await expect.poll(() => breite(page.locator("#invoice-form")).then(Math.round)).toBe(640);
    expect(await axeVerstoesse(page)).toEqual([]);
    await page.keyboard.press("Enter");
    await expect.poll(wert).toBe(vorher);

    await page.setViewportSize(HANDY);
    await expect(griff(page)).toHaveCount(0);
    await page.setViewportSize(LAPTOP);
    await rechnung(page).getByRole("button", { name: "Ausblenden" }).click();
    await expect(griff(page)).toHaveCount(0);
  });
});

test("Beleg: eingepasst wächst er mit, bleibt beim nächsten Beleg und hält die Mindestbreiten im schmaleren Fenster", async ({ page, browser }) => {
  const oeffnen = async (name: string) => {
    await gehe(page, "/belege");
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    await warteAufSeite(page);
  };
  await gehe(page, "/belege");
  for (const name of DATEIEN) {
    await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, name) }]);
    await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  }

  await oeffnen(DATEIEN[0]);
  const seite = page.getByRole("region", { name: "Seitenansicht" }).locator("img").first();
  await expect(seite).toBeVisible();
  const [spalteVorher, seiteVorher] = [await breite(beleg(page)), await breite(seite)];
  // Der Beleg steht links: nach rechts gezogen wird er breiter
  await ziehen(page, 120);
  const gewaehlt = await breite(beleg(page));
  expect(Math.abs(gewaehlt - spalteVorher - 120)).toBeLessThanOrEqual(2);
  await expect.poll(async () => (await breite(seite)) - seiteVorher).toBeGreaterThan(100);

  await oeffnen(DATEIEN[1]);
  await expect.poll(async () => Math.abs((await breite(beleg(page))) - gewaehlt)).toBeLessThanOrEqual(1);

  // So breit wie möglich gemerkt, dann das Fenster schmaler: Das Formular behält 540 px
  await griff(page).focus();
  // Am Griff verschieben die Pfeile die Grenze; sonst wechseln sie auf dieser Seite den Beleg
  const url = page.url();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => breite(beleg(page))).toBeLessThan(gewaehlt - 5);
  expect(page.url()).toBe(url);
  await page.keyboard.press("End");
  await page.setViewportSize({ width: 1240, height: LAPTOP.height });
  await expect.poll(() => breite(page.locator(".preview-layout > .stack")).then(Math.round)).toBe(540);
  expect(await breite(beleg(page))).toBeGreaterThanOrEqual(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // Die Rechnung hat ihre eigene Breite
  expect(await page.evaluate(() => localStorage.getItem("haben-vorschau-breite"))).toBeNull();

  // Andere Tests zählen die Belege
  await page.setViewportSize(LAPTOP);
  for (const name of DATEIEN) {
    await oeffnen(name);
    const offen = page.url();
    await belegLoeschen(page);
    await page.waitForURL((u) => u.href !== offen);
  }
});
