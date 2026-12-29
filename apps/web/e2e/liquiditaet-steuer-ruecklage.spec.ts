import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { axeVerstoesse } from "./einrichtung.ts";
import { HANDY } from "./kopfzeile.ts";
import { gehe } from "./warten.ts";

/*
 * Steuer-Rücklage auf der Seite Liquidität (#1629) mit den Daten aus dem Grundbestand: über die Schnellsuche finden,
 * Prozentsatz und Gewinnanteile aus Gesellschaften (#4219) eintragen, Rechnung ansehen, am Handy ohne Scrollen, wieder entfernen.
 */

test.use({ storageState: SESSION });
// Prozentsatz und Gewinnanteile gehören zu den Daten, die „mit-daten“ teilt: Die Tests ändern sie nacheinander, afterAll entfernt sie
test.describe.configure({ mode: "serial" });

const karte = (page: Page) => page.getByRole("region", { name: /^Steuer-Rücklage \d{4}$/ });
const gewinnanteile = (page: Page) => karte(page).getByRole("region", { name: "Gewinnanteile aus Gesellschaften" });

async function satzSpeichern(page: Page, satz: string) {
  await karte(page).getByLabel("Anteil vom Gewinn (%)").fill(satz);
  await karte(page).getByRole("button", { name: "Prozentsatz speichern" }).click();
}

/** Klappt den Abschnitt mit dem eingetragenen Gewinnanteil auf und entfernt ihn */
async function anteilEntfernen(page: Page) {
  const abschnitt = gewinnanteile(page);
  await abschnitt.getByText("im Jahr, geschätzt").click();
  await expect(abschnitt.getByLabel("Bezeichnung")).toHaveValue("Atelier Nord GbR");
  await abschnitt.getByRole("button", { name: "Gewinnanteil 1 entfernen" }).click();
  await expect(abschnitt.getByRole("button", { name: "Gewinnanteil hinzufügen" })).toBeFocused();
  await abschnitt.getByRole("button", { name: "Gewinnanteile speichern" }).click();
  await expect(abschnitt.getByText("Keine Gewinnanteile eingetragen.")).toBeVisible();
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: SESSION });
  await gehe(page, "/auswertungen/liquiditaet");
  // Nur nach einem Abbruch mitten im Test noch da
  if (await gewinnanteile(page).getByText("im Jahr, geschätzt").isVisible()) await anteilEntfernen(page);
  if ((await karte(page).getByLabel("Anteil vom Gewinn (%)").inputValue()) !== "") {
    await satzSpeichern(page, "");
    await expect(karte(page).getByText("Prozentsatz entfernt.")).toBeVisible();
  }
  await page.close();
});

test("Steuer-Rücklage: finden, Prozentsatz eintragen, Rechnung ansehen", async ({ page }) => {
  await gehe(page, "/");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").fill("Steuerrücklage");
  await dialog.getByRole("option", { name: /Liquidität/ }).click();
  await expect(page).toHaveURL(/\/auswertungen\/liquiditaet$/);

  // Ohne Prozentsatz nur Erklärung und Feld
  await expect(karte(page)).toContainText("Haben berechnet die Einkommensteuer nicht und bucht hier nichts.");
  await expect(karte(page).getByRole("table")).toHaveCount(0);

  await satzSpeichern(page, "120");
  await expect(karte(page).getByLabel("Anteil vom Gewinn (%)")).toHaveAttribute("aria-invalid", "true");
  await expect(karte(page)).toContainText("Trag einen Prozentsatz von 0 bis 100 ein");

  await satzSpeichern(page, "32,5");
  await expect(karte(page).getByRole("status")).toHaveText(/^Prozentsatz gespeichert\. (Es fehlen|Gedeckt|Zurückzulegen: )/);
  // Der Knopf ist beim Speichern gesperrt und verliert dabei den Fokus
  await expect(karte(page).getByRole("button", { name: "Prozentsatz speichern" })).toBeFocused();
  const rechnung = karte(page).getByRole("table", { name: "Zurückzulegen" });
  await expect(rechnung.getByRole("rowheader", { name: "Davon 32,5" })).toBeVisible();
  await expect(rechnung.getByRole("rowheader", { name: /^Offene Umsatzsteuer bis / })).toBeVisible();
  await expect(rechnung.getByRole("row", { name: /^Zurückzulegen/ })).toContainText("€");
  expect(await axeVerstoesse(page)).toEqual([]);

  // Gespeichert, nicht nur angezeigt
  await gehe(page, "/auswertungen/liquiditaet");
  await expect(karte(page).getByLabel("Anteil vom Gewinn (%)")).toHaveValue("32,5");
});

test("Gewinnanteile aus Gesellschaften: eintragen, in der Rechnung ansehen, wieder entfernen (#4219)", async ({ page }) => {
  await gehe(page, "/auswertungen/liquiditaet");
  const abschnitt = gewinnanteile(page);
  await abschnitt.getByText("nichts eingetragen").click();
  await abschnitt.getByRole("button", { name: "Gewinnanteil hinzufügen" }).click();
  await expect(abschnitt.getByLabel("Bezeichnung")).toBeFocused();
  const speichern = abschnitt.getByRole("button", { name: "Gewinnanteile speichern" });
  await speichern.click();
  await expect(abschnitt.getByLabel("Bezeichnung")).toHaveAttribute("aria-invalid", "true");
  await expect(abschnitt).toContainText("Trag einen Betrag ein");

  await abschnitt.getByLabel("Bezeichnung").fill("Atelier Nord GbR");
  await abschnitt.getByLabel(/^Anteil im ganzen Jahr/).fill("12.000");
  await speichern.click();
  await expect(abschnitt.getByRole("status")).toHaveText(/^Gewinnanteile für \d{4} gespeichert\. (Es fehlen|Gedeckt|Zurückzulegen: )/);
  await expect(speichern).toBeFocused();
  const zeile = karte(page)
    .getByRole("table", { name: "Zurückzulegen" })
    .getByRole("rowheader", { name: /^Gewinnanteile aus Gesellschaften, geschätzt \(12\.000,00/ });
  await expect(zeile).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);

  // Gespeichert, nicht nur angezeigt
  await gehe(page, "/auswertungen/liquiditaet");
  await anteilEntfernen(page);
  await expect(zeile).toHaveCount(0);
});

test("Steuer-Rücklage am Handy: Die Tabelle passt ins Bild und füllt die Karte", async ({ page }) => {
  await page.setViewportSize(HANDY);
  await gehe(page, "/auswertungen/liquiditaet");
  await satzSpeichern(page, "30");
  const tabelle = karte(page).getByRole("table", { name: "Zurückzulegen" });
  await expect(tabelle.getByRole("rowheader", { name: "Davon 30" })).toBeVisible();
  const { inhalt, platz, rahmen } = await tabelle.evaluate((t) => ({ inhalt: t.scrollWidth, platz: t.clientWidth, rahmen: t.parentElement!.clientWidth }));
  expect(inhalt).toBeLessThanOrEqual(platz);
  expect(Math.abs(rahmen - platz)).toBeLessThanOrEqual(1);
  expect(await axeVerstoesse(page)).toEqual([]);

  await satzSpeichern(page, "");
  await expect(karte(page).getByText("Prozentsatz entfernt.")).toBeVisible();
  await expect(karte(page).getByRole("table")).toHaveCount(0);
});
