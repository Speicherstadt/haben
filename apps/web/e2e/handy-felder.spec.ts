import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { HANDY } from "./kopfzeile.ts";
import { gehe } from "./warten.ts";

/**
 * Safari auf dem iPhone vergrößert die Seite beim Fokus in ein Feld mit einer Schrift unter 16 px und bleibt danach
 * vergrößert: Die Seite lässt sich seitlich verschieben und ist links und rechts abgeschnitten. Chromium zoomt nicht,
 * darum prüft der Test die Ursache, die berechnete Schriftgröße der Felder auf einem Touch-Gerät, und dass die größere
 * Schrift nichts über den Rand schiebt. Mit den Daten und der Sitzung aus dem Grundbestand (Projekt „mit-daten“).
 */

test.use({ storageState: SESSION, viewport: HANDY, hasTouch: true, isMobile: true });

/** Kleinstes Handy, für das die Oberfläche gedacht ist (WCAG 1.4.10) */
const SCHMAL = { width: 320, height: 640 };

const FORMULARE = [
  "/rechnungen/neu",
  "/buchungen/neu",
  "/dauerbelege/neu",
  "/anlagen/neu",
  "/kontakte/neu",
  "/lohn/mitarbeiter/neu",
  "/einstellungen?bereich=firma",
  "/einstellungen?bereich=gestaltung",
];

/** Felder, in die getippt wird oder die eine Auswahl öffnen; Häkchen und Datei-Wähler zoomen nicht */
function zuKleineFelder(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>("input, select, textarea")]
      .filter((feld) => feld.getClientRects().length > 0 && !["checkbox", "radio", "file", "hidden"].includes(feld.type))
      .map((feld) => ({ feld, groesse: Number.parseFloat(getComputedStyle(feld).fontSize) }))
      .filter(({ groesse }) => groesse < 16)
      .map(({ feld, groesse }) => `${feld.tagName.toLowerCase()}.${feld.className || feld.name}: ${groesse}px`),
  );
}

function ueberstand(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function laden(page: Page, pfad: string): Promise<void> {
  await gehe(page, pfad);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

for (const pfad of FORMULARE) {
  test(`${pfad}: kein Feld zoomt die Seite beim Fokus`, async ({ page }) => {
    await laden(page, pfad);
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "Touch-Gerät").toBe(true);
    expect(await zuKleineFelder(page)).toEqual([]);
  });

  test(`${pfad}: größere Schrift schiebt nichts über den Rand, auch auf dem schmalsten Handy`, async ({ page }) => {
    await laden(page, pfad);
    expect(await ueberstand(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize(SCHMAL);
    expect(await ueberstand(page)).toBeLessThanOrEqual(1);
  });
}

test("„Spalten zuordnen“: Bricht die Knopfzeile um, bleiben beide Knöpfe im Bild, und das Feld mit Fokus hält Abstand zu ihr (#4123)", async ({ page }) => {
  await page.setViewportSize(SCHMAL);
  await laden(page, "/bank");
  const datei = readFileSync(new URL("../../../packages/import/test-fixtures/unbekannte-bank-soll-haben.csv", import.meta.url));
  await page.locator('input[type=file][aria-label="Kontoauszugsdateien"]').setInputFiles([{ name: "umsaetze.csv", mimeType: "text/csv", buffer: datei }]);
  await page.getByRole("button", { name: "Spalten zuordnen" }).click();
  const dialog = page.getByRole("dialog", { name: "Spalten zuordnen" });
  const abbrechen = dialog.getByRole("button", { name: "Abbrechen" });
  const importieren = dialog.getByRole("button", { name: /Umsätze importieren$/ });
  await expect(importieren).toBeInViewport({ ratio: 1 });
  await expect(abbrechen).toBeInViewport({ ratio: 1 });
  expect((await importieren.boundingBox())!.y, "umgebrochen").toBeGreaterThan((await abbrechen.boundingBox())!.y);

  // Beim Tippen scrollt der Browser das Feld nur bis zu diesem Abstand herein
  await dialog.getByLabel("Buchungstag", { exact: true }).focus();
  const { abstand, zeile } = await dialog.locator("form").evaluate((form) => ({
    abstand: Number.parseFloat(getComputedStyle(form).scrollPaddingBottom),
    zeile: form.querySelector(":scope > .actions")!.getBoundingClientRect().height,
  }));
  expect(abstand).toBeGreaterThan(zeile);
  await abbrechen.click();
  await expect(dialog).toBeHidden();
});

test("Die Darstellung im Handy-Menü zoomt die Seite nicht und ist 44px hoch", async ({ page }) => {
  await laden(page, "/");
  await page.getByRole("button", { name: "Menü" }).click();
  // Ein Knopf, kein Eingabefeld: Safari vergrößert nur beim Fokus in ein Feld. Die schmale Leiste des Desktops steht
  // verborgen daneben im DOM
  const themeField = page.getByRole("combobox", { name: "Darstellung" }).filter({ visible: true });
  await expect(themeField).toHaveCount(1);
  expect(await themeField.evaluate((el) => el.tagName)).toBe("BUTTON");
  expect((await themeField.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await themeField.click();
  // Am Handy ein Blatt von unten mit Modus und Farbe als Radiogruppen (ThemeSheet)
  await expect(page.getByRole("dialog", { name: "Darstellung wählen" }).getByRole("group", { name: "Farbe" })).toBeVisible();
  expect(await zuKleineFelder(page)).toEqual([]);
});
