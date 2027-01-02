import { kategorieName, waehleKategorie } from "./kategorie.ts";
import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { protokollEintragen } from "../src/server/db/test-protokoll.ts";
import { day, YEAR } from "./daten.ts";
import { direktBuchen, erwarteErklaerung, buchungsabruf, erwarteOffen, serverAnhalten, umsatzWaehlen, wegWaehlen } from "./bank-panel.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, dkb, durchlaufSeite, ohneAxeVerstoesse } from "./einrichtung.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { beschreibungFeld, bezahlungFeld, bezahlungWaehlen, kategorieFeld, nettoEintragen, positionHinzufuegen, positionsKarte } from "./beleg-positionen.ts";
import { pickOption } from "./pick-option.ts";
import { gehe, mitServerAufrufen, warteAufSeite } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Bankabgleich mit Steuerzahlung, Darlehen, Direktbuchungen und gelernte Vorschläge; Kontoauszüge als Datei und
 * Sachkonten der Bankkonten stehen in belege-steuern-bankkonten.spec.ts, die IBAN aus der E-Rechnung und die
 * Sammelrechnung eines Zahlungsdienstleisters in belege-steuern-ueberweisungen.spec.ts. Beginnt mit dem Abzug nach
 * Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-bank" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];
/** Seite des Darlehens „Hausbank Investitionskredit“ mit Auszahlung und Rate */
let darlehenSeite = "/darlehen";

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("belege-steuern", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("Steuerzahlung im Bankabgleich: Gewerbesteuerbescheid auf Steuer und Verspätungszuschlag aufteilen, in der EÜR nur nachrichtlich", async () => {
  const bezugsjahr = String(YEAR - 2);
  const csv =
    "﻿" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      dkb(day(0)),
      dkb(day(0)),
      "Gebucht",
      "Max Mustermann",
      "Stadtkasse Regensburg",
      `GewSt ${bezugsjahr} Bescheid`,
      "Ausgang",
      "DE91750500000000123456",
      "-543,00",
      "",
      "",
      "",
    ]
      .map((v) => `"${v}"`)
      .join(";") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "gewerbesteuer.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("link", { name: /Stadtkasse Regensburg/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(panel.getByRole("heading", { name: "Stadtkasse Regensburg" })).toBeVisible();

  // „Buchen“ bleibt bedienbar; ohne Bezugsjahr steht der Fehler am Feld, der Fokus dort, gebucht wird nichts (DESIGN.md, Gesperrte Knöpfe)
  await wegWaehlen(panel, "Direkt buchen");
  await panel.getByLabel("Buchen als").selectOption("steuer");
  await panel.getByLabel("Bezugsjahr").fill("");
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(panel.getByLabel("Bezugsjahr")).toBeFocused();
  await expect(panel.getByLabel("Bezugsjahr")).toHaveAccessibleDescription("Trag das Bezugsjahr vierstellig ein, etwa 2025.");
  await expect(panel.getByText("Zugeordnet")).toHaveCount(0);

  // Eine Zahlung, zwei Teile: die Steuer für ein Vorjahr und der Verspätungszuschlag, beide zur Gewerbesteuer
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  for (const [index, posten, betrag] of [
    [0, "steuer", "-500,00"],
    [1, "verspaetung", "-43,00"],
  ] as const) {
    const row = rows.nth(index);
    // Ziel des Teils: die erste Auswahl der Zeile („Teil 1“, „Teil 2“)
    await row.locator("select").first().selectOption("steuer");
    await row.getByLabel("Steuerart").selectOption("gewst");
    await row.getByLabel("Bezugsjahr").fill(bezugsjahr);
    await row.getByLabel("Teil der Zahlung").selectOption(posten);
    await row.getByLabel("Betrag").fill(betrag);
  }
  await expect(form.getByText("Keine Betriebsausgabe, auch nicht Zinsen und Zuschläge darauf (§ 4 Abs. 5b EStG)").first()).toBeVisible();

  // Ergeben die Teile nicht den Umsatz, steht der fehlende Rest am Betrag des letzten Teils
  await rows.nth(1).getByLabel("Betrag").fill("-40,00");
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  await expect(rows.nth(1).getByLabel("Betrag")).toBeFocused();
  await expect(rows.nth(1).getByLabel("Betrag")).toHaveAccessibleDescription("Zusammen fehlen noch -3,00 €.");
  await rows.nth(1).getByLabel("Betrag").fill("-43,00");
  await expect(rows.nth(1).getByLabel("Betrag")).not.toHaveAttribute("aria-invalid");
  // Jeder Teil ohne Beleg nimmt eine eigene Notiz (#2438)
  await rows.nth(1).getByLabel("Notiz (optional) für Teil 2").fill("Säumnis Vorjahr");
  await mitServerAufrufen(page, () => form.getByRole("button", { name: "Aufteilen und buchen" }).click());
  await expect(panel.getByText(`Steuer: Gewerbesteuer ${bezugsjahr} · Zahlung`)).toBeVisible();
  await expect(panel.getByText(`Steuer: Gewerbesteuer ${bezugsjahr} · Verspätungszuschlag (§ 152 AO) oder Zwangsgeld (§ 329 AO)`)).toBeVisible();
  await expect(panel.getByText("Notiz: Säumnis Vorjahr")).toBeVisible();

  // Keine Betriebsausgabe: die EÜR nennt die Gewerbesteuer nur nachrichtlich
  await go(`/auswertungen?jahr=${YEAR}`);
  const nachrichtlich = page.getByRole("row", { name: /Nachrichtlich: Gewerbesteuer/ });
  await expect(nachrichtlich).toContainText("543,00");
});

