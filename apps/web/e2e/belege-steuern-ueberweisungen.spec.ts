import { waehleKategorie } from "./kategorie.ts";
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { day, YEAR } from "./daten.ts";
import { direktBuchen, erwarteErklaerung, umsatzWaehlen, wegWaehlen } from "./bank-panel.ts";
import type { Durchlauf } from "./durchlaeufe.ts";
import { bestaetigen, dkb, durchlaufSeite, lieferantWaehlen, neuenLieferantenOeffnen, ohneAxeVerstoesse, zahlungsdienstleisterKonto } from "./einrichtung.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { pickTaxRate } from "./pick-tax-rate.ts";
import { nettoEintragen } from "./beleg-positionen.ts";
import { gehe, mitServerAufrufen, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank: Aufteilung mit zu viel verteilt,
 * IBAN aus der E-Rechnung bis zur Überweisung, Sammelrechnung eines Zahlungsdienstleisters und Direktbuchung als
 * sonstiger Ertrag. Getrennt von belege-steuern-bank, damit beide unter 240 s bleiben (e2e/dauern.ts). Der erste Test
 * legt mit seinem Kontoauszug das Girokonto an, von dem unter „Überweisungen“ überwiesen wird. Beginnt mit dem Abzug
 * nach Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-ueberweisungen" satisfies Durchlauf;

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

test("Aufteilen mit zu viel verteilt: der Fehler am Betrag sagt, wie viel zu viel ist (Review #970)", async () => {
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      dkb(day(0)),
      dkb(day(0)),
      "Gebucht",
      "Max Mustermann",
      "Kasse Überschuss",
      "Zahlung Ueberschuss",
      "Ausgang",
      "DE91750500000000123456",
      "-43,00",
      "",
      "",
      "",
    ]
      .map((v) => `"${v}"`)
      .join(";") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "ueberschuss.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("link", { name: /Kasse Überschuss/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  // Aufgeteilt wird in mindestens zwei Teile: „Entfernen“ fehlt an beiden und erscheint mit dem dritten (#2199)
  const teilEntfernen = form.getByRole("button", { name: /^Teil \d+ entfernen$/ });
  await expect(rows).toHaveCount(2);
  await expect(teilEntfernen).toHaveCount(0);
  await form.getByRole("button", { name: "Teil hinzufügen" }).click();
  await expect(teilEntfernen).toHaveCount(3);
  await form.getByRole("button", { name: "Teil 3 entfernen" }).click();
  await expect(rows).toHaveCount(2);
  await expect(teilEntfernen).toHaveCount(0);
  // Bei 20 Teilen fehlt „Teil hinzufügen“, an seiner Stelle steht die Grenze; nach dem Entfernen eines Teils ist er wieder da (#2233)
  const teil = form.getByRole("button", { name: "Teil hinzufügen" });
  const grund = form.getByText("Höchstens 20 Teile.");
  await expect(grund).toHaveCount(0);
  for (let n = 2; n < 20; n++) await teil.click();
  await expect(rows).toHaveCount(20);
  await expect(teil).toHaveCount(0);
  await expect(grund).toBeVisible();
  await form.getByRole("button", { name: "Teil 20 entfernen" }).click();
  await expect(teil).toBeVisible();
  await expect(grund).toHaveCount(0);
  for (let n = 19; n > 2; n--) await form.getByRole("button", { name: `Teil ${n} entfernen` }).click();
  await expect(rows).toHaveCount(2);
  await rows.nth(0).locator("select").first().selectOption("privat");
  await rows.nth(0).getByLabel("Betrag").fill("-40,00");
  await rows.nth(1).locator("select").first().selectOption("privat");
  // Zusammen -46,00 € bei einem Umsatz von -43,00 €: 3,00 € zu viel verteilt
  await rows.nth(1).getByLabel("Betrag").fill("-6,00");
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  await expect(rows.nth(1).getByLabel("Betrag")).toBeFocused();
  await expect(rows.nth(1).getByLabel("Betrag")).toHaveAccessibleDescription("Zusammen sind 3,00 € zu viel verteilt.");
  // Richtig verteilt und gebucht, damit kein offener Umsatz für die folgenden Tests stehen bleibt
  await rows.nth(1).getByLabel("Betrag").fill("-3,00");
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  await expect(panel.getByText("Zugeordnet")).toBeVisible();
});

