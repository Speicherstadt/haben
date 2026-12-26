import { expect, type Locator, type Page, test } from "@playwright/test";
import { currentDay, SESSION, YEAR } from "./daten.ts";
import { axeVerstoesse } from "./einrichtung.ts";
import { HANDY } from "./kopfzeile.ts";
import { pickOption } from "./pick-option.ts";
import { gehe, mitServerAufrufen } from "./warten.ts";

/*
 * Auswertungen › Planung (#1611): aus dem Vorschlag einen Plan für das nächste Jahr anlegen, ansehen, am Handy lesen und wieder
 * löschen. Andere Dateien buchen und legen nebenher Vorlagen an, deshalb stehen hier nur Beträge des Dauerbelegs Miete und einer
 * eigenen Buchung, die danach storniert ist; gerechnet wird in packages/core/src/bwa-plan*.test.ts und auswertungen/plan-*.test.ts.
 */

test.use({ storageState: SESSION });
test.describe.configure({ mode: "serial" });

const JAHR = YEAR + 1;
const plan = (page: Page, titel: "Plan" | "Vorschlag") => page.getByRole("table", { name: `${titel} ${JAHR}` });

async function loeschen(page: Page) {
  await page.getByRole("button", { name: "Plan löschen" }).click();
  const frage = page.getByRole("dialog", { name: `Plan ${JAHR} löschen?` });
  await mitServerAufrufen(page, () => frage.getByRole("button", { name: "Plan löschen" }).click());
}

