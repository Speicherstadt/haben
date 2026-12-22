import { buildEInvoice } from "@haben/dokumente";
import { expect, type Page, test } from "@playwright/test";
import { sampleDocument } from "../../../packages/dokumente/src/samples.ts";
import { day } from "./daten.ts";
import { CUSTOMERS, durchlaufSeite, einrichten, kontaktAnlegen, kundeWaehlen } from "./einrichtung.ts";
import { axeInAllenAnsichten, datei, formularOeffnen, fremdesPdf, rueckfrage, uebernehmen } from "./fremdrechnung-formular.ts";

/**
 * Eigener Durchlauf zu fremdrechnung: Storno oder Korrektur aus dem Fremdsystem zu einer Rechnung vor dem Start (#2911),
 * axe in jedem Zustand des Formulars (#3293); getrennt, damit keiner über der Grenze der Dauer liegt (e2e/dauern.ts).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  await page.context().close();
});

const KUNDE = `${CUSTOMERS[0]!.name} · ${CUSTOMERS[0]!.city}`;

test("Einrichtung mit einem Kunden und einer übernommenen Rechnung: Damit hat Haben begonnen", async () => {
  await einrichten(page);
  await kontaktAnlegen(page, CUSTOMERS[0]!);
  await formularOeffnen(page);
  await datei(page, "FS-1001.pdf", await fremdesPdf(page, "FS-1001"));
  await page.getByLabel("Rechnungsnummer").fill("FS-1001");
  await page.getByLabel("Rechnungsdatum").fill(day(-20));
  await page.getByLabel("Fällig am").fill(day(-6));
  await page.getByLabel("Netto 1 (€)").fill("4.000,00");
  await page.getByLabel("Steuer 1 (€)").fill("760,00");
  await kundeWaehlen(page, KUNDE);
  await uebernehmen(page);
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
});

test("Storno oder Korrektur zu einer Rechnung vor dem Start: unbezahlt ins Archiv, bezahlt gebucht (#2911)", async () => {
  // Die Rechnung steht in den alten Büchern, lange vor der ersten Buchung in Haben; die Korrektur kommt danach
  const alt = `${Number(day(0).slice(0, 4)) - 2}-12-15`;
  const korrektur = (nummer: string, rechnung: string) => ({
    ...sampleDocument({
      kind: "storno",
      number: nummer,
      lines: [{ description: "Widerruf Bestellung", quantity: 1000, unit: "Stk.", unitPrice: 25_13, taxRate: 1900 }],
    }),
    issueDate: day(-1),
    dueDate: day(-1),
    serviceFrom: alt,
    serviceTo: alt,
    corrects: { number: rechnung, issueDate: alt },
  });
  const hochladen = async (nummer: string, rechnung: string, { problem = false } = {}) => {
    await formularOeffnen(page);
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: `${nummer}.pdf`, mimeType: "application/pdf", buffer: Buffer.from((await buildEInvoice(korrektur(nummer, rechnung))).pdf) });
    const form = page.getByRole("form", { name: "Storno oder Korrektur vor dem Start" });
    if (!problem) await expect(form.getByText(`Die Datei mindert die Rechnung ${rechnung}`)).toBeVisible();
    else await expect(form).toBeVisible();
    await expect(page.getByRole("form", { name: "Angaben zur Rechnung" })).toHaveCount(0);
    return form;
  };

  const offen = await hochladen("SHOP-K1", "SHOP-ALT-1");
  // Angaben aus der Datei als Liste, eine Überschrift weniger: Die Frage ist die legend (#3293)
  await expect(offen.locator("dl.facts")).toContainText("Nummer der Korrektur");
  await expect(offen.locator("dl.facts dd.amount")).toContainText("29,90");
  await expect(offen.getByRole("heading")).toHaveCount(0);
  await axeInAllenAnsichten(page, "vor dem Start: eingelesen");
  // Ohne Antwort auf die Frage nach der Zahlung geht nichts: Der Fehler steht an der Frage, der Fokus springt hin
  await offen.getByRole("button", { name: "Weiter" }).click();
  const frage = offen.getByRole("group", { name: "War die Rechnung SHOP-ALT-1 im alten Programm bezahlt?" });
  await expect(frage).toHaveAttribute("aria-invalid", "true");
  await expect(frage).toContainText("Bitte angeben, ob die Rechnung SHOP-ALT-1 im alten Programm bezahlt war.");
  await expect(offen.getByRole("radio", { name: "Ja, bezahlt" })).toBeFocused();
  await axeInAllenAnsichten(page, "vor dem Start: Fehler");
  await offen.getByRole("radio", { name: "Nein, noch offen" }).check();
  await expect(frage).not.toHaveAttribute("aria-invalid", "true");
  // Ist-Versteuerung: nichts von Hand in die Voranmeldung
  await expect(offen.getByText("Werte von Hand ändern")).toHaveCount(0);
  await axeInAllenAnsichten(page, "vor dem Start: Nein");
  const jahr = day(-1).slice(0, 4);
  const archivFrage = await rueckfrage(page, "Im Archiv ablegen");
  for (const text of ["SHOP-K1", jahr]) await expect(archivFrage.locator("dl")).toContainText(text);
  await expect(archivFrage).toContainText("lässt sich nicht mehr löschen");
  await archivFrage.getByRole("button", { name: "Abbrechen" }).click();
  await expect(page.getByText("Das Original liegt im Archiv")).toHaveCount(0);
  await uebernehmen(page, "Im Archiv ablegen");
  const abgelegt = page.getByRole("status").filter({ hasText: "Das Original liegt im Archiv" });
  await expect(abgelegt).toContainText("Gebucht ist nichts.");
  await expect(abgelegt).toBeFocused();
  await expect(abgelegt.getByRole("link", { name: "Im Archiv öffnen" })).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  await axeInAllenAnsichten(page, "vor dem Start: abgelegt");

  const bezahlt = await hochladen("SHOP-K2", "SHOP-ALT-2");
  await bezahlt.getByRole("radio", { name: "Ja, bezahlt" }).check();
  await kundeWaehlen(page, KUNDE);
  await axeInAllenAnsichten(page, "vor dem Start: Ja");

  // Fehlt der Kunde erst dem Server, steht die Meldung auch hier am Feld. Als Bytes ersetzt: Das PDF muss heil ankommen
  await page.route("**/_serverFn/**", async (route) => {
    const body = route.request().postDataBuffer()?.toString("latin1");
    if (!body?.includes('"contactId"')) return route.fallback();
    const geaendert = body.replace(/"contactId":"[0-9a-f-]{36}"/, '"contactId":"00000000-0000-4000-8000-000000000000"');
    await route.continue({ postData: Buffer.from(geaendert, "latin1") });
  });
  const kundenfeld = page.getByRole("combobox", { name: "Kunde", exact: true });
  try {
    await uebernehmen(page, "Storno oder Korrektur übernehmen");
    await expect(kundenfeld).toHaveAccessibleDescription(/Der Kunde fehlt\./);
    await expect(kundenfeld).toBeFocused();
    await expect(bezahlt.getByRole("alert")).toHaveCount(0);
  } finally {
    await page.unroute("**/_serverFn/**");
  }
  // Ein im Dialog neu angelegter Kunde ist gewählt: Die Meldung des Servers gilt ihm nicht mehr
  await page.getByRole("button", { name: "Neuen Kunden anlegen" }).click();
  const neu = page.getByRole("dialog", { name: "Neuen Kunden anlegen" });
  await neu.getByLabel("Name oder Firma").fill("Tischlerei Nachgereicht");
  await neu.getByLabel("Ort").fill("Kiel");
  await neu.getByRole("button", { name: "Kunden anlegen" }).click();
  await expect(neu).toBeHidden();
  await expect(kundenfeld).toHaveValue(/Tischlerei Nachgereicht/);
  await expect(kundenfeld).not.toHaveAccessibleDescription(/Der Kunde fehlt\./);
  await kundeWaehlen(page, KUNDE);
  const bezahltFrage = await rueckfrage(page, "Storno oder Korrektur übernehmen");
  for (const text of ["SHOP-K2", "SHOP-ALT-2", CUSTOMERS[0]!.name, "-29,90"]) await expect(bezahltFrage.locator("dl")).toContainText(text);
  await bezahltFrage.getByRole("button", { name: "Storno oder Korrektur übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Rechnungskorrektur\s+SHOP-K2/);

  // Dieselbe Datei noch einmal: Haben nennt den Grund als Fehler und bietet nichts zum Übernehmen an
  const doppelt = await hochladen("SHOP-K2", "SHOP-ALT-2", { problem: true });
  await expect(doppelt.getByRole("alert")).toContainText("Die Nummer SHOP-K2 gibt es in Haben schon.");
  await expect(doppelt.getByRole("radio")).toHaveCount(0);
  await expect(doppelt.getByRole("button", { name: "Weiter" })).toHaveCount(0);
  await axeInAllenAnsichten(page, "vor dem Start: gesperrt");
});

test("Keine Seitenfehler im ganzen Durchlauf", () => {
  expect(pageErrors).toEqual([]);
});