/** Beleg mit abweichender IBAN aus dem Test unten, für die Prüfung mit axe */
let ibanBeleg = "";

test("Abweichende IBAN der E-Rechnung: Warnung am Beleg, gesperrt unter Überweisungen bis zur Entscheidung (#410)", async () => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Netzwerk Hosting GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByLabel("IBAN").fill("DE75 5121 0800 1245 1261 99");
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();
  // Auftraggeberkonto für Überweisungen: das Girokonto aus dem Bankabgleich weiter oben

  // E-Rechnung mit IBAN DE02 1203 … (BT-84), anders als im Kontakt
  await go("/belege");
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url));
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0815.xml", mimeType: "application/xml", buffer: xml }]);
  await expect(page.getByText("RE-2026-0815.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /Netzwerk Hosting GmbH RE-2026\/0815/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  // Der Abgleich läuft, sobald der Kontakt am Beleg hängt
  await expect(page.getByRole("region", { name: "Bankverbindung prüfen" })).toHaveCount(0);
  await lieferantWaehlen(page, "Netzwerk Hosting GmbH");
  // Die E-Rechnung bringt zwei Zeilen mit, also je Zeile eine Kategorie (#1975); eine Kategorie am ganzen Beleg
  // gibt es dann nicht mehr
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1", exact: true }), "software");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2", exact: true }), "software");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  ibanBeleg = new URL(page.url()).pathname;
  const pruefen = page.getByRole("region", { name: "Bankverbindung prüfen" });
  await expect(pruefen).toContainText("DE75 5121 0800 1245 1261 99");
  await expect(pruefen).toContainText("DE02 1203 0000 0000 2020 51");
  // Zum Überweisen: ohne Entscheidung kein GiroCode, sondern der Grund (#1967)
  const ueberweisen = page.getByRole("region", { name: "Zum Überweisen" });
  await ueberweisen.locator("summary").click();
  await expect(ueberweisen).toContainText("Die E-Rechnung nennt eine andere IBAN als der Kontakt: am Beleg entscheiden, welche gilt.");
  await expect(ueberweisen.getByRole("img")).toHaveCount(0);
  // Entschieden wird am Beleg, nicht im Kontakt
  await expect(ueberweisen.getByRole("link", { name: "Zum Kontakt" })).toHaveCount(0);

  // Ohne Entscheidung nicht auswählbar, auch nicht über „Alle auswählen“
  await go("/ueberweisungen");
  const zeile = page.locator(".table-row").filter({ hasText: "Netzwerk Hosting GmbH" });
  await expect(zeile.getByRole("checkbox")).toBeDisabled();
  await expect(zeile).toContainText("am Beleg entscheiden");
  // „Alle auswählen“ nimmt nur wählbare Zeilen; ist keine andere offen, ist der Knopf selbst gesperrt
  const alle = page.getByRole("button", { name: "Alle auswählen" });
  if (await alle.isEnabled()) await alle.click();
  await expect(zeile.getByRole("checkbox")).not.toBeChecked();
  await zeile.getByRole("link", { name: /am Beleg entscheiden/ }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);

  // Am gebuchten Beleg entscheiden: die IBAN der E-Rechnung nur für diesen Beleg
  await pruefen.getByRole("button", { name: "IBAN der E-Rechnung nur für diesen Beleg" }).click();
  await expect(pruefen).toContainText("Es gilt die IBAN der E-Rechnung, nur für diesen Beleg. Entschieden von");
  // Danach der GiroCode an die entschiedene IBAN, mit den Angaben zum Gegenlesen (#1967). Offen sind 215,63 €; die
  // E-Rechnung nennt 15,63 € als gezahlt (BT-113) und fordert noch 200,00 € (BT-115)
  await page.reload();
  // Erst nach dem Laden klicken: Ein Klick vor der Hydrierung klappt den Bereich nicht auf
  await warteAufHydrierung(page);
  await ueberweisen.locator("summary").click();
  await expect(ueberweisen.getByRole("img", { name: /^GiroCode: 200,00\s€ an Netzwerk Hosting GmbH$/ })).toBeVisible();
  const betraege = ueberweisen.getByRole("group", { name: "Beträge der Rechnung" });
  await expect(betraege).toHaveText(/Gesamtbetrag215,63\s€Bereits gezahlt15,63\s€Restbetrag200,00\s€/);
  await expect(ueberweisen).toContainText("DE02 1203 0000 0000 2020 51");
  await expect(ueberweisen).toContainText("RE-2026/0815");
  await go("/ueberweisungen");
  await expect(zeile.getByRole("checkbox")).toBeEnabled();
  await expect(zeile).toContainText("DE02 1203 0000 0000 2020 51");
  await expect(zeile).toContainText("Am Beleg entschieden: IBAN der E-Rechnung nur für diesen Beleg");
  // 12px zum nächsten Hinweis (DESIGN.md, Karten), auch mit der leeren Ansage zur gelesenen IBAN (#487) auf der Seite
  await go(`${ibanBeleg}?geprueft=true`);
  const oben = (await pruefen.boundingBox())!;
  const unten = (await page.locator(".banner-ok").filter({ hasText: "Alle Belege geprüft" }).boundingBox())!;
  expect(Math.round(unten.y - oben.y - oben.height)).toBe(12);
  // Der Kontakt bleibt, wie er war
  await go("/kontakte");
  await page
    .getByRole("link", { name: /Netzwerk Hosting GmbH/ })
    .first()
    .click();
  const bankverbindungen = page.getByRole("region", { name: "Bankverbindungen" });
  await expect(bankverbindungen).toContainText("DE75 5121 0800 1245 1261 99");
  await expect(bankverbindungen).not.toContainText("DE02 1203");
});

