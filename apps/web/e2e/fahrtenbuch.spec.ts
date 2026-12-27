import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays } from "@haben/core";
import { formatDate } from "../src/lib/format.ts";
import { currentDay, SESSION } from "./daten.ts";
import { axeVerstoesse, bestaetigen, enterFreeText, faktenZeigen } from "./einrichtung.ts";
import { pickOption } from "./pick-option.ts";
import { fokusAuf, gehe } from "./warten.ts";

/*
 * Fahrtenbuch (#1092): Fahrzeug anlegen, Kilometerstand und Fahrten eintragen, Lücke füllen, stornieren, als CSV laden. Nur diese
 * Datei legt Fahrzeuge an; löschen lassen sie sich nicht, eine Wiederholung nimmt deshalb ein weiteres. Alle Angaben sind erfunden.
 */

test.use({ storageState: SESSION });
// Der zweite Test braucht das Fahrzeug aus dem ersten
test.describe.configure({ mode: "serial" });

const HEUTE = currentDay();
const BEGINN = addDays(HEUTE, -20);
/** Von–bis statt „Ganzes Jahr“: Im Januar läge der Beginn sonst im Vorjahr */
const SEITE = `/fahrtenbuch?zeitraum=frei&von=${BEGINN}&bis=${HEUTE}`;

const eintraege = (page: Page) => page.getByRole("region", { name: /^Einträge / });
const zeile = (page: Page, text: string) => eintraege(page).getByRole("row").filter({ hasText: text });
const fahrtDialog = (page: Page) => page.getByRole("dialog", { name: /^Fahrt mit .* eintragen$/ });
const eintragen = (dialog: Locator) => dialog.getByRole("button", { name: "Eintragen", exact: true }).click();
const anteil = (page: Page) => page.locator(".card", { hasText: "Betrieblicher Anteil" }).locator(".kpi-value");