test("Planung: Vorschlag ansehen, anlegen, nach dem Neuladen da, löschen", async ({ page }) => {
  await gehe(page, "/auswertungen");
  await page.locator(".page-head").getByRole("link", { name: "Planung" }).click();
  await expect(page).toHaveURL(/\/auswertungen\/planung$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Planung ${YEAR}`);

  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  await plan(page, "Vorschlag").getByRole("link", { name: "Raumkosten" }).click();
  const details = page.getByRole("region", { name: `Raumkosten · ${JAHR}` });
  // 500 € netto im Monat aus dem Grundbestand: Der Regler ändert daran nichts
  const miete = details.getByRole("row", { name: /Büromiete Hafenstraße/ });
  await expect(miete).toContainText("6.000,00 €");
  await page.getByLabel("Veränderung in %").fill("10");
  await mitServerAufrufen(page, () => page.getByLabel("Veränderung in %").press("Enter"));
  await expect(page).toHaveURL(/regler=1000/);
  await expect(miete).toContainText("6.000,00 €");

  await mitServerAufrufen(page, () => pickOption(page.getByRole("combobox", { name: "Verteilung auf die Monate", exact: true }), "Gleichmäßig"));
  await expect(page).toHaveURL(/verteilung=gleichmaessig/);

  await mitServerAufrufen(page, () => page.getByRole("button", { name: "Plan anlegen" }).click());
  await expect(page.getByRole("status").filter({ hasText: `Plan ${JAHR} angelegt.` })).toBeFocused();
  try {
    await expect(page.getByText(/^Angelegt aus Buchungen vom .*, Veränderung 10 %, gleichmäßig verteilt\.$/)).toBeVisible();
    await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
    await expect(page.getByRole("button", { name: "Plan anlegen" })).toHaveCount(0);
    await expect(plan(page, "Plan").getByRole("rowheader", { name: /Raumkosten/ })).toContainText("Dauerbelege");
  } finally {
    await loeschen(page);
  }
  await expect(page.getByRole("status").filter({ hasText: `Plan ${JAHR} gelöscht.` })).toBeFocused();
  await expect(page.getByRole("button", { name: "Plan anlegen" })).toBeVisible();
});

const BUCHUNG = "Kursdifferenz für die Planung";

/** Kursverlust und -gewinn im letzten vollen Monat, für den Plan betriebsfremd; zusammen null, damit kein Ergebnis in anderen Dateien davon abhängt */
async function betriebsfremdesBuchen(page: Page) {
  const [jahr, monat] = currentDay().split("-").map(Number) as [number, number];
  await gehe(page, "/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Datum").fill(new Date(Date.UTC(jahr, monat - 2, 15)).toISOString().slice(0, 10));
  await form.getByLabel("Buchungstext").fill(BUCHUNG);
  await form.getByLabel("Konto Zeile 1").fill("2150");
  await form.getByLabel("Soll Zeile 1").fill("120,00");
  await form.getByLabel("Konto Zeile 2").fill("2660");
  await form.getByLabel("Haben Zeile 2").fill("120,00");
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(page.getByRole("row", { name: new RegExp(BUCHUNG) })).toBeVisible();
  return page.url();
}

test("Planung: Einmaliges übernehmen und wieder ausnehmen, im Vorschlag über das Neuladen hinweg und am gespeicherten Plan", async ({ page }) => {
  const buchung = await betriebsfremdesBuchen(page);
  const nichtEingeplant = page.getByRole("table", { name: "Nicht eingeplant" });
  const posten = nichtEingeplant.getByRole("row", { name: /^Zinsen und sonstige Aufwendungen/ });
  const uebernehmen = page.getByRole("button", { name: "Zinsen und sonstige Aufwendungen übernehmen" });
  const nichtEinplanen = page.getByRole("button", { name: "Sonstiger neutraler Aufwand nicht einplanen" });
  const meldung = (text: string) => page.getByRole("status").filter({ hasText: text });
  const zeile = (titel: "Plan" | "Vorschlag") => plan(page, titel).getByRole("row", { name: /^Zinsen und sonstige Aufwendungen/ });
  try {
    await gehe(page, `/auswertungen/planung?jahr=${JAHR}&zeile=sonstigeAufwendungen`);
    await expect(posten).toContainText("Betriebs- oder periodenfremd");
    await expect(posten).toContainText("120,00 €");
    await expect(zeile("Vorschlag")).toHaveCount(0);

    await uebernehmen.click();
    await expect(meldung("zählt im Vorschlag jetzt mit.")).toBeFocused();
    await page.reload();
    await expect(zeile("Vorschlag")).toContainText("120,00 €");
    await expect(uebernehmen).toHaveCount(0);

    // Am Handy steht der Knopf ganz in der Karte, nicht hinter dem Rand der Tabelle
    const desktop = page.viewportSize()!;
    await page.setViewportSize(HANDY);
    const breite = async (el: Locator) => (await el.boundingBox())!.width;
    const details = page.getByRole("region", { name: `Zinsen und sonstige Aufwendungen · ${JAHR}` });
    const [zeileBreit, karteBreit] = [await breite(details.getByRole("row").filter({ has: nichtEinplanen })), await breite(details.getByRole("heading"))];
    await page.setViewportSize(desktop);
    expect(zeileBreit).toBeCloseTo(karteBreit, 0);

    await nichtEinplanen.click();
    await expect(meldung("zählt im Vorschlag nicht mehr.")).toBeFocused();
    await expect(posten).toBeVisible();
    await expect(page).not.toHaveURL(/uebernommen=/);

    // Nur die Adresse ändert sich, der Server rechnet nicht neu
    await uebernehmen.click();
    await expect(zeile("Vorschlag")).toBeVisible();
    await mitServerAufrufen(page, () => page.getByRole("button", { name: "Plan anlegen" }).click());
    await expect(meldung(`Plan ${JAHR} angelegt.`)).toBeFocused();
    try {
      await expect(zeile("Plan")).toContainText("120,00 €");
      // Der Knopf steht am Ende der Zeile, hinter dem Betrag
      await expect(page.getByRole("table", { name: "Woraus Zinsen und sonstige Aufwendungen besteht" }).locator("tbody td").last()).toContainText(
        "Nicht einplanen",
      );
      await mitServerAufrufen(page, () => nichtEinplanen.click());
      await expect(meldung("zählt im Plan nicht mehr.")).toBeFocused();
      await page.reload();
      await expect(posten).toContainText("Von Hand ausgenommen");
      await expect(zeile("Plan")).toHaveCount(0);
      await mitServerAufrufen(page, () => uebernehmen.click());
      await expect(meldung("zählt im Plan jetzt mit.")).toBeFocused();
      await expect(zeile("Plan")).toContainText("120,00 €");
    } finally {
      await loeschen(page);
    }
  } finally {
    await gehe(page, buchung);
    await page
      .getByRole("row", { name: new RegExp(BUCHUNG) })
      .getByRole("button", { name: "Buchungszeilen anzeigen" })
      .click();
    await page.getByRole("button", { name: `${BUCHUNG} stornieren` }).click();
    await mitServerAufrufen(page, () => page.getByRole("dialog").getByRole("button", { name: "Stornieren" }).click());
  }
});

test("Planung: Eine Veränderung direkt vor dem Klick wird erst gerechnet, nicht mit dem alten Stand gespeichert", async ({ page }) => {
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  await page.getByLabel("Veränderung in %").fill("50");
  await page.getByRole("button", { name: "Plan anlegen" }).click();
  await expect(page.getByText(/^Noch nicht angelegt/)).toBeVisible();
  await expect(page).toHaveURL(/regler=5000/);
  await expect(page.getByRole("button", { name: "Plan löschen" })).toHaveCount(0);
});

test("Planung: Der Klick auf „Plan anlegen“ zählt auch, wenn darüber noch die Meldung vom letzten steht", async ({ page }) => {
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  const feld = page.getByLabel("Veränderung in %");
  for (const [prozent, regler] of [
    ["50", "5000"],
    ["40", "4000"],
  ] as const) {
    await feld.fill(prozent);
    await page.getByRole("button", { name: "Plan anlegen" }).click();
    await expect(page).toHaveURL(new RegExp(`regler=${regler}`));
    await expect(page.getByText(/^Noch nicht angelegt/)).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Plan löschen" })).toHaveCount(0);
});

test("Planung: ungültige Veränderung meldet das Feld, der Vorschlag bleibt", async ({ page }) => {
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  const feld = page.getByLabel("Veränderung in %");
  await feld.fill("-120");
  await feld.press("Enter");
  await expect(page.getByText("Trag Prozent von −100 bis 1000 ein, etwa 5 oder −10.")).toBeVisible();
  await expect(feld).toHaveAttribute("aria-invalid", "true");
  await expect(page).not.toHaveURL(/regler=/);

  // Direkt aus dem Feld auf „Plan anlegen“: Der Fokus geht zurück ins Feld, und die Vorgaben haben sich nicht geändert
  await feld.fill("-120");
  await page.getByRole("button", { name: "Plan anlegen" }).click();
  await expect(feld).toBeFocused();
  await expect(feld).toHaveAccessibleDescription(/^Trag Prozent von −100 bis 1000 ein/);
  await expect(page.getByText(/^Noch nicht angelegt/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Plan löschen" })).toHaveCount(0);
});

for (const modus of ["hell", "dunkel"] as const)
  test(`Planung am Handy (${modus}): Monate stehen in der geöffneten Zeile, nichts ragt hinaus`, async ({ page }) => {
    await page.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
    await page.setViewportSize(HANDY);
    await gehe(page, `/auswertungen/planung?jahr=${JAHR}&zeile=raum`);
    await expect(plan(page, "Vorschlag").getByRole("columnheader", { name: "Januar" })).toHaveCount(0);
    const monate = page.getByRole("table", { name: "Je Monat" });
    await expect(monate.getByRole("rowheader")).toHaveCount(12);
    // Die Zeilen füllen die Karte, nicht nur die Box um die Tabelle: Sie ist auch dann breit, wenn die Zeilen schmal bleiben
    const breite = async (el: Locator) => (await el.boundingBox())!.width;
    const karte = await breite(page.getByRole("region", { name: `Raumkosten · ${JAHR}` }).locator("h2"));
    for (const name of ["Je Monat", "Woraus Raumkosten besteht"])
      expect(await breite(page.getByRole("table", { name }).locator("tbody tr").first()), name).toBeCloseTo(karte, 0);
    // Auch das Ergebnis hat seine Monate, die Spalten dafür fehlen am Handy
    await plan(page, "Vorschlag").getByRole("link", { name: "Ergebnis ohne Umsatzsteuer" }).click();
    await expect(page.getByRole("region", { name: `Ergebnis ohne Umsatzsteuer · ${JAHR}` }).getByRole("rowheader")).toHaveCount(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await axeVerstoesse(page)).toEqual([]);
  });

for (const [name, groesse] of [
  ["Desktop", { width: 1440, height: 900 }],
  ["Handy", HANDY],
] as const)
  test(`Planung (${name}): Eine frisch getippte ungültige Veränderung führt beim ersten Klick auf „Plan anlegen“ ins Feld`, async ({ page }) => {
    await page.setViewportSize(groesse);
    await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
    const feld = page.getByLabel("Veränderung in %");
    await feld.fill("-120");
    // Schon das Drücken verlässt das Feld: Erscheint dabei der Fehler, rückt der Knopf vor dem Loslassen weg und bekommt keinen Klick
    await page.getByRole("button", { name: "Plan anlegen" }).click();
    await expect(feld).toHaveAttribute("aria-invalid", "true");
    await expect(feld).toBeFocused();
  });
