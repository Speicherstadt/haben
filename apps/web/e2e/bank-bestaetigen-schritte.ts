import { expect, type Page } from "@playwright/test";
import { umsatzWaehlen } from "./bank-panel.ts";
import { gehe } from "./warten.ts";

/* Daten und Schritte zu bank-bestaetigen.spec.ts; die Umgebung (Datenbank, Schlüssel) setzt der Test, bevor er sie aufruft */

/** Datum, Gegenpartei, Verwendungszweck und Betrag eines Eingangs */
export type DkbZeile = [datum: string, name: string, zweck: string, betrag: string];

export function dkbCsv(rows: readonly DkbZeile[]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const body = rows
    .map(([date, name, purpose, amount]) =>
      [date, date, "Gebucht", name, "Mustermann IT", purpose, "Eingang", "", amount, "", "", ""].map((c) => `"${c}"`).join(";"),
    )
    .join("\n");
  return { bytes: new TextEncoder().encode(`﻿${header}${columns}${body}\n`), filename: "auszug.csv" };
}

/** Ein Übertrag vom Konto der Datei auf ein zweites, neues Konto: Ausgang dort, Eingang hier, jeweils mit dem anderen Konto als Gegenkonto */
export async function uebertragAnlegen(actor: string) {
  const bank = await import("../src/server/modules/bank/index.ts");
  const csv = (kontoIban: string, zeile: string[]) => {
    const header = `"Girokonto";"${kontoIban}"\n""\n`;
    const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    return { bytes: new TextEncoder().encode(`﻿${header}${columns}${zeile.map((c) => `"${c}"`).join(";")}\n`), filename: "uebertrag.csv" };
  };
  const zweck = "Uebertrag Ruecklage";
  await bank.importStatement(
    actor,
    csv("DE12 1203 0000 1234 5678 90", [
      "20.10.26",
      "20.10.26",
      "Gebucht",
      "Mustermann IT",
      "Ruecklagenkonto",
      zweck,
      "Ausgang",
      "DE02120300000000202051",
      "-600,00",
      "",
      "",
      "",
    ]),
    null,
  );
  await bank.importStatement(
    actor,
    csv("DE02 1203 0000 0000 2020 51", [
      "21.10.26",
      "21.10.26",
      "Gebucht",
      "Mustermann IT",
      "Mustermann IT",
      zweck,
      "Eingang",
      "DE12120300001234567890",
      "600,00",
      "",
      "",
      "",
    ]),
    null,
  );
}

/**
 * Bestätigen je Zeile (#1631): der Knopf am Ende der Zeile und Enter auf dem gewählten Umsatz mit Fokus. Erika Beispiel hat
 * schon gebuchte Eingänge auf „Erlöse 19 %“, daraus lernt Haben den Vorschlag für die vier neuen.
 */
export async function zeileBestaetigen(page: Page, actor: string) {
  const bank = await import("../src/server/modules/bank/index.ts");
  const zeilen: DkbZeile[] = [
    ["12.10.26", "Erika Beispiel", "Wartung eins", "119,00"],
    ["11.10.26", "Erika Beispiel", "Wartung zwei", "119,00"],
    ["10.10.26", "Erika Beispiel", "Wartung drei", "119,00"],
    ["09.10.26", "Erika Beispiel", "Wartung vier", "119,00"],
  ];
  await bank.importStatement(actor, dkbCsv(zeilen), null);
  await gehe(page, "/bank?filter=alle");
  const zeile = (zweck: string) => page.locator(".tx-wrap").filter({ hasText: zweck });
  const link = (zweck: string) => zeile(zweck).getByRole("link");
  const knopf = (zweck: string) => zeile(zweck).getByRole("button", { name: "Bestätigen: Erika Beispiel, Erlöse 19 %", exact: true });
  const gebucht = page.getByText("Ein Umsatz bestätigt und gebucht.");

  // Der Knopf steht nur bei einem bestätigbaren Vorschlag; am Handy bleibt neben ihm Platz für die Gegenpartei
  await expect(knopf("Wartung eins")).toBeVisible();
  await expect(zeile("Etwas anderes").getByRole("button")).toHaveCount(0);
  const breite = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await zeile("Wartung eins")
      .locator(".tx-name")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (breite) await page.setViewportSize(breite);

  // Klick bucht nur diesen Umsatz: Die Markierung eines anderen bleibt, der Fokus geht zum nächsten Vorschlag
  await umsatzWaehlen(link("Wartung eins"));
  await zeile("Wartung vier").getByRole("checkbox").check();
  await knopf("Wartung eins").click();
  await expect(gebucht).toBeVisible();
  await expect(zeile("Wartung eins")).toContainText("Zugeordnet");
  await expect(knopf("Wartung eins")).toHaveCount(0);
  await expect(zeile("Wartung vier").getByRole("checkbox")).toBeChecked();
  await expect(zeile("Wartung zwei")).not.toContainText("Zugeordnet");
  await expect(link("Wartung zwei")).toBeFocused();

  // Das erste Enter wählt den Umsatz, gehalten bucht es nichts; erst das zweite bestätigt
  await page.keyboard.down("Enter");
  await expect(link("Wartung zwei")).toContainClass("selected");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(knopf("Wartung zwei")).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(zeile("Wartung zwei")).toContainText("Zugeordnet");
  await expect(link("Wartung drei")).toBeFocused();

  // J wählt und nimmt den Fokus mit, ein Enter genügt dann
  await page.keyboard.press("j");
  await expect(link("Wartung drei")).toContainClass("selected");
  await expect(link("Wartung drei")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(zeile("Wartung drei")).toContainText("Zugeordnet");
  await expect(link("Wartung vier")).toBeFocused();

  // Nach dem letzten Vorschlag steht der Fokus auf der Meldung statt am Anfang der Seite
  await page.keyboard.press("j");
  await expect(link("Wartung vier")).toContainClass("selected");
  await page.keyboard.press("Enter");
  await expect(zeile("Wartung vier")).toContainText("Zugeordnet");
  await expect(gebucht).toBeFocused();
}