test("Neuer Lieferant aus der E-Rechnung: Anschrift vorbelegt, IBAN nur als Vorschlag zum Übernehmen (#329)", async () => {
  await go("/belege");
  // Eigene Rechnungsnummer, damit die Datei keine Dublette eines anderen Tests ist
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8").replaceAll("RE-2026/0815", "RE-2026/0816");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0816.xml", mimeType: "application/xml", buffer: Buffer.from(xml) }]);
  await expect(page.getByText("RE-2026-0816.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /Netzwerk Hosting GmbH RE-2026\/0816/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await neuenLieferantenOeffnen(page);
  const dialog = page.getByRole("dialog", { name: "Neuen Lieferanten anlegen" });
  await expect(dialog.getByLabel("Name oder Firma")).toHaveValue("Netzwerk Hosting GmbH");
  await expect(dialog.getByLabel("Straße und Hausnummer")).not.toHaveValue("");
  await expect(dialog.getByLabel("PLZ")).not.toHaveValue("");
  await expect(dialog.getByLabel("Ort")).not.toHaveValue("");
  // Die IBAN steht nicht von selbst im Feld, nur als Vorschlag mit Herkunft und Prüfziffer
  const iban = dialog.getByLabel("IBAN");
  await expect(iban).toHaveValue("");
  await expect(dialog.getByText(/Vorschlag vom Beleg: DE02 1203 0000 0000 2020 51, aus der E-Rechnung \(BT-84\)\. Prüfziffer stimmt\./)).toBeVisible();
  await dialog.getByRole("button", { name: "IBAN übernehmen" }).click();
  await expect(iban).toHaveValue("DE02 1203 0000 0000 2020 51");
  await expect(iban).toBeFocused();
  // Rücktaste und Entf auf dem Leerzeichen einer Gruppe nähmen nur es weg, und die Umformung stellte es sofort
  // wieder her: Stattdessen fällt die Ziffer davor (Rücktaste) beziehungsweise dahinter (Entf). Getippt bleibt
  // die Schreibmarke hinter der neuen Ziffer, obwohl ein Leerzeichen in die Gruppe rückt.
  await iban.evaluate((el: HTMLInputElement) => el.setSelectionRange(5, 5));
  await iban.press("Backspace");
  await expect(iban).toHaveValue("DE01 2030 0000 0002 0205 1");
  await expect(iban).toHaveJSProperty("selectionStart", 3);
  await iban.evaluate((el: HTMLInputElement) => el.setSelectionRange(4, 4));
  await iban.press("Delete");
  await expect(iban).toHaveValue("DE01 0300 0000 0020 2051");
  await expect(iban).toHaveJSProperty("selectionStart", 5);
  await iban.evaluate((el: HTMLInputElement) => el.setSelectionRange(5, 5));
  await iban.press("5");
  await expect(iban).toHaveValue("DE01 5030 0000 0002 0205 1");
  await expect(iban).toHaveJSProperty("selectionStart", 6);
  // Wieder die vollständige IBAN, damit der Lieferant darunter wie geplant angelegt wird
  await iban.fill("DE02120300000000202051");
  await expect(iban).toHaveValue("DE02 1203 0000 0000 2020 51");
  await dialog.getByRole("button", { name: "Lieferanten anlegen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Netzwerk Hosting GmbH");
});

test("IBAN aus der E-Rechnung ohne Kontakt-IBAN: gesperrt, bis sie im Kontakt steht (#410, #915)", async () => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Hosting Süd GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();
  const kontaktUrl = page.url();

  await go("/belege");
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8").replaceAll("RE-2026/0815", "RE-2026/0817");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0817.xml", mimeType: "application/xml", buffer: Buffer.from(xml) }]);
  await expect(page.getByText("RE-2026-0817.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /RE-2026\/0817/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await lieferantWaehlen(page, "Hosting Süd GmbH");
  // Die E-Rechnung bringt zwei Zeilen mit, je Zeile eine Kategorie (#1975)
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1", exact: true }), "software");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2", exact: true }), "software");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  const belegUrl = page.url();
  const offen = page.getByRole("region", { name: "IBAN aus der E-Rechnung, noch nicht bestätigt" });
  await expect(offen).toContainText("DE02 1203 0000 0000 2020 51");

  // Bis zur Bestätigung gesperrt, auch für „Alle auswählen“
  await go("/ueberweisungen");
  const zeile = page.locator(".table-row").filter({ hasText: "RE-2026/0817" });
  await expect(zeile.getByRole("checkbox")).toBeDisabled();
  await expect(zeile).toContainText("noch nicht bestätigt");
  const alle = page.getByRole("button", { name: "Alle auswählen" });
  if (await alle.isEnabled()) await alle.click();
  await expect(zeile.getByRole("checkbox")).not.toBeChecked();

  // In den Kontakt: danach ist sie bekannt, der Hinweis entfällt und der Beleg ist frei
  await go(new URL(belegUrl).pathname);
  await offen.getByRole("button", { name: "Im Kontakt speichern" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Im Kontakt speichern" }).click();
  await expect(offen).toHaveCount(0);
  await expect(page.getByText("IBAN der E-Rechnung im Kontakt bekannt")).toBeVisible();
  await go("/ueberweisungen");
  await expect(zeile.getByRole("checkbox")).toBeEnabled();
  await expect(zeile).toContainText("DE02 1203 0000 0000 2020 51");
  await go(new URL(kontaktUrl).pathname);
  const karte = page.getByRole("region", { name: "Bankverbindungen" });
  await expect(karte).toContainText("DE02 1203 0000 0000 2020 51");
  await expect(karte.getByText("bevorzugt", { exact: true })).toBeVisible();
});

