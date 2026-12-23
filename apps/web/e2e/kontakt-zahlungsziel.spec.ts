import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { type Kontakt, kontaktAnlegen, kundeWaehlen, searchCombobox, weitereAngabenOeffnen } from "./einrichtung.ts";
import { editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { footerAction } from "./pick-option.ts";
import { gehe } from "./warten.ts";

/*
 * Zahlungsziel als Vorgabe am Kontakt (#2585, docs/rechnungen-zahlung.md#zahlungsziel-vom-kunden): eigenes Skonto ohne eigenes
 * Ziel gibt einen Hinweis, ein zu kurzes Ziel lässt sich nicht speichern, mit passendem Ziel übernimmt der neue Entwurf beides,
 * selbst eingetragen bleibt es beim Kundenwechsel, und eine neue Vorlage beginnt ebenso damit. In den Firmendaten stehen 14 Tage. Ein eigener Kunde, am Ende archiviert,
 * weil die übrigen Tests von „mit-daten“ parallel mit den Kunden aus „ablauf“ rechnen. Angebot, Leistungen und REST
 * prüfen die Unit-Tests.
 */

test.use({ storageState: SESSION });
test.describe.configure({ mode: "serial" });

const KUNDE: Kontakt = { name: "ZZZ Zahlungsziel Handel GmbH", street: "Bahnhofstraße 5", zip: "89073", city: "Ulm" };
const ZU_LANG = /Die Skontofrist von 20 Tagen ist länger als das Zahlungsziel aus den Einstellungen \(14 Tage\)/;

async function archivieren(page: Page) {
  await gehe(page, "/kontakte");
  const link = page.getByRole("link", { name: new RegExp(KUNDE.name) });
  if ((await link.count()) === 0) return;
  await link.first().click();
  await page.getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
}

test("Zahlungsziel am Kontakt vorgeben, der neue Entwurf übernimmt es mit dem Skonto des Kunden", async ({ page }) => {
  await kontaktAnlegen(page, KUNDE);
  await weitereAngabenOeffnen(page);
  const formular = page.getByRole("form", { name: "Kontakt" });
  const ziel = formular.getByLabel("Zahlungsziel in Tagen");
  await formular.getByRole("combobox", { name: "Skonto", exact: true }).selectOption("eigen");
  await formular.getByRole("button", { name: "Skontostufe hinzufügen" }).click();
  await formular.getByLabel("Stufe 1: Skonto in %").fill("2");
  await formular.getByLabel("Stufe 1: Frist in Tagen").fill("20");
  const hinweis = formular.getByText(ZU_LANG);
  await expect(hinweis).toBeVisible();

  // Kürzer als die Stufe: nicht speicherbar, die Meldung nennt sie
  await ziel.fill("10");
  await expect(hinweis).toHaveCount(0);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Die Skontofrist von 20 Tagen ist länger als das Zahlungsziel von 10 Tagen.")).toBeVisible();

  await ziel.fill("30");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Gespeichert/)).toBeVisible();
  await expect(page.getByText("Zahlungsziel 30 Tage · Skonto 2 % in 20 Tagen")).toBeVisible();

  await gehe(page, "/rechnungen/neu");
  await editorAbschnittOeffnen(page, "Zahlung");
  const rechnungsziel = page.getByLabel("Zahlungsziel in Tagen");
  await expect(rechnungsziel).toHaveValue("14");
  await kundeWaehlen(page, `${KUNDE.name} · ${KUNDE.city}`);
  await expect(rechnungsziel).toHaveValue("30");
  await expect(page.getByLabel("Stufe 1: Frist in Tagen")).toHaveValue("20");
  // Auch die Dialoge kennen das Ziel aus den Einstellungen und zeigen den Hinweis; abgebrochen ändert sich nichts
  await page.getByRole("button", { name: `${KUNDE.name} bearbeiten` }).click();
  const bearbeiten = page.getByRole("dialog", { name: "Kontakt bearbeiten" });
  await bearbeiten.locator("details.weitere-angaben > summary").click();
  await bearbeiten.getByLabel("Zahlungsziel in Tagen").fill("");
  await expect(bearbeiten.getByText(ZU_LANG)).toBeVisible();
  await bearbeiten.getByRole("button", { name: "Abbrechen" }).click();
  await expect(bearbeiten).toHaveCount(0);
  await searchCombobox(page.getByRole("combobox", { name: "Kunde", exact: true }), "ZZZ Skontokunde");
  await footerAction(page, "„ZZZ Skontokunde“ als neuen Kunden anlegen").click();
  const anlegen = page.getByRole("dialog", { name: "Neuen Kunden anlegen" });
  await anlegen.locator("details.weitere-angaben > summary").click();
  await anlegen.getByRole("combobox", { name: "Skonto", exact: true }).selectOption("eigen");
  await anlegen.getByRole("button", { name: "Skontostufe hinzufügen" }).click();
  await anlegen.getByLabel("Stufe 1: Skonto in %").fill("2");
  await anlegen.getByLabel("Stufe 1: Frist in Tagen").fill("20");
  await expect(anlegen.getByText(ZU_LANG)).toBeVisible();
  await anlegen.getByRole("button", { name: "Abbrechen" }).click();
  await expect(anlegen).toHaveCount(0);

  await kundeWaehlen(page, "Rheinpixel GmbH · Köln");
  await expect(rechnungsziel).toHaveValue("14");

  // Selbst eingetragen bleibt es beim Kundenwechsel
  await rechnungsziel.fill("21");
  await kundeWaehlen(page, `${KUNDE.name} · ${KUNDE.city}`);
  await expect(rechnungsziel).toHaveValue("21");

  // Eine neue Vorlage beginnt ebenso mit dem Ziel des Kunden
  await gehe(page, "/rechnungen/wiederkehrend/neu");
  await editorAbschnittOeffnen(page, "Zahlung");
  await expect(rechnungsziel).toHaveValue("14");
  await kundeWaehlen(page, `${KUNDE.name} · ${KUNDE.city}`);
  await expect(rechnungsziel).toHaveValue("30");

  await archivieren(page);
});

test.afterAll(async ({ browser }) => {
  // Falls der Test vor dem Archivieren abbrach
  const page = await browser.newPage({ storageState: SESSION });
  await archivieren(page);
  await page.close();
});