test("Darlehen: anlegen, Auszahlung zuordnen, Rate in Tilgung und Zinsen aufteilen, Bestand sinkt um die Tilgung", async () => {
  await go("/darlehen");
  const neu = page.getByRole("form", { name: "Darlehen anlegen" });
  await neu.getByLabel("Name").fill("Hausbank Investitionskredit");
  // Nicht lesbare Restschuld: Meldung am Feld, Fokus dort, nichts angelegt (#1270)
  const restschuld = neu.getByLabel(/Restschuld bei Übernahme/);
  await restschuld.fill("12€50");
  await neu.getByRole("button", { name: "Darlehen anlegen" }).click();
  await expect(neu.getByText("Trag die Restschuld ein, etwa 25.000,00, oder lass das Feld leer.")).toBeVisible();
  await expect(restschuld).toBeFocused();
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toHaveCount(0);
  // Restschuld ohne Stichtag: Meldung am Stichtag statt der Ablehnung durch den Server
  await restschuld.fill("25.000,00");
  await neu.getByRole("button", { name: "Darlehen anlegen" }).click();
  await expect(neu.getByText("Wähle den Stichtag der Restschuld.")).toBeVisible();
  await expect(neu.getByLabel("Stichtag der Restschuld")).toBeFocused();
  await restschuld.fill("");
  await neu.getByRole("button", { name: "Darlehen anlegen" }).click();
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toContainText("0630");

  const csv =
    "﻿" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      [dkb(day(-1)), "Hausbank Regensburg", "Max Mustermann", "Auszahlung Darlehen 4711", "Eingang", "10.000,00"],
      [dkb(day(0)), "Max Mustermann", "Hausbank Regensburg", "Rate Darlehen 4711", "Ausgang", "-1.000,00"],
    ]
      .map(([date, from, to, purpose, type, amount]) =>
        [date, date, "Gebucht", from, to, purpose, type, "DE27750500000000654321", amount, "", "", ""].map((v) => `"${v}"`).join(";"),
      )
      .join("\n") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "darlehen.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  // Auszahlung: ohne Rechnung als Darlehen, erfolgsneutral
  await page
    .getByRole("link", { name: /Auszahlung Darlehen 4711/ })
    .first()
    .click();
  await warteAufSeite(page);
  // Erst weiter, wenn rechts der gewählte Umsatz steht; sonst gehört das Formular noch zum vorigen
  await expect(panel.getByText("Auszahlung Darlehen 4711")).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("darlehen");
  await expect(panel.getByLabel("Teil der Rate")).toHaveValue("auszahlung");
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  // Erst gebucht, dann weiter: waitForLoadState wartet nicht auf die Buchung, ohne sie fehlt der Vorschau der Bestand (#2192).
  // Das Panel springt danach zum nächsten offenen Umsatz; offen bleibt nur die Rate
  await erwarteOffen(page, 1);

  // Liquiditätsvorschau (#1381): Bestand, aber noch keine Rate zugeordnet
  await go("/auswertungen/liquiditaet");
  await expect(page.getByRole("note").filter({ hasText: "Für das Darlehen „Hausbank Investitionskredit“ ist noch keine Rate zugeordnet" })).toBeVisible();
  await go("/bank");

  // Rate: 800 € Tilgung und 200 € Zinsen
  await page
    .getByRole("link", { name: /Rate Darlehen 4711/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Rate Darlehen 4711")).toBeVisible();
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  for (const [index, teil, betrag] of [
    [0, "tilgung", "-800,00"],
    [1, "zins", "-200,00"],
  ] as const) {
    const row = rows.nth(index);
    await row.locator("select").first().selectOption("darlehen");
    await row.getByLabel("Teil der Rate").selectOption(teil);
    await row.getByLabel("Betrag").fill(betrag);
  }
  await mitServerAufrufen(page, () => form.getByRole("button", { name: "Aufteilen und buchen" }).click());
  await expect(panel.getByText("Darlehen: Darlehen Hausbank Investitionskredit · Tilgung")).toBeVisible();
  await expect(panel.getByText("Darlehen: Darlehen Hausbank Investitionskredit · Zinsen")).toBeVisible();

  await go("/darlehen");
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toContainText("9.200,00");
  // Bestand an einem Tag (#325): gestern war ausgezahlt, aber noch nichts getilgt; leer zeigt wieder den heutigen
  const amTag = page.getByRole("form", { name: "Bestand an einem Tag" });
  const gestern = day(-1).split("-").reverse().join(".");
  await amTag.getByLabel("Bestand am (leer = heute)").fill(gestern);
  await amTag.getByRole("button", { name: "Anzeigen" }).click();
  await expect(page.getByRole("columnheader", { name: `Bestand am ${gestern}` })).toBeVisible();
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toContainText("10.000,00");
  await expect(page).toHaveURL(new RegExp(`/darlehen\\?am=${day(-1)}$`));
  // Der Tag bleibt über die Seite des Darlehens und den Link zurück
  await page.getByRole("link", { name: "Hausbank Investitionskredit", exact: true }).click();
  await page.locator(".page-head").getByRole("link", { name: "Darlehen", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: `Bestand am ${gestern}` })).toBeVisible();
  await amTag.getByLabel("Bestand am (leer = heute)").fill("");
  await amTag.getByRole("button", { name: "Anzeigen" }).click();
  await expect(page.getByRole("columnheader", { name: "Bestand", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/darlehen$/);
  // Die Seite des Darlehens nennt die aufgeteilte Rate als eine Zahlung und führt auf ihren Umsatz
  await page.getByRole("link", { name: "Hausbank Investitionskredit", exact: true }).click();
  const heute = day(0).split("-").reverse().join(".");
  const zahlungen = page.getByRole("region", { name: "Zahlungen" });
  await expect(zahlungen.locator(".history-row")).toHaveCount(2);
  darlehenSeite = new URL(page.url()).pathname;
  await expect(zahlungen.locator(".history-row").first()).toContainText(/Tilgung 800,00\s€ · Zinsen 200,00\s€/);
  await zahlungen.getByRole("link", { name: `Rate vom ${heute}` }).click();
  await expect(page.getByRole("complementary", { name: "Zuordnung" }).getByText("Rate Darlehen 4711")).toBeVisible();

  // Die Liquiditätsvorschau schreibt die eine Rate monatlich fort, mit Link zu den Darlehen. Sie steht im nächsten Monat oder,
  // wenn der Termin auf ein Wochenende oder einen Feiertag fällt, im übernächsten (Rate am 31.12.2026, Termin 31.01.2027 ist
  // ein Sonntag, abgebucht am 01.02.): deshalb die ersten drei Zeiträume. Bis zum 19. Februar liegt die Rate im
  // Dezember (daten.ts), dann kann eine überfällige danebenstehen
  await go("/auswertungen/liquiditaet?horizont=12m");
  await expect(page.getByText(/noch keine Rate zugeordnet/)).toHaveCount(0);
  const tabelle = page.getByRole("table", { name: "Liquiditätsvorschau 12 Monate" });
  const rate = page
    .locator(".liq-posten tbody tr")
    .filter({ hasNotText: "Überfällig" })
    .getByRole("link", { name: "Hausbank Investitionskredit, Rate wie zuletzt gezahlt, monatlich angenommen" });
  for (const umschalter of (await tabelle.locator("a[aria-expanded]").all()).slice(0, 3)) {
    await umschalter.click();
    if (await rate.isVisible()) break;
  }
  await expect(rate).toBeVisible();
  await rate.click();
  await expect(page).toHaveURL(/\/darlehen$/);
});

test("Kostenstelle und eigenes Zinskonto als Vorgabe am Darlehen, eigenes Privatkonto und Kostenstelle bei Privat, alles in der Buchung (#3672, #3593, #4523)", async () => {
  await go("/einstellungen?bereich=konten");
  const karte = page.getByRole("region", { name: "Kostenstellen", exact: true });
  const neu = karte.getByRole("form", { name: "Neue Kostenstelle" });
  await neu.getByLabel("Kennung").fill("KREDIT");
  await neu.getByLabel("Name", { exact: true }).fill("Finanzierung");
  await neu.getByRole("button", { name: "Kostenstelle anlegen" }).click();
  await expect(karte.getByText("KOST1 · KREDIT", { exact: true })).toBeVisible();
  const neuesKonto = page.getByRole("form", { name: "Neues Konto" });
  for (const [eltern, nummer, name] of [
    ["Zinsen für langfristige Verbindlichkeiten", "2121", "Zinsen Immobilienfinanzierungsdarlehen"],
    ["Privatentnahmen", "1801", "Haushalt"],
  ] as const) {
    await neuesKonto.getByLabel("Elternkategorie").selectOption({ label: eltern });
    await neuesKonto.getByLabel("Kontonummer").fill(nummer);
    await neuesKonto.getByLabel("Name", { exact: true }).fill(name);
    await neuesKonto.getByRole("button", { name: "Konto anlegen" }).click();
    await expect(page.getByText(`Konto ${nummer} angelegt.`)).toBeVisible();
  }

  await go("/darlehen");
  await page.getByRole("button", { name: "Ändern: Vorgaben von Hausbank Investitionskredit" }).click();
  const dialog = page.getByRole("dialog", { name: "Vorgaben: Hausbank Investitionskredit" });
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ändern: Vorgaben von Hausbank Investitionskredit" })).toBeFocused();
  await page.getByRole("button", { name: "Ändern: Vorgaben von Hausbank Investitionskredit" }).click();
  await pickOption(dialog.getByRole("combobox", { name: "KOST1 (Vorgabe)" }), "KREDIT Finanzierung");
  await dialog.getByLabel("Eigenes Zinskonto").selectOption({ label: "2121 Zinsen Immobilienfinanzierungsdarlehen" });
  // Escape schließt nicht, solange gespeichert wird; sonst sähe niemand einen Fehler
  const server = await serverAnhalten(page, buchungsabruf);
  server.anhalten();
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await server.wartet();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await mitServerAufrufen(page, () => server.freigeben());
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ändern: Vorgaben von Hausbank Investitionskredit" })).toBeFocused();
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toContainText(/KREDIT.*2121 Zinsen Immobilienfinanzierungsdarlehen/);
  await page.getByRole("link", { name: "Hausbank Investitionskredit", exact: true }).click();
  await expect(page.getByRole("region", { name: "Bestand" })).toContainText(
    /Kostenstellen\s*KOST1 KREDIT\s*Eigenes Zinskonto\s*2121 Zinsen Immobilienfinanzierungsdarlehen/,
  );
  // Neben ihrem Begriff bleibt den Werten am Handy wenig Platz: Ein langes Wort bricht um (WCAG 1.4.10)
  const fenster = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize(fenster);

  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      ["Hausbank Regensburg", "Zins Darlehen 4711", "DE27750500000000654321", "-12,00"],
      ["Max Mustermann", "Haushaltsgeld 4711", "", "-30,00"],
    ]
      .map(([an, zweck, iban, betrag]) =>
        [dkb(day(0)), dkb(day(0)), "Gebucht", "Max Mustermann", an, zweck, "Ausgang", iban, betrag, "", "", ""].map((v) => `"${v}"`).join(";"),
      )
      .join("\n") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "zins.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await umsatzWaehlen(page.getByRole("link", { name: /Zins Darlehen 4711/ }).first());
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("darlehen");
  await panel.getByLabel("Teil der Rate").selectOption("zins");
  await expect(panel.getByRole("combobox", { name: "KOST1" })).toHaveText("KREDIT Finanzierung");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await erwarteOffen(page, 1);

  // Das Feld steht nur bei Buchungsarten, zu denen ein eigenes Konto passt
  await umsatzWaehlen(page.getByRole("link", { name: /Haushaltsgeld 4711/ }).first());
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("gebuehren");
  await expect(panel.getByLabel("Eigenes Konto")).toHaveCount(0);
  await panel.getByLabel("Buchen als").selectOption("privat");
  await panel.getByLabel("Eigenes Konto").selectOption({ label: "1801 Haushalt" });
  // Die Kostenstelle ist bei Privatem freiwillig und nicht vorbelegt (#4523)
  await expect(panel.getByRole("combobox", { name: "KOST1" })).toHaveText("Ohne Kostenstelle");
  await pickOption(panel.getByRole("combobox", { name: "KOST1" }), "KREDIT Finanzierung");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText("Privat: Haushalt (1801)")).toBeVisible();
  await erwarteOffen(page, 0);

  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    expect(await sql`select account, debit from journal_lines where kost1 = 'KREDIT' order by account`).toEqual([
      { account: "1801", debit: 30_00 },
      { account: "2121", debit: 12_00 },
    ]);
  } finally {
    await sql.end();
  }
});

