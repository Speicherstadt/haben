import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { pdfWithXml } from "../src/server/test-pdf.ts";
import { SESSION } from "./daten.ts";
import { axeVerstoesse, belegMenue, bestaetigen } from "./einrichtung.ts";
import { HANDY, LAPTOP } from "./kopfzeile.ts";
import { gehe } from "./warten.ts";

/** Darstellung der E-Rechnung aus dem XML, bei ZUGFeRD umschaltbar auf das PDF (#3902) */

test.use({ storageState: SESSION, viewport: LAPTOP });
test.describe.configure({ mode: "serial" });

const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8");
const NAMEN = ["erechnung-anzeige.pdf", "erechnung-anzeige.xml"] as const;
const adressen = new Map<string, string>();

async function oeffnen(page: Page, name: string) {
  await gehe(page, adressen.get(name)!);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: SESSION });
  // Zwei Rechnungsnummern, sonst meldet der zweite Beleg eine Dublette
  const dateien = [
    { name: NAMEN[0], mimeType: "application/pdf", buffer: Buffer.from(await pdfWithXml(xml.replace("RE-2026/0815", "RE-ANZEIGE-1"))) },
    { name: NAMEN[1], mimeType: "application/xml", buffer: Buffer.from(xml.replace("RE-2026/0815", "RE-ANZEIGE-2")) },
  ];
  for (const datei of dateien) {
    await gehe(page, "/belege");
    await page.locator("input[type=file][multiple]").setInputFiles([datei]);
    await expect(page.getByText(`${datei.name}: abgelegt.`)).toBeVisible();
    await gehe(page, "/belege");
    // Die Liste nennt Lieferant und Rechnungsnummer, nicht den Dateinamen
    await page.getByRole("link", { name: new RegExp(`RE-ANZEIGE-${datei.name.endsWith(".pdf") ? 1 : 2}`) }).click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    adressen.set(datei.name, new URL(page.url()).pathname);
  }
  await page.close();
});

test.afterAll(async ({ browser }) => {
  // Andere Tests zählen die Belege
  const page = await browser.newPage({ storageState: SESSION });
  for (const name of NAMEN) {
    await oeffnen(page, name);
    await belegMenue(page, "Löschen");
    await bestaetigen(page, "Beleg löschen");
    await page.waitForURL((url) => url.pathname !== adressen.get(name));
  }
  await page.close();
});

test("ZUGFeRD zeigt die E-Rechnung und schaltet auf das PDF um", async ({ page }) => {
  await oeffnen(page, NAMEN[0]);
  const darstellung = page.getByRole("region", { name: "E-Rechnung", exact: true });
  await expect(darstellung).toContainText("RE-ANZEIGE-1");
  await expect(darstellung).toContainText("Netzwerk Hosting GmbH");
  await expect(darstellung.getByRole("columnheader", { name: "Beschreibung" })).toBeVisible();
  // Verkäufer steht zugeklappt mit dem Namen dahinter, aufgeklappt mit Anschrift
  const verkaeufer = darstellung.getByRole("group").filter({ hasText: "Verkäufer" });
  await expect(verkaeufer.locator("p").first()).toBeHidden();
  await verkaeufer.getByRole("heading", { name: "Verkäufer" }).click();
  await expect(verkaeufer.locator("p").first()).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);
  // Kein Name und kein Betrag bricht mitten im Wort um (Wörter sind durch Leerzeichen und Bindestrich getrennt)
  const zerrissen = await darstellung.evaluate((el) =>
    [...el.querySelectorAll("dt, dt *, th, .e-rechnung-summen dd")].flatMap((element) =>
      [...element.childNodes]
        .filter((knoten) => knoten.nodeType === Node.TEXT_NODE)
        .flatMap((knoten) =>
          [...(knoten.textContent ?? "").matchAll(/[^ -]{2,}/g)].flatMap((wort) => {
            const bereich = document.createRange();
            bereich.setStart(knoten, wort.index);
            bereich.setEnd(knoten, wort.index + wort[0].length);
            return bereich.getClientRects().length > 1 ? [wort[0]] : [];
          }),
        ),
    ),
  );
  expect(zerrissen).toEqual([]);
  // Codes stehen nur im Tooltip, als „Name (Code)“
  await expect(darstellung.locator(".e-rechnung-code").first()).toHaveAttribute("title", /\([A-Z0-9]+\)/);
  // Mehrzeilige Texte der Rechnung behalten ihre Zeilen
  await expect(darstellung.locator(".e-rechnung-text").first()).toHaveCSS("white-space", "pre-line");

  const wahl = page.getByRole("group", { name: "Darstellung der Rechnung" });
  await wahl.getByRole("button", { name: "PDF", exact: true }).click();
  await expect(page.getByRole("img", { name: "Seite 1" })).toBeVisible();
  await expect(darstellung).toHaveCount(0);
  await wahl.getByRole("button", { name: "E-Rechnung", exact: true }).click();
  await expect(darstellung).toBeVisible();
});