test("Abweichende IBAN im Kontakt speichern: danach bekannt und frei, am Beleg eine andere wählbar (#915)", async () => {
  await go("/belege");
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8")
    .replaceAll("RE-2026/0815", "RE-2026/0818")
    .replace(/DE02\s?1203\s?0000\s?0000\s?2020\s?51/, "DE02100100100006820101");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0818.xml", mimeType: "application/xml", buffer: Buffer.from(xml) }]);
  await expect(page.getByText("RE-2026-0818.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /RE-2026\/0818/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await lieferantWaehlen(page, "Hosting Süd GmbH");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1", exact: true }), "software");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2", exact: true }), "software");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  const beleg = new URL(page.url()).pathname;

  const pruefen = page.getByRole("region", { name: "Bankverbindung prüfen" });
  await expect(pruefen).toContainText("DE02 1001 0010 0006 8201 01");
  await expect(pruefen).toContainText("DE02 1203 0000 0000 2020 51");
  await pruefen.getByRole("button", { name: "Im Kontakt speichern" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Prüfe vorher über einen Weg, den du schon kennst");
  await expect(dialog.getByLabel("Weitere Bankverbindung")).toBeChecked();
  await dialog.getByLabel("Bezeichnung (optional)").fill("Factoring");
  await dialog.getByRole("button", { name: "Im Kontakt speichern" }).click();
  await expect(pruefen).toHaveCount(0);
  await expect(page.getByText("IBAN der E-Rechnung im Kontakt bekannt")).toBeVisible();
  await expect(page.getByText("Factoring · DE02 1001 0010 0006 8201 01").first()).toBeVisible();

  // Nicht mehr gesperrt, und die Überweisung geht an die IBAN der Rechnung
  const zeile = page.locator(".table-row").filter({ hasText: "RE-2026/0818" });
  await go("/ueberweisungen");
  await expect(zeile.getByRole("checkbox")).toBeEnabled();
  await expect(zeile).toContainText("DE02 1001 0010 0006 8201 01");

  // Am Beleg eine andere: gilt nur hier, der Kontakt bleibt
  await go(beleg);
  const ueberweisen = page.getByRole("region", { name: "Zum Überweisen" });
  await ueberweisen.locator("summary").click();
  await ueberweisen.getByRole("button", { name: "Andere Bankverbindung" }).click();
  await dialog.getByLabel("DE02 1203 0000 0000 2020 51").check();
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(ueberweisen).toContainText("DE02 1203 0000 0000 2020 51");
  await go("/ueberweisungen");
  await expect(zeile).toContainText("DE02 1203 0000 0000 2020 51");
});

test("Sammelrechnung des Dienstleisters: an der Gebührenzeile als bester Treffer, ein Klick ordnet alle Gebühren und Gutschriften des Monats zu (#680)", async ({
  browser,
}) => {
  // Oktober vor dem Vorjahr: ohne Buchungen, damit die übrigen Auswertungen dieses Durchlaufs unverändert bleiben
  const year = YEAR - 2;
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "etsy-gebuehren.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Etsy Ireland UC") }]);
  await expect(page.getByText("etsy-gebuehren.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /etsy-gebuehren\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const beleg = new URL(page.url()).pathname;
  await warteAufSeite(page);
  await page.getByLabel("Lieferant", { exact: true }).fill("Etsy Ireland UC");
  await page.getByLabel("Rechnungsnummer").fill(`ETSY-${year}-10`);
  await page.getByLabel("Belegdatum").fill(`${year}-10-31`);
  await waehleKategorie(page.getByLabel("Kategorie"), "geldverkehr");
  await pickTaxRate(page.getByRole("combobox", { name: /^Satz/ }), "0");
  // Gebühren minus Gutschriften unten: 7,44 + 9,89 + 8,19 + 93,77 − 1,50 − 1,22
  await nettoEintragen(page, "116,57");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.locator(".page-head").getByText("Gebucht", { exact: true })).toBeVisible();

  await go("/bank");
  await zahlungsdienstleisterKonto(page, { anbieter: "Etsy Payments", name: "Etsy Shop" });
  const csv = [
    `Date,Type,Title,Info,Currency,Amount,"Fees & Taxes",Net,"Tax Details"`,
    `"October 1, ${year}",Fee,"Einstellgebühr","",EUR,--,-€7.44,-€7.44,--`,
    `"October 2, ${year}",Fee,"Transaktionsgebühr","",EUR,--,-€9.89,-€9.89,--`,
    `"October 3, ${year}",Fee,"Zahlungsabwicklung","",EUR,--,-€8.19,-€8.19,--`,
    `"October 4, ${year}",Fee,"Werbung","",EUR,--,-€93.77,-€93.77,--`,
    `"October 5, ${year}",Fee,"Credit for transaction fee","",EUR,--,€1.50,€1.50,--`,
    `"October 6, ${year}",Fee,"Gutschrift für Einstellgebühr","",EUR,--,€1.22,€1.22,--`,
  ].join("\n");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "etsy.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  // Der Export nennt kein Konto: die Meldung fragt danach, vorgewählt ist das eben angelegte (#1951)
  const nachfrage = page.getByRole("form", { name: "Konto für etsy.csv" });
  await expect(nachfrage.getByLabel("Konto").locator("option:checked")).toHaveText("Etsy Shop", { timeout: 30_000 });
  await nachfrage.getByRole("button", { name: "Importieren" }).click();
  await expect(page.getByText(/6 neue Umsätze für Etsy Shop/)).toBeVisible({ timeout: 30_000 });

  await go("/bank?filter=alle&suche=Etsy");
  const gebuehren = page.locator(".tx-row", { hasText: "Etsy" });
  await expect(gebuehren).toHaveCount(6);
  await umsatzWaehlen(gebuehren.filter({ hasText: "7,44" }));
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  // Die einzelne Gebühr passt nie auf die Rechnung; Gebühren und Gutschriften des Monats zusammen schon
  await expect(panel.getByText(`Beleg ETSY-${year}-10`, { exact: true })).toBeVisible();
  await erwarteErklaerung(panel, "Betrag stimmt exakt");
  await wegWaehlen(panel, "Rest oder Gebühren buchen");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: `Alle offenen Gebühren aus 10.${year} diesem Beleg zuordnen` }).click());
  for (const zeile of await gebuehren.all()) await expect(zeile).toContainText("Zugeordnet");

  // Am Beleg steht jede der sechs Zahlungen einzeln, Gutschriften mit Minus; „Bank“ öffnet ihren Umsatz (#2187)
  await go(beleg);
  const zahlungen = page.getByRole("region", { name: "Zahlungen" });
  await expect(zahlungen.locator(".history-row")).toHaveCount(6);
  const werbung = zahlungen.locator(".history-row").filter({ hasText: "93,77" });
  await expect(werbung).toContainText(`Bank am 04.10.${year}`);
  await expect(zahlungen.locator(".history-row").filter({ hasText: "1,50" })).toContainText("-1,50 €");
  await werbung.getByRole("link", { name: "Bank", exact: true }).click();
  await page.waitForURL(/\/bank\?.*umsatz=/);
  await warteAufSeite(page);
  await expect(panel.getByText(/93,77/).first()).toBeVisible();
  await expect(panel.getByText("Beleg Etsy Ireland UC").first()).toBeVisible();
  // Vorschau des Belegs auf der Bankseite: Escape schließt sie, der Umsatz bleibt gewählt (#2187, Schritt 3)
  const vorschauKnopf = panel.getByRole("button", { name: `Vorschau: Beleg Etsy Ireland UC (ETSY-${year}-10)` });
  await vorschauKnopf.click();
  const vorschau = page.getByRole("dialog", { name: `Beleg Etsy Ireland UC (ETSY-${year}-10)` });
  await expect(vorschau.getByRole("img", { name: "Beleg etsy-gebuehren.jpg" })).toBeVisible();
  // Gleich wieder geöffnet, während sie noch hinausfährt: Enter direkt nach Escape öffnet sie wieder (Befund der Selbstprüfung)
  await page.keyboard.press("Escape");
  await expect(vorschauKnopf).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(vorschau).toHaveJSProperty("open", true);
  await expect(vorschau.getByRole("img", { name: "Beleg etsy-gebuehren.jpg" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(vorschau).toBeHidden();
  await expect(page).toHaveURL(/umsatz=/);
  await expect(panel.getByText(/93,77/).first()).toBeVisible();
  await expect(vorschauKnopf).toBeFocused();
  // Unter „Zugeordnet“ führt die Zuordnung zurück zum Beleg (#2187, Schritt 2)
  await panel.getByRole("link", { name: `Beleg Etsy Ireland UC (ETSY-${year}-10)` }).click();
  await page.waitForURL((url) => url.pathname === beleg);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Etsy Ireland UC");
  // In der Belegliste zeigt die Zeile den Zahlungsstand wie die Rechnungsliste (#2187)
  await go("/belege?status=alle");
  const zeile = page.locator("a.table-row.document-cols", { hasText: `ETSY-${year}-10` });
  await expect(zeile.locator(".status-label")).toHaveText("Bezahlt");
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/bank", "/ueberweisungen", ibanBeleg]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});

test("Direkt buchen als sonstiger betrieblicher Ertrag mit 7 % (#2347)", async () => {
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${dkb(day(0))}";"${dkb(day(0))}";"Gebucht";"Erika Beispiel";"Max Mustermann";"Schulung nebenbei 2347";"Eingang";"";"107,00";"";"";""\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "schulung.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/schulung\.csv: 1 neue Ums/)).toBeVisible({ timeout: 30_000 });
  // Die Seite öffnet unter „Alle Konten“
  await page
    .getByRole("navigation", { name: "Konten" })
    .getByRole("link", { name: /^Girokonto/ })
    .click();
  // Erst nach dem Wechsel: Sonst trifft der Klick den Umsatz noch unter „Alle Konten“, und nach dem Buchen zeigt das Panel einen anderen
  await expect(page.getByRole("navigation", { name: "Konten" }).locator('[aria-current="page"]')).toContainText("Girokonto");
  await warteAufSeite(page);
  const umsatz = page.getByRole("region", { name: "Umsätze", exact: true }).getByRole("link", { name: /Schulung nebenbei 2347/ });
  await umsatz.click();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  await gehe(page, page.url());

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "sonstigeErtraege");
  await panel.getByRole("combobox", { name: "Steuersatz", exact: true }).selectOption("700");
  await expect(panel.getByText("Bank an Sonstige betriebliche Erträge und Umsatzsteuer", { exact: false })).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText("Direkt: Sonstige betriebliche Erträge 7 %")).toBeVisible();
});

test("Übersicht erinnert an überfällige Eingangsbelege und führt dorthin (#4377)", async () => {
  // Die gebuchten E-Rechnungen von oben waren am 29.09.2026 fällig und sind nicht angewiesen
  await go("/");
  const aufgabe = page.getByRole("region", { name: "Zu erledigen" }).getByRole("link", { name: /\d+ Belege zu überweisen/ });
  await expect(aufgabe).toBeVisible();
  await aufgabe.click();
  await expect(page).toHaveURL(/\/ueberweisungen$/);
});