test("Beleg: Kategorie und Bezahlung aus früheren Belegen des Lieferanten, mit Begründung, übernehmen auf Klick (#295)", async ({ browser }) => {
  const beleg = async (n: number) => {
    await go("/belege");
    await page
      .locator("input[type=file][multiple]")
      .setInputFiles([{ name: `kiosk-${n}.jpg`, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, `Kiosk am Markt ${n}`) }]);
    await expect(page.getByText(`kiosk-${n}.jpg: abgelegt.`)).toBeVisible();
    await page
      .getByRole("link", { name: new RegExp(`kiosk-${n}\\.jpg`) })
      .first()
      .click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    await warteAufSeite(page);
    await page.getByLabel("Lieferant", { exact: true }).fill("Kiosk am Markt");
    await page.getByLabel("Rechnungsnummer").fill(`Q-${n}`);
    await page.getByLabel("Belegdatum").fill(day(-3));
    await nettoEintragen(page, "10,00");
  };
  // Zwei Belege als Telefon, privat bezahlt
  for (const n of [1, 2]) {
    await beleg(n);
    await waehleKategorie(page.getByLabel("Kategorie"), "telefon");
    await beschreibungFeld(page).fill(`Prepaid ${n}/2026`);
    await bezahlungWaehlen(page, "privat");
    await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
    await mitServerAufrufen(page, () => bestaetigen(page, "Buchen"));
    await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeVisible();
  }
  // Der dritte: Hinweise mit Anzahl und Tag der letzten Buchung, gewählt wird erst mit „übernehmen“
  // Seine zweite Position heißt wie die früheren, bis auf den Monat (#3636)
  await beleg(3);
  await nettoEintragen(page, "6,00");
  await positionHinzufuegen(page);
  await beschreibungFeld(page, 2).fill("PREPAID 3/2026");
  await nettoEintragen(page, "4,00", 2);
  await mitServerAufrufen(page, () => page.locator(".page-head").getByRole("button", { name: "Speichern" }).click());
  const heute = new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });
  const kategorie = positionsKarte(page);
  await expect(kategorie).toContainText(new RegExp(`Bisher 2× als Telefon \\([0-9]{4}\\) gebucht, zuletzt am ${heute.replaceAll(".", "[.]")}`));
  const bezahlung = page.locator(".beleg-bezahlung");
  await expect(bezahlung).toContainText(`Bisher 2× privat bezahlt, zuletzt am ${heute}`);
  await expect(bezahlungFeld(page)).toHaveText("Über das Geschäftskonto");
  await bezahlung.getByRole("button", { name: "übernehmen" }).click();
  await expect(bezahlungFeld(page)).toHaveText("Privat bezahlt (Privateinlage)");
  await expect(bezahlung.getByRole("button", { name: "übernehmen" })).toBeHidden();
  await kategorie.getByRole("button", { name: "für Positionen ohne Kategorie übernehmen" }).click();
  await expect(kategorieFeld(page)).toHaveValue(kategorieName("telefon"));
  // Die zweite Position hat ihren eigenen Vorschlag mit eigener Begründung
  await expect(kategorieFeld(page, 2)).toHaveValue("");
  await expect(kategorie).toContainText(
    new RegExp(`Gleiche Beschreibung bisher 2× als Telefon \\([0-9]{4}\\) gebucht, zuletzt am ${heute.replaceAll(".", "[.]")}`),
  );
  const eigener = kategorie.getByRole("button", { name: "übernehmen für Position 2" });
  await eigener.click();
  await expect(kategorieFeld(page, 2)).toHaveValue(kategorieName("telefon"));
  await expect(eigener).toBeHidden();
  // Nichts ist gebucht, bis bestätigt wird
  await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeHidden();
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await mitServerAufrufen(page, () => bestaetigen(page, "Buchen"));
  await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeVisible();
});

