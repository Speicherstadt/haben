import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { ohneAxeVerstoesse } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/*
 * Seite eines Darlehens mit seinen Unterlagen (#325, docs/bank-darlehen.md). Zahlungen am Darlehen spielt
 * belege-steuern-bank.spec.ts durch, die Karte „Unterlagen“ im Einzelnen kontakt-unterlagen.spec.ts. Ein Darlehen lässt
 * sich nicht löschen: Der Test legt eines ohne Restschuld an, das sonst nirgends zählt.
 */

test.use({ storageState: SESSION });

const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7\n% ${name}\n%%EOF`) });

test("Darlehen anlegen, seine Seite öffnen, Vertrag ablegen, umbenennen und löschen", async ({ page }) => {
  const name = `ZZZ Immobilienfinanzierungsdarlehen ${Date.now()}`;
  await gehe(page, "/darlehen");
  const formular = page.getByRole("form", { name: "Darlehen anlegen" });
  await formular.getByLabel("Name").fill(name);
  await formular.getByRole("button", { name: "Darlehen anlegen" }).click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page).toHaveURL(/\/darlehen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("region", { name: "Zahlungen" })).toContainText("Noch keine Zahlung.");

  // Ein langes Wort im Namen bricht am Handy um, statt die Seite zu verbreitern (WCAG 1.4.10)
  const fenster = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize(fenster);

  const karte = page.getByRole("region", { name: "Unterlagen", exact: true });
  const hinzufuegen = karte.getByRole("button", { name: "Unterlage hinzufügen" });
  const neu = page.getByRole("dialog", { name: "Unterlage hinzufügen" });
  await hinzufuegen.click();
  await neu.getByLabel("Datei").setInputFiles(pdf("Darlehensvertrag.pdf"));
  await neu.getByLabel("Datum").fill("01.03.2026");
  await neu.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(neu).toBeHidden();
  await expect(hinzufuegen).toBeFocused();
  await expect(karte.getByText(/^01\.03\.2026 · Darlehensvertrag\.pdf/)).toBeVisible();

  await hinzufuegen.click();
  await neu.getByLabel("Datei").setInputFiles(pdf("Darlehensvertrag.pdf"));
  await neu.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(neu.getByText("Diese Datei liegt schon am Darlehen, als „Darlehensvertrag“.")).toBeVisible();
  await neu.getByRole("button", { name: "Abbrechen" }).click();

  const adresse = (await karte.getByRole("link", { name: /^Darlehensvertrag \(/ }).getAttribute("href"))!;
  expect(adresse).toMatch(/^\/api\/darlehen-unterlage\//);
  expect((await (await page.request.get(adresse)).body()).toString()).toBe(pdf("Darlehensvertrag.pdf").buffer.toString());

  await ohneAxeVerstoesse(page, [new URL(page.url()).pathname]);
  await karte.getByRole("button", { name: "Darlehensvertrag ändern" }).click();
  const aendern = page.getByRole("dialog", { name: "Unterlage ändern" });
  await aendern.getByLabel("Bezeichnung").fill("Kreditvertrag");
  await aendern.getByRole("button", { name: "Speichern" }).click();
  await karte.getByRole("button", { name: "Kreditvertrag löschen" }).click();
  await page.getByRole("dialog", { name: "Unterlage „Kreditvertrag“ löschen?" }).getByRole("button", { name: "Löschen" }).click();
  await expect(karte.getByText("Unterlage „Kreditvertrag“ gelöscht.")).toBeFocused();
  expect((await page.request.get(adresse)).status()).toBe(404);
});
