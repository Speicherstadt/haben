import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { warteAufSeite } from "./warten.ts";

/**
 * Karten am Handy (DESIGN.md, Karten): bis 640 px 8 px Rand zur Bildschirmkante und 16 px Innenabstand, Linie und Ecken
 * bleiben. Seitenkopf und Aktionsleiste fluchten mit den Karten, was in einer Karte selbst einrückt, mit deren Innenkante,
 * und bei 320 px rollt keine Seite seitlich. Als Touch-Gerät (`pointer: coarse`), damit Felder und Knöpfe 44 px hoch sind.
 * Mit den Daten und der Sitzung aus app.spec.ts (Projekt „mit-daten“); geschrieben wird nichts.
 */

test.use({ storageState: SESSION, hasTouch: true, isMobile: true });

async function oeffnen(page: Page, pfad: string) {
  await page.goto(pfad);
  await warteAufSeite(page);
  // Sonst misst der Test etwa die Anmeldeseite
  expect(new URL(page.url()).pathname).toBe(new URL(pfad, page.url()).pathname);
  await expect(page.locator(".main > .page-head h1")).toBeVisible();
}

for (const [breite, rand, innen] of [
  [375, 8, 16],
  [640, 8, 16],
  [641, 16, 20],
] as const) {
  test(`Rechnungseditor bei ${breite} px: Karten ${rand} px vom Rand, ${innen} px Innenabstand, Kopf und Leiste bündig`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 812 });
    await oeffnen(page, "/rechnungen/neu");
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "Touch-Gerät").toBe(true);
    const leiste = page.locator(".main > .action-bar").getByRole("button", { name: "Speichern", exact: true });
    await expect(leiste).toBeVisible();
    expect((await leiste.boundingBox())!.height, "Knopf der Leiste").toBeGreaterThanOrEqual(44);
    const m = await page.evaluate(() => {
      const karte = document.querySelector(".main .card")!;
      const box = karte.getBoundingClientRect();
      const stil = getComputedStyle(karte);
      return {
        links: box.left,
        // clientWidth ohne Scrollleiste, sonst stünde rechts deren Breite mit
        rechts: document.documentElement.clientWidth - box.right,
        innen: Number.parseFloat(stil.paddingLeft),
        linie: stil.borderLeftWidth,
        ecken: stil.borderTopLeftRadius,
        titel: document.querySelector(".main > .page-head h1")!.getBoundingClientRect().left,
      };
    });
    expect(m.links, "Abstand links").toBeCloseTo(rand, 0);
    expect(m.rechts, "Abstand rechts").toBeCloseTo(rand, 0);
    expect(m.innen, "Innenabstand").toBe(innen);
    // Die Karte wird nicht randlos: Linie und runde Ecken bleiben
    expect(m.linie).toBe("1px");
    expect(m.ecken).toBe("12px");
    expect(m.titel, "Titel bündig mit der Karte").toBeCloseTo(m.links, 0);
    expect(
      await page
        .locator(".main > .action-bar .btn")
        .first()
        .evaluate((el) => el.getBoundingClientRect().left),
      "erster Knopf der Aktionsleiste an der Kante der Karte",
    ).toBeCloseTo(m.links, 0);
  });
}

test("Am Handy rücken Umsätze, Verbindungen und Accordion des Editors um den Innenabstand der Karte ein", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await oeffnen(page, "/bank");
  const bank = await page.evaluate(() => {
    // Innenkante: linker Rand plus Innenabstand; die Karte hat 1 px Linie und 16 px Innenabstand
    const innenkante = (el: Element) => el.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(el).paddingLeft);
    const stand = document.querySelector(".tx-stand");
    const filter = document.querySelector(".tx-filter-zeile");
    const karte = stand?.closest(".card");
    if (!stand || !filter || !karte) return null;
    const kante = karte.getBoundingClientRect().left + 1 + 16;
    return { stand: Math.round(innenkante(stand) - kante), filter: Math.round(innenkante(filter) - kante) };
  });
  expect(bank, "Stand und Filter der Umsätze bündig mit der Innenkante der Karte").toEqual({ stand: 0, filter: 0 });

  // Unter Einstellungen › Bank stehen nur eingerichtete Gruppen; ihr Inhalt fluchtet mit dem Gruppentitel (#2910)
  await oeffnen(page, "/einstellungen?bereich=bank");
  const gruppen = page.locator(".verbindungen-gruppe");
  await expect(gruppen.first()).toBeVisible();
  const versatz = await gruppen.evaluateAll((karten) =>
    karten.map((karte) => {
      const titel = karte.querySelector(".verbindungen-kopf h2")!;
      const inhalt = karte.querySelector(".verbindungen-kopf + p, .verbindungen-tabelle tbody tr .spalte-konto")!;
      return Math.round(inhalt.getBoundingClientRect().left - titel.getBoundingClientRect().left);
    }),
  );
  expect(versatz, "Verbindungsgruppe: Inhalt bündig mit dem Titel").toEqual(versatz.map(() => 0));

  await oeffnen(page, "/rechnungen/neu");
  const zeile = page.locator(".card.accordion > .form-section-zu > details > summary").first();
  await expect(zeile).toBeVisible();
  // Der Pfeil steht an der Innenkante der Karte, Titel und Auskunft 24 px weiter (Pfeil 12 + Abstand 12)
  const pfeil = await zeile.evaluate((el) => {
    const karte = el.closest(".card")!.getBoundingClientRect().left + 1 + 16;
    const stil = getComputedStyle(el);
    return el.getBoundingClientRect().left + Number.parseFloat(stil.paddingLeft) - 24 - karte;
  });
  expect(pfeil, "Pfeil an der Innenkante der Karte").toBeCloseTo(0, 0);
});

test("Bei 320 px rollt keine Seite mit Karten seitlich", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const pfad of ["/", "/rechnungen/neu", "/belege", "/bank", "/einstellungen", "/kontakte"]) {
    await oeffnen(page, pfad);
    const breite = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(breite, `${pfad} rollt seitlich`).toBeLessThanOrEqual(0);
  }
});