test("Direkt buchen auf eine Kategorie: Zahlung eines Privatkunden mit 19 %, Ausgabe ohne Vorsteuer (#324)", async () => {
  const zeile = (name: string, zweck: string, betrag: string) =>
    [dkb(day(0)), dkb(day(0)), "Gebucht", betrag.startsWith("-") ? "Max Mustermann" : name, betrag.startsWith("-") ? name : "Max Mustermann", zweck]
      .concat([betrag.startsWith("-") ? "Ausgang" : "Eingang", "", betrag, "", "", ""])
      .map((v) => `"${v}"`)
      .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile("Erika Beispiel", "Reparatur Notebook", "119,00")}\n${zeile("Kiosk am Markt", "Prepaid-Aufladung", "-35,70")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "direkt.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  // Eingang: Erlöse mit 19 %, Netto und Steuer werden angezeigt
  await page
    .getByRole("link", { name: /Erika Beispiel/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByRole("heading", { name: "Erika Beispiel" })).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await expect(panel.getByRole("combobox", { name: "Kategorie", exact: true })).toHaveValue(kategorieName("erloese"));
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toHaveValue("1900");
  await expect(panel.getByText("100,00 € netto, 19,00 € Umsatzsteuer")).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());

  // Ausgang: Telefon, brutto ohne Vorsteuer; einen Steuersatz gibt es dort nicht
  await page
    .getByRole("link", { name: /Kiosk am Markt/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByRole("heading", { name: "Kiosk am Markt" })).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "telefon");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toBeHidden();
  await expect(panel.getByText(/ohne Vorsteuer/)).toBeVisible();
  await panel.getByLabel("Notiz (optional)").fill("Prepaid fürs Diensthandy");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeVisible();
  // Unter „Zugeordnet“ lässt sich die Notiz ändern und wieder entfernen (#2438)
  await expect(panel.getByText("Notiz: Prepaid fürs Diensthandy")).toBeVisible();
  await panel.getByRole("button", { name: "Notiz ändern" }).click();
  await expect(panel.getByLabel("Notiz", { exact: true })).toBeFocused();
  await panel.getByLabel("Notiz", { exact: true }).fill("Guthaben Diensthandy");
  // Die neuen Details kommen nach dem Speichern verzögert: So lange ist das Panel gesperrt, der Fokus kommt danach
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().method() === "GET") await new Promise((weiter) => setTimeout(weiter, 1_000));
    await route.continue();
  });
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Notiz speichern" }).click());
  await expect(panel.getByText("Notiz: Guthaben Diensthandy")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Notiz ändern" })).toBeFocused();
  await page.unroute("**/_serverFn/**");
  await panel.getByRole("button", { name: "Notiz ändern" }).click();
  await panel.getByLabel("Notiz", { exact: true }).fill("");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Notiz speichern" }).click());
  await expect(panel.getByRole("button", { name: "Notiz hinzufügen" })).toBeVisible();

  // In der Voranmeldung des Monats als Direktbuchung unter Kz 81, verlinkt auf den Bankumsatz mit seiner Zuordnung
  await go(`/umsatzsteuer/${day(0).slice(0, 7)}`);
  await page
    .getByRole("button", { name: /Direktbuchung/ })
    .first()
    .click();
  await page.getByRole("link", { name: "Direkt gebucht · Erika Beispiel" }).click();
  await page.waitForURL(/\/bank\?/);
  await warteAufSeite(page);
  await expect(panel.getByText("Direkt: Erlöse 19 %")).toBeVisible();
});

