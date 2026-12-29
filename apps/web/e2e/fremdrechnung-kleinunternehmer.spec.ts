import { periodKey, quarterOfMonth } from "@haben/core";
import { expect, type Page, test } from "@playwright/test";
import { direktBuchen } from "./bank-panel.ts";
import { nettoEintragen, positionsKarte, umsatzsteuerFeld, umsatzsteuerWaehlen } from "./beleg-positionen.ts";
import { receiptJpeg } from "./belegbild.ts";
import { day, YEAR } from "./daten.ts";
import { bestaetigen, CUSTOMERS, dkb, durchlaufSeite, einrichten, kontaktAnlegen, kundeWaehlen, weitereAngabenOeffnen } from "./einrichtung.ts";
import { datei, formularOeffnen, fremdesPdf, uebernehmen } from "./fremdrechnung-formular.ts";
import { waehleKategorie } from "./kategorie.ts";
import { bilder, gehe, mitServerAufrufen, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/**
 * Eigener Durchlauf zu #660 mit einer Kleinunternehmer-Firma (der Wechsel geht nur ohne Buchungen im Jahr, deshalb nicht
 * im Durchlauf „fremdrechnung“): Das Formular bietet § 19 UStG und Auslandsleistungen mit Pflicht-Leistungsort an (#1392), und eine Rechnung, mit der die Umsatzgrenze
 * überschritten werden könnte, wird erst nach der Rückfrage übernommen. Die Prüfungen selbst stehen in fremdrechnung.test.ts.
 * Mit derselben Firma: Karten-Cashback (#2374) und Ware aus der EU als innergemeinschaftlicher Erwerb (#4171).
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

test("Einrichtung als Kleinunternehmer mit einem Kunden", async () => {
  await einrichten(page, true);
  await kontaktAnlegen(page, CUSTOMERS[0]!);
});

test("Kleinunternehmer: § 19 oder Auslandsleistung mit Pflicht-Leistungsort; über der Umsatzgrenze wird erst nach der Rückfrage übernommen", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-2001.pdf", await fremdesPdf(page, "FS-2001"));
  const behandlung = page.getByLabel("Steuerbehandlung");
  await expect(behandlung.locator("option")).toHaveCount(5);
  await expect(behandlung.locator("option[value=nicht_steuerbar]")).toHaveCount(1);
  await expect(behandlung.locator("option[value=regulaer]")).toHaveCount(0);
  await expect(behandlung.locator("option[value=steuerfrei]")).toHaveCount(0);
  await expect(behandlung).toHaveValue("kleinunternehmer");
  await expect(behandlung).toHaveAccessibleDescription(/Auslandsleistungen mit geklärtem Leistungsort/);
  // Ohne deutsche Umsatzsteuer nur der Nettobetrag, auch ohne E-Rechnung in der Datei (#1880)
  await expect(page.getByLabel("Steuersatz 1")).toHaveCount(0);
  await expect(page.getByLabel("Steuer 1 (€)")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Weiteren Steuersatz" })).toHaveCount(0);
  // Für eine Auslandsleistung sind Land und Bestätigung Pflicht (§ 19 Abs. 2 UStG zählt nur steuerbare Umsätze)
  await behandlung.selectOption("drittland");
  await expect(page.getByLabel("Land des tatsächlichen Leistungsorts")).toHaveJSProperty("required", true);
  await expect(page.getByLabel("Ausländische Umsatzsteuer")).toHaveAttribute("aria-required", "true");
  await behandlung.selectOption("kleinunternehmer");
  await expect(page.getByLabel("Land des tatsächlichen Leistungsorts")).toHaveCount(0);

  await page.getByLabel("Rechnungsnummer").fill("FS-2001");
  await page.getByLabel("Rechnungsdatum").fill(day(-20));
  await page.getByLabel("Fällig am").fill(day(-6));
  await page.getByLabel("Befreiungsvorschrift").fill("Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.");
  await page.getByLabel("Netto (€)").fill("120.000,00");
  await kundeWaehlen(page, KUNDE);

  // 120.000 € netto liegen über der Jahresgrenze: Rückfrage; bei „Abbrechen“ bleibt alles, wie es ist
  const frage = page.getByRole("dialog", { name: /möglicher Überschreitung der Umsatzgrenze/ });
  await uebernehmen(page);
  await expect(frage).toBeVisible();
  await expect(frage).toContainText("120.000,00");
  await frage.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(frage).toHaveCount(0);
  await expect(page).toHaveURL(/\/rechnungen$/);
  // Der Fokus steht wieder auf „Übernehmen“, nicht am Seitenanfang (#4135)
  await expect(page.getByRole("button", { name: "Übernehmen", exact: true })).toBeFocused();

  await uebernehmen(page);
  await expect(frage).toBeVisible();
  await frage.getByRole("button", { name: "Trotzdem übernehmen", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Rechnung FS-2001" })).toBeVisible();
});

test("Kleinunternehmer: Karten-Cashback im Bankabgleich buchen (#2374)", async () => {
  const tag = dkb(day(0));
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${tag}";"${tag}";"Gebucht";"Musterbank";"Max Mustermann";"Cashback Gutschrift 2374";"Eingang";"";"0,25";"";"";""\n`;
  await gehe(page, "/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "cashback.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  const umsatz = page.getByRole("region", { name: "Umsätze", exact: true }).getByRole("link", { name: /Cashback Gutschrift 2374/ });
  await umsatz.click();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  await gehe(page, page.url());

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "kartenCashback");
  await expect(panel.getByRole("combobox", { name: "Steuersatz" })).toHaveCount(0);
  const vorschlag = panel.getByRole("table", { name: "Buchungsvorschlag" });
  await expect(vorschlag).toContainText(/8603|4830/);
  await expect(vorschlag).toContainText("0,25");
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(panel.getByText("Direkt: Karten-Cashback")).toBeVisible();
});

test("Kleinunternehmer: Ware aus der EU als Erwerb buchen und trotz „befreit“ für das Quartal anmelden (#4171)", async ({ browser }) => {
  await gehe(page, "/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "ware-nl.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Hollandse Hardware B.V.") }]);
  await expect(page.getByText("ware-nl.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /ware-nl\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await page.getByLabel("Lieferant", { exact: true }).fill("Hollandse Hardware B.V.");
  await page.getByLabel("Rechnungsnummer").fill("NL-4171");
  await page.getByLabel("Belegdatum").fill(day(0));
  await waehleKategorie(page.getByLabel("Kategorie"), "wareneinkauf");
  await nettoEintragen(page, "1.000,00");
  await umsatzsteuerWaehlen(page, "ig_erwerb");
  await weitereAngabenOeffnen(page);
  await page.getByLabel(/^USt-IdNr\. des Lieferanten/).fill("NL123456789B01");

  // Haben fragt nicht nach der Erwerbsschwelle, erklärt sie aber am Feld
  await expect(umsatzsteuerFeld(page)).toHaveAccessibleDescription(/USt-IdNr\. genannt hast oder deine Wareneinkäufe aus der EU im Vorjahr über 12\.500\s€/);
  await page.getByText("Details zur Voranmeldung", { exact: true }).click();
  await expect(page.getByText(/Netto in Kz 89 \(19\s%\) bzw\. Kz 93 \(7\s%\), keine Vorsteuer in Kz 61/)).toBeVisible();
  await expect(
    positionsKarte(page)
      .locator(".summen-tabelle tr")
      .filter({ hasText: /von dir geschuldet/ }),
  ).toContainText("190,00");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await mitServerAufrufen(page, () => bestaetigen(page, "Buchen"));
  await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeVisible();

  const quartal = `/umsatzsteuer/${periodKey({ year: YEAR, month: quarterOfMonth(Number(day(0).slice(5, 7))) })}`;
  // Wie auf einem langsamen Gerät: Die Seite steht schon da, bevor ihre Skripte laufen, und der Browser meldet das offene
  // <details> (toggle), bevor React zuhört
  const dargestellt = Promise.withResolvers<void>();
  await page.route("**/*.js", async (route) => {
    await dargestellt.promise;
    await route.continue();
  });
  await page.goto(quartal, { waitUntil: "commit" });
  await expect(page.getByRole("form", { name: `Voranmeldungszeitraum ${YEAR}` })).toBeVisible();
  await bilder(page);
  dargestellt.resolve();
  await warteAufHydrierung(page);
  await page.unrouteAll({ behavior: "wait" });
  const karte = page.getByRole("form", { name: `Voranmeldungszeitraum ${YEAR}` });
  await karte.getByRole("combobox", { name: "Zeitraum" }).selectOption("keine");
  await karte.getByLabel("Gilt ab").selectOption("1");
  await mitServerAufrufen(page, () => karte.getByRole("button", { name: "Zeitraum speichern" }).click());
  const bereich = page.locator("details:has(> summary > #ust-fristen)");
  await expect(bereich.locator(":scope > summary")).toContainText(`${YEAR}: keine Voranmeldung (befreit)`);
  // Der Bereich stand nur offen, weil der Zeitraum nicht passte: Jetzt passt er, und Karte und Meldung bleiben trotzdem stehen.
  // `open` statt der Karte, denn beim Zuklappen gleitet sie noch 0,2 s lang sichtbar weg
  await expect(bereich).toHaveJSProperty("open", true);
  await expect(karte).toContainText("Eingestellt: keine Voranmeldung (befreit)");
  await expect(karte).toContainText(`Voranmeldungszeitraum ${YEAR} gespeichert.`);

  await gehe(page, quartal);
  await expect(page.locator("#kz-89")).toHaveText(/1\.000,00/);
  await expect(page.locator("#kz-61")).toHaveText(/^0,00/);
  await expect(page.getByText(/^Du zahlst 190,00\s€ bis /)).toBeVisible();
  await page.getByRole("button", { name: "Entwurf speichern" }).click();
  await expect(page.getByText("Entwurf gespeichert.")).toBeVisible();
});

test("Keine Seitenfehler im ganzen Durchlauf", () => {
  expect(pageErrors).toEqual([]);
});
