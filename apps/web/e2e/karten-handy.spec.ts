import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { warteAufSeite } from "./warten.ts";

/**
 * Karten am Handy (DESIGN.md, Karten): bis 640 px 8 px Rand zur Bildschirmkante und 16 px Innenabstand, Linie und Ecken
 * bleiben. Seitenkopf und Aktionsleiste fluchten mit den Karten, bei 320 px rollt keine Seite seitlich.
 * Mit den Daten und der Sitzung aus app.spec.ts (Projekt „mit-daten“); geschrieben wird nichts.
 */

test.use({ storageState: SESSION });

/** Lage der ersten Karte im Inhalt und ihres Inhalts, dazu Titel und erster Knopf der Aktionsleiste, alles in px vom linken Rand */
const messen = (page: Page) =>
  page.evaluate(() => {
    const karte = document.querySelector(".main .card")!;
    const box = karte.getBoundingClientRect();
    const stil = getComputedStyle(karte);
    const leiste = document.querySelector(".main > .action-bar .btn");
    return {
      links: box.left,
      rechts: window.innerWidth - box.right,
      innen: Number.parseFloat(stil.paddingLeft),
      linie: stil.borderLeftWidth,
      ecken: stil.borderTopLeftRadius,
      titel: document.querySelector(".main > .page-head h1")!.getBoundingClientRect().left,
      leiste: leiste && leiste.getBoundingClientRect().height > 0 ? leiste.getBoundingClientRect().left : null,
    };
  });

for (const [breite, rand, innen] of [
  [375, 8, 16],
  [640, 8, 16],
  [641, 16, 20],
] as const) {
  test(`Rechnungseditor bei ${breite} px: Karten ${rand} px vom Rand, ${innen} px Innenabstand, Kopf und Leiste bündig`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 812 });
    await page.goto("/rechnungen/neu");
    await warteAufSeite(page);
    const m = await messen(page);
    expect(m.links, "Abstand links").toBeCloseTo(rand, 0);
    expect(m.rechts, "Abstand rechts").toBeCloseTo(rand, 0);
    expect(m.innen, "Innenabstand").toBe(innen);
    // Die Karte wird nicht randlos: Linie und runde Ecken bleiben
    expect(m.linie).toBe("1px");
    expect(m.ecken).toBe("12px");
    expect(m.titel, "Titel bündig mit der Karte").toBeCloseTo(m.links, 0);
    if (m.leiste !== null) expect(m.leiste, "Aktionsleiste bündig mit der Karte").toBeCloseTo(m.links, 0);
  });
}

test("Bei 320 px rollt keine Seite mit Karten seitlich", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const pfad of ["/", "/rechnungen/neu", "/belege", "/bank", "/einstellungen", "/kontakte"]) {
    await page.goto(pfad);
    await warteAufSeite(page);
    const breite = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(breite, `${pfad} rollt seitlich`).toBeLessThanOrEqual(320);
  }
});