test("Von der Zuordnung zur Buchung im Journal und über die Herkunft „Bank“ zurück zum Umsatz (#1855)", async () => {
  // Gewählt ist noch die Zahlung von Erika Beispiel aus dem Test davor
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(panel.getByText("Direkt: Erlöse 19 %")).toBeVisible();
  await panel.getByRole("link", { name: /^Buchung vom / }).click();
  await page.waitForURL(/\/buchungen\?.*#buchung-/);
  const zeile = page.locator('tr[aria-current="true"]');
  await expect(zeile).toContainText("Erika Beispiel");
  await expect(zeile).toBeFocused();
  // Bisher führte die Herkunft nur auf die Seite Bank; jetzt öffnet sie genau diesen Umsatz
  await zeile.getByRole("link", { name: "Bank", exact: true }).click();
  await page.waitForURL(/\/bank\?.*umsatz=/);
  await warteAufSeite(page);
  await expect(panel.getByRole("heading", { name: "Erika Beispiel" })).toBeVisible();
  await expect(panel.getByText("Direkt: Erlöse 19 %")).toBeVisible();
});

test("Direkt buchen als nicht steuerbare Einnahme: ohne Steuersatz, auch nach Wechsel von Erlöse 19 % (#1131)", async () => {
  const zeile = (name: string, zweck: string, betrag: string) =>
    [dkb(day(0)), dkb(day(0)), "Gebucht", betrag.startsWith("-") ? "Max Mustermann" : name, betrag.startsWith("-") ? name : "Max Mustermann", zweck]
      .concat([betrag.startsWith("-") ? "Ausgang" : "Eingang", "", betrag, "", "", ""])
      .map((v) => `"${v}"`)
      .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile("Versandlager GmbH", "Erstattung verlorene Ware", "12,50")}\n${zeile("Versandlager GmbH", "Rückforderung Erstattung", "-4,20")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "schadenersatz.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  await page
    .getByRole("link", { name: /Erstattung verlorene Ware/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Erstattung verlorene Ware")).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  // Vorbelegt bleibt Erlöse 19 %; der Wechsel setzt den Satz zurück, ein Steuersatz-Feld gibt es dann nicht
  await expect(panel.getByRole("combobox", { name: "Kategorie", exact: true })).toHaveValue(kategorieName("erloese"));
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toHaveValue("1900");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "nichtSteuerbar");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toBeHidden();
  await expect(panel.getByText("Gebucht als Einnahme ohne Umsatzsteuer, nicht in der Voranmeldung.", { exact: false })).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());

  // Danach steht die Rückforderung im Panel: Ausgang, vorbelegt als Ausgabe; ebenfalls nicht steuerbar, mindert die Einnahme
  await expect(panel.getByText("Rückforderung Erstattung")).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "nichtSteuerbar");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toBeHidden();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText("Direkt: Nicht steuerbare Einnahme")).toBeVisible();
});

