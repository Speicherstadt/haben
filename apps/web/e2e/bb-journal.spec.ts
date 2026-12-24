import { expect, test } from "@playwright/test";
import { zipSync } from "fflate";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { bhbExport, bhbStapel, bhbZeilen } from "../src/server/modules/datenimport/bhb-testexport.ts";
import { axeVerstoesse, bestaetigen, durchlaufSeite, einrichten } from "./einrichtung.ts";
import { pickOption } from "./pick-option.ts";
import { gehe } from "./warten.ts";

/** BuchhaltungsButler-Export über zwei Jahre archivieren und buchen, in eigener Firma (Projekt „bb-journal“, e2e/durchlaeufe.ts) */
test("BuchhaltungsButler: Export buchen, § 13b ändern, Beleg und Jahresergebnis sehen", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "BuchhaltungsButler");
  await page.getByRole("link", { name: "Import starten" }).click();
  const card = page.getByRole("region", { name: "BuchhaltungsButler-Exporte prüfen und importieren" });
  // Ohne Vorschlag: Schlüssel 501 lässt den Fall offen
  const zeilen = [...bhbZeilen("SKR03"), { nr: 8, datum: "2025-05-20", betrag: "40,00", gegen: "4964", bu: "501", gegenpartei: "Sprachdienst Beispiel" }];
  const [datei] = bhbExport("SKR03", zeilen, (z) => textPdf([`Rechnung ${z.gegenpartei}`]));
  await card.getByLabel("BuchhaltungsButler-Exporte").setInputFiles({ name: datei!.name, mimeType: "application/zip", buffer: Buffer.from(datei!.bytes) });
  await card.getByRole("button", { name: "Testlauf starten" }).click();
  await expect(card.getByText(/Testlauf ohne Fehler/)).toBeVisible({ timeout: 30_000 });

  await card.getByLabel("Auch ins Journal buchen").check();
  const faelle = card.getByRole("table", { name: "Fälle nach § 13b" });
  await expect(faelle.getByRole("row")).toHaveCount(5, { timeout: 30_000 });
  await expect(faelle.getByRole("row", { name: /^2025\/8 .*Sprachdienst Beispiel/ })).toBeVisible();
  await expect(card.getByText("Bei einer Rechnung gibt es keinen Vorschlag.", { exact: false })).toBeVisible();
  await expect(card.getByRole("button", { name: "Archivieren und buchen" })).toHaveCount(0);
  const vorschlaege = faelle.getByText("Vorschlag, bitte prüfen");
  await expect(vorschlaege).toHaveCount(3);

  // Offener Fall: Fehler am Feld, und der Export geht nicht noch einmal hoch
  const rechnen = card.getByRole("button", { name: "Zahlen berechnen" });
  const sprachdienst = faelle.getByRole("combobox", { name: "Fall für Buchung 2025/8" });
  let gesendet = 0;
  page.on("request", (anfrage) => {
    if (anfrage.method() === "POST" && anfrage.url().includes("/_serverFn/")) gesendet++;
  });
  await rechnen.click();
  await expect(sprachdienst).toBeFocused();
  await expect(sprachdienst).toHaveAttribute("aria-invalid", "true");
  await expect(sprachdienst).toHaveAccessibleDescription(/Wähle den Fall\./);
  await expect(rechnen).toBeEnabled();
  expect(gesendet).toBe(0);
  await pickOption(sprachdienst, "EU-Dienstleistung");
  await expect(faelle.getByText("Wähle den Fall.")).toHaveCount(0);
  // Der Vorschlag aus Schlüssel 511 stimmt nicht: Der Anbieter sitzt in Irland
  const irland = faelle.getByRole("combobox", { name: "Fall für Buchung 2025/7" });
  await expect(irland).toContainText("Drittland");
  await expect(irland).toHaveAccessibleDescription(/Vorschlag, bitte prüfen/);
  await pickOption(irland, "EU-Dienstleistung");
  await expect(irland).not.toHaveAccessibleDescription(/Vorschlag/);
  await expect(vorschlaege).toHaveCount(2);

  // Scheitert das Rechnen, bleiben Knopf und Auswahl für einen zweiten Versuch
  await page.route("**/_serverFn/**", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await rechnen.click();
  await expect(card.getByRole("alert")).toBeVisible();
  await expect(rechnen).toBeFocused();
  await expect(irland).toContainText("EU-Dienstleistung");
  await page.unroute("**/_serverFn/**");
  await rechnen.click();
  await expect(card.getByRole("heading", { name: "So stehen die Bücher danach" })).toBeFocused({ timeout: 30_000 });
  await expect(card.getByRole("alert")).toHaveCount(0);

  const jahre = card.getByRole("table", { name: "Ergebnis je Geschäftsjahr" });
  await expect(jahre.getByRole("row", { name: /^2024 700,00/ })).toBeVisible({ timeout: 30_000 });
  await expect(jahre.getByRole("row", { name: /^2025 300,00/ })).toBeVisible();
  const steuer = card.getByRole("table", { name: "Umsatzsteuer je Kalenderjahr" });
  await expect(steuer.getByRole("row", { name: /^2025 500,00.*200,00.*0,00/ })).toBeVisible();
  await expect(steuer.getByRole("row", { name: /^2024 .*Zahllast 171,00/ })).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);

  await card.getByRole("button", { name: "Archivieren und buchen" }).click();
  await expect(page.getByRole("dialog")).toContainText("Löschen oder ändern lassen sie sich danach nicht mehr");
  await expect(page.getByRole("dialog")).toContainText(/Zahllast Umsatzsteuer 2024\s*171,00/);
  await expect(page.getByRole("dialog")).toContainText(/Zahllast Umsatzsteuer 2025\s*95,00/);
  await bestaetigen(page, "Archivieren und buchen");
  await expect(card.getByText(/8 Buchungen stehen neu im/)).toBeVisible({ timeout: 60_000 });
  await expect(card.getByRole("status").filter({ hasText: "8 Buchungen stehen neu im" })).toBeFocused();

  // Neu heruntergeladen, also mit anderem Zeitstempel. Mehrere Dateien gehen in Teilen hoch; die gewählten Fälle müssen auch dann mitkommen
  const stapel = { name: "EXTF_Buchungsstapel.csv", mimeType: "text/csv", buffer: Buffer.from(bhbStapel("SKR03", zeilen, "20260701170000000")) };
  const belege = zeilen.filter((z) => !z.ohneBeleg).map((z) => [`Belege/${z.nr}.pdf`, textPdf([`Rechnung ${z.gegenpartei}`])] as const);
  const zip = { name: "Belege.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(Object.fromEntries(belege))) };
  await card.getByLabel("BuchhaltungsButler-Exporte").setInputFiles([stapel, zip]);
  await card.getByRole("button", { name: "Testlauf starten" }).click();
  await expect(card.getByText(/Testlauf ohne Fehler/)).toBeVisible({ timeout: 30_000 });
  await card.getByLabel("Auch ins Journal buchen").check();
  await expect(card.getByText(/Alle Buchungen stehen schon im Journal/)).toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "Archivieren und buchen" }).click();
  await bestaetigen(page, "Archivieren und buchen");
  await expect(card.getByText(/0 Buchungen stehen neu im/)).toBeVisible({ timeout: 60_000 });

  // Derselbe Stapel ohne Belege: buchen ginge, nur archivieren nicht; alles steht schon im Journal, der gebuchte Fall ist fest
  await card.getByLabel("BuchhaltungsButler-Exporte").setInputFiles(stapel);
  await card.getByRole("button", { name: "Testlauf starten" }).click();
  await expect(card.getByText(/es sind keine Belege dabei/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Diese Daten importieren" })).toHaveCount(0);
  await card.getByLabel("Auch ins Journal buchen").check();
  await expect(card.getByText(/Alle Buchungen stehen schon im Journal/)).toBeVisible({ timeout: 30_000 });
  await expect(faelle.getByText("EU-Dienstleistung, gebucht")).toHaveCount(3);

  await gehe(page, "/buchungen?jahr=2025&monat=3");
  const buchung = page.getByRole("row", { name: /Buchung 7/ }).first();
  await expect(buchung).toBeVisible();
  await buchung.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/archiv\/beleg\//);
  await expect(page.getByRole("region", { name: "Seitenansicht" }).getByText("Rechnung Emerald Software Ltd.", { exact: true })).toBeVisible();

  await gehe(page, "/abschluss/2024");
  await expect(page.locator("main")).toContainText(/Jahresüberschuss\D*700,00/);
  expect(pageErrors).toEqual([]);
});