test("Im Fenster der Belegliste rollt die Darstellung selbst, „Nächster Beleg“ bleibt im Blick", async ({ page }) => {
  await page.setViewportSize(HANDY);
  await gehe(page, "/belege?suche=erechnung-anzeige");
  await page.getByRole("button", { name: new RegExp(`^Vorschau von .*RE-ANZEIGE-1|^Vorschau von ${NAMEN[0]}`) }).click();
  const fenster = page.getByRole("dialog");
  const darstellung = fenster.getByRole("region", { name: "E-Rechnung", exact: true });
  await expect(darstellung).toContainText("RE-ANZEIGE-1");
  await expect(fenster.getByRole("button", { name: "Nächster Beleg" })).toBeInViewport({ ratio: 1 });
  expect(await darstellung.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
});

test("Im Fenster der Belegliste füllt das PDF einer E-Rechnung die Höhe wie jedes PDF", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await gehe(page, "/belege?suche=erechnung-anzeige");
  await page.getByRole("button", { name: new RegExp(`^Vorschau von .*RE-ANZEIGE-1|^Vorschau von ${NAMEN[0]}`) }).click();
  const fenster = page.getByRole("dialog");
  await fenster.getByRole("button", { name: "PDF", exact: true }).click();
  await expect(fenster.getByRole("img", { name: "Seite 1" })).toBeVisible();
  expect((await fenster.locator(".beleg-ansicht").boundingBox())!.height).toBeGreaterThan(600);
});

test("Reines XML am Handy, hell und dunkel, ohne Umschalter", async ({ page }) => {
  await page.setViewportSize(HANDY);
  await oeffnen(page, NAMEN[1]);
  await page.locator(".action-bar").getByRole("button", { name: "Beleg" }).click();
  const darstellung = page.getByRole("region", { name: "E-Rechnung", exact: true });
  await expect(darstellung).toContainText("RE-ANZEIGE-2");
  await expect(page.getByRole("group", { name: "Darstellung der Rechnung" })).toHaveCount(0);
  for (const mode of ["light", "dark"]) {
    await page.evaluate((mode) => Object.assign(document.documentElement.dataset, { mode }), mode);
    // Knöpfe blenden ihre Farbe über; mitten darin misst axe einen falschen Kontrast
    // Nur Übergänge: Eine laufende Daueranimation (Status „Wird ausgelesen“) endet nie, ein abgebrochener Übergang lehnt ab
    await page.evaluate(() =>
      Promise.allSettled(
        document
          .getAnimations()
          .filter((animation) => animation instanceof CSSTransition)
          .map((animation) => animation.finished),
      ),
    );
    expect(await axeVerstoesse(page), mode).toEqual([]);
  }
  // Nichts ragt waagrecht aus der Darstellung
  expect(await darstellung.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});