test("Steuerfreie Erlöse mit Befreiungsvorschrift und Leistungsdatum direkt buchen (#1216)", async () => {
  const zahlungstag = day(0);
  const leistungstag = day(-1);
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${dkb(zahlungstag)}";"${dkb(zahlungstag)}";"Gebucht";"Erika Beispiel";"Max Mustermann";"Heilbehandlung Praxis 1216";"Eingang";"";"150,00";"";"";""\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "heilbehandlung.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  const umsatz = page.getByRole("region", { name: "Umsätze", exact: true }).getByRole("link", { name: /Heilbehandlung Praxis 1216/ });
  await umsatz.click();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  await gehe(page, page.url());

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "steuerfrei");
  await expect(panel.getByRole("combobox", { name: "Steuersatz" })).toHaveCount(0);

  const befreien = panel.getByLabel("Befreiungsvorschrift (§ 4 Nr.)", { exact: true });
  const buchstabe = panel.getByLabel("Buchstabe (falls vorhanden)");
  const leistungsdatum = panel.getByLabel("Leistungsdatum", { exact: true });
  const buchen = panel.getByRole("button", { name: "Buchen", exact: true });
  await buchen.click();
  await expect(befreien).toBeFocused();
  await befreien.fill("8");
  await buchstabe.fill("a");
  await buchen.click();
  await expect(leistungsdatum).toBeFocused();
  await leistungsdatum.fill(leistungstag);
  await buchen.click();
  const hilfsumsatz = panel.getByLabel("Hilfsumsatz (§ 19 Abs. 2 UStG)", { exact: true });
  await expect(hilfsumsatz).toBeFocused();
  await expect(hilfsumsatz).toHaveAttribute("aria-invalid", "true");
  await hilfsumsatz.click();
  await panel.getByRole("option", { name: "Nein", exact: true }).click();
  await befreien.fill("14");
  const vorschlag = panel.getByRole("table", { name: "Buchungsvorschlag" });
  await expect(vorschlag.getByRole("row")).toHaveCount(2);
  await expect(vorschlag).toContainText(/8100|4100/);
  await expect(vorschlag).toContainText("150,00");
  const vollzahlung = panel.getByRole("checkbox", { name: "Mit diesem Betrag vollständig bezahlt" });
  await buchen.click();
  await expect(vollzahlung).toBeFocused();
  await vollzahlung.check();
  const betrag = panel.getByLabel("Betrag", { exact: true });
  await betrag.fill("75,00");
  await expect(vollzahlung).not.toBeChecked();
  await buchen.click();
  await expect(vollzahlung).toBeFocused();
  await betrag.fill("150,00");
  await vollzahlung.check();
  await mitServerAufrufen(page, () => buchen.click());
  await gehe(page, "/bank?filter=alle");
  await umsatz.click();
  await expect(panel.getByText(/Steuerfreie Erlöse \(§ 4 Nr\. 14 a\).*Leistung am/)).toBeVisible();
  const pdf = Buffer.from("%PDF-1.4\nAbrechnung\n%%EOF");
  await panel.locator('input[type=file][aria-label="Externer Beleg"]').setInputFiles({ name: "Abrechnung.pdf", mimeType: "application/pdf", buffer: pdf });
  const beleg = panel.getByRole("link", { name: "Abrechnung.pdf" });
  await expect(beleg).toBeVisible();
  const adresse = new URL((await beleg.getAttribute("href"))!, page.url()).href;
  expect((await fetch(adresse)).status).toBe(401); // ohne die Sitzung der Seite
  const antwort = await page.request.get(adresse);
  expect(antwort.headers()["content-type"]).toBe("application/pdf");
  expect(await antwort.body()).toEqual(pdf);
});

