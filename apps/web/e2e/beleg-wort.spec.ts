import { expect, type Locator, test } from "@playwright/test";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { SESSION } from "./daten.ts";
import { axeVerstoesse, belegLoeschen } from "./einrichtung.ts";
import { LAPTOP } from "./kopfzeile.ts";
import { gehe, warteAufSeite } from "./warten.ts";

/** Wort aus der Vorschau in ein Belegfeld übernehmen (#2289). */

test.use({ storageState: SESSION, viewport: LAPTOP });
test.describe.configure({ mode: "serial" });

const NAME = "wort-aus-vorschau.pdf";
/** Beschriftung links, Wert rechts: Im PDF steht erst die ganze linke Spalte */
const PDF = textPdf([["Kontor Nord GmbH\nRechnungsnummer\nRechnungsdatum", "\nKN-4711\n14.12.2026"], "Anhang"]);
let adresse = "";

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: SESSION });
  await gehe(page, "/belege");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: NAME, mimeType: "application/pdf", buffer: Buffer.from(PDF) }]);
  await expect(page.getByText(`${NAME}: abgelegt.`)).toBeVisible();
  await page.getByRole("link", { name: new RegExp(NAME) }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  adresse = new URL(page.url()).pathname;
  await page.close();
});

test.afterAll(async ({ browser }) => {
  if (!adresse) return;
  const page = await browser.newPage({ storageState: SESSION });
  await page.goto(adresse);
  await belegLoeschen(page);
  await page.waitForURL((url) => url.pathname !== adresse);
  await page.close();
});

test("Wort aus der Vorschau in den Lieferanten übernehmen; gebuchte Belege haben keine Auswahl", async ({ page }) => {
  await gehe(page, adresse);
  const wahl = page.getByLabel("Wort übernehmen in");
  await expect(wahl).toBeVisible();
  // Wie auf der alten Seitenansicht: oben die Leiste, darunter die Wahl, dann die Seiten (Habens Leiste über `createToolbar`)
  const lage = async (l: Locator) => (await l.boundingBox())!;
  const [leiste, zeile, seiten] = await Promise.all([
    lage(page.getByRole("group", { name: "Ansicht", exact: true })),
    lage(page.locator(".beleg-ansicht-wahl")),
    lage(page.getByRole("region", { name: "Seitenansicht" })),
  ]);
  expect(zeile.y).toBeGreaterThanOrEqual(leiste.y + leiste.height - 1);
  expect(seiten.y).toBeGreaterThanOrEqual(zeile.y + zeile.height - 1);
  await expect(page.locator(".beleg-ansicht-wahl")).toContainText("Wort übernehmen in");
  await wahl.click();
  await page.getByRole("option", { name: "Rechnungssteller", exact: true }).click();
  await page
    .locator(".pdf-text-word")
    // Die Textebene hängt die Lücke zum nächsten Wort an („Kontor “); übernommen wird nur das Wort
    .filter({ hasText: /^Kontor\s*$/ })
    .click();
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Kontor");
  await expect(page.locator(".beleg-wort-wahl [role=status]")).toHaveText("„Kontor“ steht in Rechnungssteller.");

  // Der Grundbestand bucht den Dauerbeleg mit PDF-Vertrag vor mit-daten-3.
  await gehe(page, "/belege?status=alle");
  await page.getByRole("link", { name: /Hafen Immobilien GmbH MV-2026-17/ }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  await expect(page.locator(".pdf-text-word").filter({ hasText: "Mietvertrag" })).toBeVisible();
  await expect(page.getByLabel("Wort übernehmen in")).toHaveCount(0);
  await expect(page.locator(".wort-halt")).toHaveCount(0);
});

test("Wort mit der Tastatur: ein Halt mit Tab, Pfeile durch die Zeilen und auf die nächste Seite, Enter übernimmt", async ({ page }) => {
  await gehe(page, adresse);
  const wort = (name: string) => page.getByRole("listbox", { name: /^Wort übernehmen, Seite/ }).getByRole("option", { name, exact: true });
  const seiten = page.getByRole("region", { name: "Seitenansicht" });
  await expect(wort("Kontor")).toBeAttached();
  await page.getByLabel("Wort übernehmen in").focus();
  await page.keyboard.press("Tab");
  await expect(seiten).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(wort("Kontor")).toBeFocused();
  // Neben der Beschriftung steht der Wert, auch wenn die Textebene erst die ganze linke Spalte liefert
  await page.keyboard.press("ArrowDown");
  await expect(wort("Rechnungsnummer")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(wort("KN-4711")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Rechnungsnummer", { exact: true })).toHaveValue("KN-4711");
  await expect(page.locator(".beleg-wort-wahl [role=status]")).toHaveText("„KN-4711“ steht in Rechnungsnummer.");
  await expect(wort("KN-4711")).toBeFocused();
  expect(await axeVerstoesse(page)).toEqual([]);

  // Am Rand der Seite geht es auf der nächsten weiter; am letzten Wort bleibt der Pfeil stehen, statt den Beleg zu wechseln
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(wort("Anhang")).toBeFocused();
  await expect(wort("Anhang")).toBeInViewport();
  await page.keyboard.press("ArrowRight");
  await expect(wort("Anhang")).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(adresse);

  // Tab verlässt die Wörter: Es gibt nur diesen einen Halt. Zurück steht er noch auf demselben Wort
  await expect(page.locator(".wort-halt")).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(page.locator(".wort-halt:focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(wort("Anhang")).toBeFocused();
});

test("Ist Seite 2 gezeigt, führt Tab aus der Seitenansicht auf ihr Wort, nicht zu den Fundstellen auf Seite 1 (#2028)", async ({ page }) => {
  await gehe(page, adresse);
  const lieferant = page.getByLabel("Lieferant", { exact: true });
  await lieferant.fill("Kontor Nord GmbH");
  await lieferant.press("Escape");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.locator(".fund-nr")).not.toHaveCount(0);
  const seite = page.getByRole("spinbutton", { name: "Seite" }).or(page.getByRole("textbox", { name: "Seite" }));
  await seite.fill("2");
  await seite.press("Enter");
  const anhang = page.getByRole("listbox", { name: "Wort übernehmen, Seite 2" }).getByRole("option", { name: "Anhang" });
  await expect(anhang).toBeAttached();
  await page.getByLabel("Wort übernehmen in").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(anhang).toBeFocused();
});

test("Wer mit dem Fokus auf einem Wort weiterrollt, macht nach dem Verlassen auf der gezeigten Seite weiter", async ({ page }) => {
  await gehe(page, adresse);
  const wahl = page.getByLabel("Wort übernehmen in");
  const kontor = page.getByRole("listbox", { name: "Wort übernehmen, Seite 1" }).getByRole("option", { name: "Kontor", exact: true });
  await expect(kontor).toBeAttached();
  await wahl.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(kontor).toBeFocused();
  await page.getByRole("region", { name: "Seitenansicht" }).evaluate((bereich) => bereich.scrollTo(0, bereich.scrollHeight));
  await expect(kontor).not.toBeInViewport();
  await wahl.focus();
  await page.keyboard.press("Tab");
  const anhang = page.getByRole("listbox", { name: "Wort übernehmen, Seite 2" }).getByRole("option", { name: "Anhang" });
  await expect(anhang).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(anhang).toBeFocused();
});
