import { type DatevTestzeile, datevTestdatei } from "@haben/import/datev-testdatei";
import { expect, type Page, test } from "@playwright/test";
import { kleinesJahr } from "../src/server/modules/datenimport/datev-teststapel.ts";
import { axeVerstoesse, bestaetigen, durchlaufSeite, einrichten } from "./einrichtung.ts";
import { pickOption } from "./pick-option.ts";
import { gehe } from "./warten.ts";

const stapel = (jahr: number, zeilen: DatevTestzeile[] = kleinesJahr(jahr)) => ({
  name: `Kanzlei_${jahr}.csv`,
  mimeType: "text/csv",
  buffer: Buffer.from(datevTestdatei(zeilen, { wjBeginn: `${jahr}0101` })),
});

async function gmbh(page: Page) {
  await einrichten(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
}

/** Stapel einer Kanzlei archivieren und buchen, in eigener Firma (Projekt „datev-journal“, e2e/durchlaeufe.ts) */
test("DATEV-Stapel: ins Archiv legen, Probleme sehen, § 13b wählen und buchen", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await gmbh(page);

  await gehe(page, "/archiv?ansicht=dateien");
  const unklar = [
    { ...kleinesJahr(2023)[1]!, bu: "7777", text: "Unklare Steuer" },
    { ...kleinesJahr(2023)[3]!, wkz: "USD", text: "Dollarkonto" },
  ];
  await page.getByLabel("Dateien für das Archiv").setInputFiles([stapel(2023, unklar), stapel(2024), stapel(2025)]);
  await page.getByRole("button", { name: "Ins Archiv legen" }).click();
  await expect(page.getByText(/Kanzlei_2025.csv: archiviert, 5 Buchungen/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Stapel ins Journal buchen" }).click();

  const card = page.getByRole("region", { name: "Ins Journal buchen" });
  const rechnen = card.getByRole("button", { name: "Zahlen berechnen" });
  await expect(card.getByLabel(/^2024: 5 Buchungen/)).toBeChecked();
  await rechnen.click();
  await expect(card.getByRole("heading", { name: "Das kann Haben nicht buchen" })).toBeFocused({ timeout: 30_000 });
  const probleme = card.getByRole("table", { name: "Nicht übernehmbare Buchungen" });
  await expect(probleme.getByRole("row", { name: /Zeile 3 in Kanzlei_2023\.csv .*Unklare Steuer.*Steuerschlüssel 7777/ })).toBeVisible();
  await expect(probleme.getByRole("row", { name: /Dollarkonto.*Währung USD/ })).toBeVisible();
  await expect(card.getByRole("button", { name: "Ins Journal buchen" })).toHaveCount(0);
  expect(await axeVerstoesse(page)).toEqual([]);

  await card.getByLabel(/^2023: 2 Buchungen/).uncheck();
  await rechnen.click();
  await expect(card.getByRole("heading", { name: "So stehen die Bücher danach" })).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText(/Im Archiv, aber nicht gebucht: 2023/)).toBeVisible();
  await pickOption(card.getByRole("combobox", { name: "Fall für Buchung Zeile 5 in Kanzlei_2025.csv" }), "EU-Dienstleistung");
  await rechnen.click();
  await expect(card.getByRole("heading", { name: "So stehen die Bücher danach" })).toBeFocused({ timeout: 30_000 });
  await expect(card.getByRole("table", { name: "Ergebnis je Geschäftsjahr" }).getByRole("row", { name: /^2025 690,00/ })).toBeVisible();
  const steuer = card.getByRole("table", { name: "Umsatzsteuer je Kalenderjahr" });
  await expect(steuer.getByRole("row", { name: /^2025 1\.000,00.*200,00.*0,00.*Zahllast 171,00/ })).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);

  await card.getByRole("button", { name: "Ins Journal buchen" }).click();
  await expect(page.getByRole("dialog")).toContainText("Löschen oder ändern lassen sie sich danach nicht mehr");
  await expect(page.getByRole("dialog")).toContainText(/Ergebnis 2024\s*690,00/);
  await expect(page.getByRole("dialog")).toContainText(/§ 13b, unveränderte Vorschläge\s*1/);
  await bestaetigen(page, "Ins Journal buchen");
  await expect(card.getByRole("status").filter({ hasText: "10 Buchungen stehen neu im" })).toBeFocused({ timeout: 60_000 });
  await expect(card.getByLabel(/^2025: 5 Buchungen, gebucht/)).toBeDisabled();

  await gehe(page, "/buchungen?jahr=2025&monat=3");
  await expect(page.getByText("Kontogebühr").first()).toBeVisible();
  await gehe(page, "/abschluss/2025");
  await expect(page.locator("main")).toContainText(/Jahresüberschuss\D*690,00/);
  expect(pageErrors).toEqual([]);
});