test("Vorschlag aus früheren Direktbuchungen: Kategorie vorbelegt, mit Begründung, gebucht erst auf Klick (#295)", async () => {
  // „Kiosk am Markt“ ist aus dem Test davor einmal als Telefon gebucht; zwei weitere Aufladungen kommen dazu
  const zeile = (datum: string, zweck: string, betrag: string) =>
    [datum, datum, "Gebucht", "Max Mustermann", "Kiosk am Markt", zweck, "Ausgang", "", betrag, "", "", ""].map((v) => `"${v}"`).join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile(dkb(day(0)), "Prepaid-Aufladung Mai", "-15,00")}\n${zeile(dkb(day(1)), "Prepaid-Aufladung Juli", "-20,00")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "kiosk.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  // Erst ein Telefon-Umsatz: noch kein Vorschlag (nur eine frühere Zuordnung), also von Hand
  await page
    .getByRole("link", { name: /Prepaid-Aufladung Mai/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Prepaid-Aufladung Mai")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Erklärung zu Vorschlag" })).toHaveCount(0);
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "telefon");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());

  // Danach: zweimal so gebucht, die Liste zeigt „Vorschlag“, rechts Begründung und vorbelegte Felder
  await expect(page.getByRole("link", { name: /Prepaid-Aufladung Juli/ }).first()).toContainText("Vorschlag");
  await page
    .getByRole("link", { name: /Prepaid-Aufladung Juli/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Prepaid-Aufladung Juli")).toBeVisible();
  await expect(panel.getByLabel("Rechnung, Beleg oder Voranmeldung")).toBeVisible();
  await expect(panel.getByLabel("Buchen als")).toHaveCount(0);
  await wegWaehlen(panel, "Direkt buchen");
  await expect(panel.getByText(/Ausgabe: Telefon \([0-9]{4}\)/)).toBeVisible();
  await erwarteErklaerung(panel, `2 von 2 Umsätzen von dieser Gegenpartei so gebucht, zuletzt am ${day(0).split("-").reverse().join(".")}`);
  await expect(panel.getByLabel("Buchen als")).toHaveValue("kategorie");
  await expect(panel.getByRole("combobox", { name: "Kategorie", exact: true })).toHaveValue(kategorieName("telefon"));
  // Nichts ist gebucht, bis bestätigt wird
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeHidden();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  // Danach springt die Auswahl zum nächsten offenen Umsatz; unter „Alle“ steht der gebuchte mit seiner Zuordnung
  await go("/bank?filter=alle");
  await page
    .getByRole("link", { name: /Prepaid-Aufladung Juli/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Prepaid-Aufladung Juli")).toBeVisible();
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeVisible();
});

test("Gelernte Erlöse als Kleinunternehmer, § 19 inzwischen aufgegeben: das Formular zeigt, was gebucht wird (#295)", async () => {
  // Drei Zahlungen eines Privatkunden im Vormonat, als noch die Kleinunternehmerregelung galt
  const datum = day(-40);
  const zeile = (zweck: string, betrag: string) =>
    [dkb(datum), dkb(datum), "Gebucht", "Paula Privat", "Max Mustermann", zweck, "Eingang", "DE02100100100006820199", betrag, "", "", ""]
      .map((v) => `"${v}"`)
      .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile("Fenster putzen 1", "100,00")}\n${zeile("Fenster putzen 2", "200,00")}\n${zeile("Fenster putzen 3", "300,00")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "paula.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/3 neue Umsätze/)).toBeVisible({ timeout: 30_000 });

  // Stand im Änderungsprotokoll: im Vormonat Kleinunternehmer, heute nicht mehr (Ausschalten geht jederzeit).
  // Zwei Zahlungen von damals als Erlöse ohne Steuer zugeordnet.
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await protokollEintragen(
      sql,
      [
        { at: `${datum}T12:00:00Z`, tableName: "company", rowId: "1", action: "UPDATE", newValue: { kleinunternehmer: true } },
        { at: new Date().toISOString(), tableName: "company", rowId: "1", action: "UPDATE", newValue: { kleinunternehmer: false } },
      ],
      "e2e",
    );
    for (const zweck of ["Fenster putzen 1", "Fenster putzen 2"]) {
      await sql`insert into allocations (transaction_id, kind, amount, category, tax_rate)
        select id, 'kategorie', amount, 'erloese', 0 from bank_transactions where purpose = ${zweck}`;
    }
  } finally {
    await sql.end();
  }

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await go("/bank");
  await page
    .getByRole("link", { name: /Fenster putzen 3/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Fenster putzen 3")).toBeVisible();
  await wegWaehlen(panel, "Direkt buchen");
  // Vorgeschlagen und vorbelegt sind Erlöse ohne Steuer; das Formular darf nicht „19 %“ zeigen
  await expect(panel.getByText("Einnahme: Erlöse (Kleinunternehmer)")).toBeVisible();
  await expect(panel.getByLabel("Buchen als")).toHaveValue("kategorie");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).not.toHaveValue("1900");
  await expect(panel.getByText("Als Kleinunternehmer ohne Umsatzsteuer (§ 19 UStG).")).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  // Gebucht wie angezeigt: ohne Steuer, wie am Tag der Zahlung
  await go("/bank?filter=alle");
  await page
    .getByRole("link", { name: /Fenster putzen 3/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Fenster putzen 3")).toBeVisible();
  await expect(panel.getByText("Direkt: Erlöse (Kleinunternehmer)")).toBeVisible();
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/darlehen", `/darlehen?am=${day(-1)}`, darlehenSeite, "/bank"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
