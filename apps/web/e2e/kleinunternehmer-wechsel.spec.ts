import { TAX_TREATMENTS } from "@haben/core";
import { expect, type Page, test } from "@playwright/test";
import { YEAR } from "./daten.ts";
import { bestaetigen, CUSTOMERS, durchlaufSeite, einrichten, enterFreeText, kontaktAnlegen, kundeWaehlen } from "./einrichtung.ts";
import { editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { datei, formularOeffnen, fremdesPdf } from "./fremdrechnung-formular.ts";
import { pickOption } from "./pick-option.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, warteAufSeite } from "./warten.ts";

/**
 * Eigener Durchlauf zu #2014: Die Firma war Kleinunternehmer und ist seit dem 1. Januar regelbesteuert („Regelbesteuerung
 * ab“, #2772). Eine Rechnung über eine Leistung im Dezember des Vorjahres geht noch nach § 19 UStG (Abschn. 19.7 Abs. 1
 * UStAE), eine über eine Leistung im neuen Jahr nicht. Ausschalten geht nur in einer eigenen Firma ohne Buchungen.
 */
test.describe.configure({ mode: "serial" });

/** Seite des Durchlaufs, für alle Tests gemeinsam (serial); gesetzt in beforeAll */
const durchlauf = {} as { page: Page; pageErrors: string[] };

test.beforeAll(async ({ browser }) => {
  Object.assign(durchlauf, await durchlaufSeite(browser));
  await durchlauf.page.setViewportSize({ width: 1440, height: 1000 });
});

test.afterAll(async () => {
  try {
    expect(durchlauf.pageErrors ?? []).toEqual([]);
  } finally {
    await durchlauf.page?.context().close();
  }
});

const KUNDE = `${CUSTOMERS[0]!.name} · ${CUSTOMERS[0]!.city}`;
const WECHSEL = `${YEAR}-01-01`;

test("Einrichtung als Kleinunternehmer, Regelbesteuerung ab 1. Januar", async () => {
  await einrichten(durchlauf.page, true);
  await kontaktAnlegen(durchlauf.page, CUSTOMERS[0]!);
  await gehe(durchlauf.page, "/einstellungen?bereich=firma");
  const firma = durchlauf.page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Kleinunternehmer nach § 19 UStG").uncheck();
  await firma.getByLabel("Regelbesteuerung ab").fill(WECHSEL);
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(durchlauf.page.getByText("Firmendaten gespeichert.")).toBeVisible();
});

/** Rechnungseditor mit Kunde und Leistungszeitraum */
async function editorMitLeistung(von: string, bis: string): Promise<void> {
  await gehe(durchlauf.page, "/rechnungen/neu");
  await kundeWaehlen(durchlauf.page, KUNDE);
  await editorAbschnittOeffnen(durchlauf.page, "Weitere Angaben");
  await durchlauf.page.getByLabel("Leistung von").fill(von);
  await durchlauf.page.getByLabel("Leistung bis").fill(bis);
}

const KU = TAX_TREATMENTS.kleinunternehmer.label;

test("Rechnung über eine Leistung vor dem Wechsel: § 19 wählbar, mit Hinweis, und festschreibbar", async () => {
  await editorMitLeistung(`${YEAR - 1}-12-01`, `${YEAR - 1}-12-15`);
  await enterFreeText(bezeichnungFeld(durchlauf.page, 1), "Beratung Dezember");
  await durchlauf.page.getByLabel("Menge Position 1").fill("1");
  await durchlauf.page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("1.500,00");
  const feld = durchlauf.page.getByLabel("Umsatzsteuer", { exact: true });
  await feld.click();
  await expect(durchlauf.page.getByRole("option", { name: KU })).not.toHaveAttribute("aria-disabled", "true");
  await durchlauf.page.keyboard.press("Escape");
  await pickOption(feld, KU);
  await expect(feld).toHaveAccessibleDescription(/Abschn\. 19\.7 Abs\. 1 UStAE/);
  await durchlauf.page.getByRole("button", { name: "Speichern", exact: true }).click();
  await durchlauf.page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await warteAufSeite(durchlauf.page);
  await durchlauf.page.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(durchlauf.page, "Festschreiben");
  await expect(durchlauf.page.getByText(/Festgeschrieben/).first()).toBeVisible({ timeout: 30_000 });
  await expect(durchlauf.page.getByText("1.500,00 €").first()).toBeVisible();
});

test("Rechnung über eine Leistung nach dem Wechsel: § 19 gesperrt, der Grund nennt das Jahr vor Beginn der Regelbesteuerung", async () => {
  await editorMitLeistung(`${YEAR}-01-01`, `${YEAR}-01-02`);
  await durchlauf.page.getByLabel("Umsatzsteuer", { exact: true }).click();
  const option = durchlauf.page.getByRole("option", { name: KU });
  await expect(option).toHaveAttribute("aria-disabled", "true");
  await expect(option).toHaveAccessibleDescription(/Jahr vor Beginn der Regelbesteuerung/);
  await durchlauf.page.keyboard.press("Escape");
});

test("Fremdrechnung: § 19 nur für eine Leistung vor dem Wechsel, dann übernommen", async () => {
  await formularOeffnen(durchlauf.page);
  await datei(durchlauf.page, "FS-3001.pdf", await fremdesPdf(durchlauf.page, "FS-3001"));
  const behandlung = durchlauf.page.getByLabel("Steuerbehandlung");
  await durchlauf.page.getByLabel("Rechnungsdatum").fill(`${YEAR}-01-08`);
  await durchlauf.page.getByLabel("Leistung von").fill(`${YEAR}-01-02`);
  await durchlauf.page.getByLabel("Leistung bis").fill(`${YEAR}-01-05`);
  await expect(behandlung.locator("option[value=kleinunternehmer]")).toHaveCount(0);
  await durchlauf.page.getByLabel("Leistung von").fill(`${YEAR - 1}-12-01`);
  await durchlauf.page.getByLabel("Leistung bis").fill(`${YEAR - 1}-12-15`);
  await behandlung.selectOption("kleinunternehmer");
  await expect(behandlung).toHaveAccessibleDescription(/Abschn\. 19\.7 Abs\. 1 UStAE/);
  await durchlauf.page.getByLabel("Rechnungsnummer").fill("FS-3001");
  await durchlauf.page.getByLabel("Fällig am").fill(`${YEAR}-01-22`);
  await durchlauf.page.getByLabel("Befreiungsvorschrift").fill(TAX_TREATMENTS.kleinunternehmer.note!);
  await durchlauf.page.getByLabel("Netto (€)").fill("800,00");
  await kundeWaehlen(durchlauf.page, KUNDE);
  await durchlauf.page.getByRole("button", { name: "Übernehmen" }).click();
  await durchlauf.page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(durchlauf.page.getByRole("heading", { name: "Rechnung FS-3001" })).toBeVisible();
});
