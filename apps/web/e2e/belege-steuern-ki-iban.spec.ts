import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { belegPdf } from "../src/server/testdaten/beleg-pdf.ts";
import { abzugEinspielen } from "./abzug.ts";
import { nettoEintragen } from "./beleg-positionen.ts";
import { day } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, kontoVerbinden, kontrasteInThemes, lieferantWaehlen, ohneAxeVerstoesse } from "./einrichtung.ts";
import { waehleKategorie } from "./kategorie.ts";
import { bilder, gehe, mitServerAufrufen, warteAufHydrierung } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Hinweis auf eine von der KI gelesene IBAN, die von der des Kontakts abweicht (#487). Den Abgleich der E-Rechnung prüft
 * belege-steuern-bank.spec.ts. Beginnt mit dem Abzug nach Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-ki-iban" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("belege-steuern", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

/** Beleg mit abweichender, von der KI gelesener IBAN aus dem Test unten, für die Prüfung mit axe */
let kiIbanBeleg = "";

test("Abweichende IBAN auf einem PDF: Hinweis mit Fundstelle vor und nach dem Buchen, Überweisung an den Kontakt (#487)", async () => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Elbdruck GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByLabel("IBAN").fill("DE75 5121 0800 1245 1261 99");
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();
  // Auftraggeberkonto für Überweisungen
  await go("/bank");
  await kontoVerbinden(page, "Konto ohne Abruf anlegen");
  const konto = page.locator("form", { has: page.getByRole("button", { name: "Konto anlegen" }) });
  await konto.getByLabel("Name", { exact: true }).fill("Geschäftskonto");
  await konto.getByLabel("IBAN", { exact: true }).fill("DE45 1203 0000 1234 5678 90");
  await konto.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" })).toContainText("Geschäftskonto");

  await go("/belege");
  const pdf = belegPdf(["Elbdruck GmbH", "Rechnung ED-118", "Gesamt 1.480,00 €", "Bankverbindung: IBAN DE02 1203 0000 0000 2020 51"]);
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "elbdruck-ed-118.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) }]);
  await expect(page.getByText("elbdruck-ed-118.pdf: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /elbdruck-ed-118\.pdf/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  kiIbanBeleg = new URL(page.url()).pathname;
  // Der Durchlauf hat keinen KI-Dienst: die Auslesung, wie sie documents.extraction speichert
  const auslesung = { lieferantIban: "DE02 1203 0000 0000 2020 51", lieferantIbanFundstelle: "Bankverbindung: IBAN DE02 1203 0000 0000 2020 51" };
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql`update documents set extracted_by = 'ki', extraction = ${sql.json(auslesung)} where id = ${kiIbanBeleg.split("/").at(-1)!}`;
  } finally {
    await sql.end();
  }
  await page.reload();
  await warteAufHydrierung(page);
  const pruefen = page.getByRole("region", { name: "Bankverbindung prüfen" });
  await expect(page.getByLabel("Rechnungsnummer")).toBeVisible();
  // Ohne Kontakt gibt es nichts zu vergleichen
  await expect(pruefen).toHaveCount(0);

  const hinweisSteht = async () => {
    await expect(pruefen).toContainText("DE75 5121 0800 1245 1261 99");
    await expect(pruefen).toContainText("„Bankverbindung: IBAN DE02 1203 0000 0000 2020 51“");
    await expect(pruefen).toContainText("Lesefehler");
    // Nur ein Hinweis: nichts zu entscheiden
    await expect(pruefen.getByRole("button")).toHaveCount(0);
  };
  await lieferantWaehlen(page, "Elbdruck GmbH");
  await page.getByLabel("Rechnungsnummer").fill("ED-118");
  await page.getByLabel("Belegdatum").fill(day(-3));
  await waehleKategorie(page.getByLabel("Kategorie Position 1"), "werbung");
  await nettoEintragen(page, "1.243,70");
  // Am Handy weit unten gespeichert: Der neue Hinweis holt sich ins Bild und wird kurz angesagt
  const desktop = page.viewportSize()!;
  const angesagt = page.getByRole("status").filter({ hasText: "andere IBAN auf dem Beleg" });
  await expect(angesagt).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await mitServerAufrufen(page, () => page.locator(".action-bar").getByRole("button", { name: "Speichern" }).click());
  await hinweisSteht();
  // Der Hinweis ist hier höher als der freie Platz: Der Titel steht unter dem stehenden Kopf, nicht dahinter
  const titelFrei = () =>
    pruefen.getByRole("heading").evaluate((h) => {
      const { left, top, height } = h.getBoundingClientRect();
      return h.contains(document.elementFromPoint(left + 40, top + height / 2));
    });
  await expect.poll(titelFrei).toBe(true);
  await expect(angesagt).toHaveCount(1);
  // Beim Laden bleibt die Seite oben, auch wenn der Hinweis nicht ganz ins Fenster passt
  await page.setViewportSize({ width: 320, height: 480 });
  // Über die Liste: Dieselbe Adresse noch einmal geladen behielte die gescrollte Stelle
  await go("/belege");
  await go(kiIbanBeleg);
  await hinweisSteht();
  await expect(pruefen).not.toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // Weit unten neu geladen bleibt die gescrollte Stelle: Ein Hinweis, der schon da war, holt sich nicht ins Bild
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await bilder(page);
  await page.reload();
  await warteAufHydrierung(page);
  await hinweisSteht();
  await bilder(page);
  expect(await titelFrei()).toBe(false);
  await page.setViewportSize(desktop);
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  await hinweisSteht();
  // 12px zum nächsten Hinweis (DESIGN.md, Karten)
  await go(`${kiIbanBeleg}?geprueft=true`);
  const oben = (await pruefen.boundingBox())!;
  const unten = (await page.locator(".banner-ok").filter({ hasText: "Alle Belege geprüft" }).boundingBox())!;
  expect(Math.round(unten.y - oben.y - oben.height)).toBe(12);

  // Unter Überweisungen auswählbar, an die IBAN des Kontakts
  await go("/ueberweisungen");
  const zeile = page.locator(".table-row").filter({ hasText: "Elbdruck GmbH" });
  await expect(zeile.getByRole("checkbox")).toBeEnabled();
  await expect(zeile).toContainText("DE75 5121 0800 1245 1261 99");
  await expect(zeile).not.toContainText("DE02 1203 0000 0000 2020 51");
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, [kiIbanBeleg]);
  await kontrasteInThemes(page, [kiIbanBeleg]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