async function fahrzeugAnlegen(page: Page, name: string) {
  const knopf = page.locator(".page-head").getByRole("button", { name: "Fahrzeug anlegen" });
  const erstes = await knopf.isVisible();
  if (erstes) await knopf.click();
  else {
    await page.getByRole("button", { name: "Weitere Aktionen zum Fahrzeug" }).click();
    await page.getByRole("menuitem", { name: "Weiteres Fahrzeug anlegen" }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Fahrzeug anlegen" });
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog.getByText("Trag das Kennzeichen ein.")).toBeVisible();
  await expect(dialog.getByText("Wähl, ob das Fahrzeug privat oder betrieblich ist.")).toBeVisible();
  await dialog.getByLabel("Bezeichnung").fill(name);
  await dialog.getByLabel("Kennzeichen").fill("XX-HB 123");
  await dialog.getByRole("radio", { name: "Privates Fahrzeug" }).check();
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  // Den Knopf für das erste Fahrzeug gibt es danach nicht mehr, der Knopf mit dem Menü bleibt
  await fokusAuf(
    page,
    erstes ? page.getByRole("status").filter({ hasText: `${name} angelegt.` }) : page.getByRole("button", { name: "Weitere Aktionen zum Fahrzeug" }),
  );
}

test("Fahrtenbuch: Fahrten eintragen, Lücke füllen, stornieren und als CSV laden", async ({ page }, testInfo) => {
  await gehe(page, SEITE);
  await fahrzeugAnlegen(page, `E2E Kombi ${testInfo.retry + 1}`);
  const neu = page.getByRole("button", { name: "Fahrt eintragen" }).first();

  await eintraege(page).getByRole("button", { name: "Fahrt eintragen" }).click();
  let dialog = fahrtDialog(page);
  await pickOption(dialog.getByRole("combobox", { name: "Art", exact: true }), "Nur Kilometerstand");
  await dialog.getByRole("textbox", { name: "Datum" }).fill(formatDate(BEGINN));
  await dialog.getByLabel("Kilometerstand", { exact: true }).fill("10000");
  await expect(dialog.getByRole("button", { name: "Eintragen", exact: true })).toHaveAccessibleDescription(/„Spät erfasst“/);
  await eintragen(dialog);
  await expect(dialog).toHaveCount(0);
  await expect(zeile(page, "Kilometerstand").filter({ hasText: "10.000" })).toContainText("Spät erfasst");
  // Der Knopf aus der leeren Liste ist weg
  await fokusAuf(page, page.getByRole("status").filter({ hasText: "Kilometerstand eingetragen." }));

  // Betriebliche Fahrt: erst die Pflichtangaben, dann der Hinweis auf 20 km ohne Aufzeichnung
  await neu.click();
  dialog = fahrtDialog(page);
  await expect(dialog.getByLabel("Kilometerstand zu Beginn")).toHaveValue("10.000");
  await eintragen(dialog);
  await expect(dialog.getByText("Trag das Ziel ein.")).toBeVisible();
  await fokusAuf(page, dialog.getByLabel("Kilometerstand am Ende"));
  await dialog.getByLabel("Kilometerstand zu Beginn").fill("10.020");
  await dialog.getByLabel("Kilometerstand am Ende").fill("10.100");
  await dialog.getByLabel("Ziel").fill("Hauptstraße 1, Musterstadt");
  await dialog.getByLabel("Zweck").fill("Workshop");
  await enterFreeText(dialog.getByRole("combobox", { name: /^Geschäftspartner/ }), "Muster & Partner");
  await expect(dialog.getByRole("button", { name: "Eintragen", exact: true })).toHaveAccessibleDescription(/fehlen 20\s+km/);
  expect(await axeVerstoesse(page, undefined, "dialog[open]")).toEqual([]);
  await eintragen(dialog);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Betriebliche Fahrt eingetragen.")).toBeVisible();
  await fokusAuf(page, neu);
  await expect(anteil(page)).toHaveText("80\u00a0%");
  expect(await axeVerstoesse(page)).toEqual([]);

  // Überschneidung: Der Server lehnt ab, die Eingaben bleiben stehen
  await neu.click();
  dialog = fahrtDialog(page);
  await pickOption(dialog.getByRole("combobox", { name: "Art", exact: true }), "Privatfahrt");
  await dialog.getByLabel("Kilometerstand zu Beginn").fill("10.090");
  await dialog.getByLabel("Kilometerstand am Ende").fill("10.120");
  await eintragen(dialog);
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Kilometerstand am Ende")).toHaveValue("10.120");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();

  await zeile(page, "Ohne Aufzeichnung")
    .getByRole("button", { name: /als privat eintragen$/ })
    .click();
  dialog = fahrtDialog(page);
  await expect(dialog.getByLabel("Kilometerstand am Ende")).toHaveValue("10.020");
  await eintragen(dialog);
  await expect(dialog).toHaveCount(0);
  await expect(zeile(page, "Ohne Aufzeichnung")).toHaveCount(0);
  // Der Knopf an der Lücke ist weg, nach dem Storno auch der an der Fahrt: Der Fokus steht auf der Meldung
  await fokusAuf(page, page.getByRole("status").filter({ hasText: "Privatfahrt eingetragen." }));
  await expect(zeile(page, "Privatfahrt")).toContainText("20\u00a0km");
  await expect(anteil(page)).toHaveText("80\u00a0%");

  const fahrt = zeile(page, "Hauptstraße 1, Musterstadt");
  await fahrt.getByRole("button", { name: /stornieren$/ }).click();
  await faktenZeigen(page, "Datum", "Eintrag", "Kilometerstand");
  await bestaetigen(page, "Stornieren");
  await expect(fahrt.getByText("Storniert", { exact: true })).toBeVisible();
  await expect(fahrt.getByRole("button")).toHaveCount(0);
  await fokusAuf(page, page.getByRole("status").filter({ hasText: "Eintrag storniert." }));
  await expect(anteil(page)).toHaveText("0\u00a0%");

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "CSV", exact: true }).click();
  const datei = await download;
  expect(datei.suggestedFilename()).toMatch(/^Fahrtenbuch-XX-HB-123-.*\.csv$/);
  const csv = readFileSync(await datei.path(), "utf8");
  // Storniert: ohne Kilometer, dafür mit dem Tag des Stornos
  expect(csv).toContain(`Betriebliche Fahrt;Hauptstraße 1, Musterstadt;;Workshop;Muster & Partner;10020;10100;;${HEUTE};nein;${HEUTE};`);
});

test("Fahrtenbuch am Handy: Liste und Dialog ohne waagrechtes Scrollen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await gehe(page, SEITE);
  const passt = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await passt()).toBe(true);
  await page.getByRole("button", { name: "Fahrt eintragen" }).first().click();
  await expect(fahrtDialog(page)).toBeVisible();
  expect(await fahrtDialog(page).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  expect(await axeVerstoesse(page)).toEqual([]);
});
