import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { type Kontakt, kontaktAnlegen, ueberSchnellsuche } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/*
 * Notizen am Kontakt (#2378, docs/kontakte.md): schreiben, über die Schnellsuche wiederfinden, ändern und löschen. Ein eigener
 * Kontakt, am Ende archiviert, weil die übrigen Tests von „mit-daten“ parallel mit den Kunden aus dem Grundbestand rechnen.
 */

test.use({ storageState: SESSION });

const KUNDE: Kontakt = { name: "ZZZ Notizen Handel GmbH", street: "Bahnhofstraße 7", zip: "89073", city: "Ulm" };

test("Notiz schreiben, über die Schnellsuche finden, ändern und löschen", async ({ page }) => {
  await kontaktAnlegen(page, KUNDE);
  const kopf = page.locator("summary", { has: page.locator("#notizen") });
  await expect(kopf).toContainText("Noch keine Notiz");
  await kopf.click();
  const feld = page.getByRole("textbox", { name: "Neue Notiz" });

  // Leer: Meldung am Feld statt einer leeren Notiz
  await page.getByRole("button", { name: "Notiz speichern" }).click();
  await expect(page.getByText("Neue Notiz fehlt.")).toBeVisible();
  await expect(feld).toBeFocused();

  await feld.fill("Rahmenvertrag bis Quittenernte\nRuft Montag zurück");
  await page.getByRole("button", { name: "Notiz speichern" }).click();
  await expect(page.getByText("Notiz gespeichert.")).toBeFocused();
  await expect(feld).toHaveValue("");
  await expect(kopf).toContainText("1 Notiz, zuletzt");
  // Der Text einer Notiz steht nie in der Adresse
  expect(new URL(page.url()).search).toBe("");

  // Der Treffer nennt die Notiz als Fundstelle und öffnet den Abschnitt
  await gehe(page, "/kontakte");
  await ueberSchnellsuche(page, "quittenernte", /ZZZ Notizen Handel GmbH/);
  await expect(page.getByText("Rahmenvertrag bis Quittenernte")).toBeVisible();

  await page.getByRole("button", { name: /^Notiz vom .* ändern$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Notiz ändern" });
  await dialog.getByRole("textbox", { name: "Notiz" }).fill("Rahmenvertrag verlängert");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /^Notiz vom .* ändern$/ })).toBeFocused();
  await expect(page.getByText("Rahmenvertrag verlängert")).toBeVisible();
  await expect(page.getByText(/ · geändert /)).toBeVisible();

  await page.getByRole("button", { name: /^Notiz vom .* löschen$/ }).click();
  await page.getByRole("dialog", { name: "Notiz löschen?" }).getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByText("Notiz gelöscht.")).toBeFocused();
  await expect(kopf).toContainText("Noch keine Notiz");

  await page.getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
});
