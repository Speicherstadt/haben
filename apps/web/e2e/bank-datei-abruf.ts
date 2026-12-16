import { expect, type Page } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { YEAR } from "./daten.ts";
import { dkb } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

const IBAN = "DE52120300000000008800";
const KONTO = "Musterkonto für Abruf-Dateien";
const TAG_VORHER = `${YEAR}-04-03`;
const STICHTAG = `${YEAR}-04-04`;
const TAG_DANACH = `${YEAR}-04-05`;

function datei(name: string, iban: string, tage: string[]) {
  const csv = [
    `"Girokonto";"${iban}"`,
    '""',
    '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
    ...tage.map((tag) => `"${dkb(tag)}";"${dkb(tag)}";"Gebucht";"Musterkunde";"Musterfirma";"Testumsatz ${tag}";"Eingang";"";"20,00";"";"";""`),
    "",
  ].join("\n");
  return { name, mimeType: "text/csv", buffer: Buffer.from(csv) };
}

export async function pruefeDateiZumAbrufstichtag(page: Page, databaseUrl: string) {
  const sql = testClient(databaseUrl, { max: 1 });
  try {
    const [konto] = await sql`insert into bank_accounts (name, iban) values (${KONTO}, ${IBAN}) returning id`;
    await sql`insert into import_sources (bank_account_id, provider, external_account_id, account_kind, cutover_date)
      values (${konto!.id}, 'enablebanking', ${IBAN}, 'bank', ${STICHTAG})`;
    const tagAusZweiterDatei = `${YEAR}-04-01`;
    await gehe(page, "/bank");
    const auswahl = page.locator('input[aria-label="Kontoauszugsdateien"]');
    await auswahl.setInputFiles([datei("stichtag.csv", "", [TAG_VORHER, STICHTAG, TAG_DANACH]), datei("vorher.csv", IBAN, [tagAusZweiterDatei])]);

    const meldungen = page.locator(".upload-messages").filter({ hasText: "stichtag.csv" });
    const andereDatei = meldungen.getByText(`vorher.csv: 1 neue Umsätze für ${KONTO}.`, { exact: true });
    await expect(andereDatei).toBeVisible();
    const frage = meldungen.getByRole("form", { name: "Konto für stichtag.csv" });
    await frage.getByLabel("Konto", { exact: true }).selectOption({ label: KONTO });
    await frage.getByRole("button", { name: "Importieren", exact: true }).click();
    await expect(andereDatei).toBeVisible();
    await expect(meldungen).toContainText(`2 Umsätze vom 04.04.${YEAR} bis 05.04.${YEAR} für ${KONTO} nicht importiert.`);
    await expect(meldungen).toContainText("können sie doppelt im Konto stehen");
    const gespeicherteTage = async () => {
      const umsaetze = await sql`select booking_date::text as tag from bank_transactions where bank_account_id = ${konto!.id} order by booking_date`;
      return umsaetze.map((umsatz) => umsatz.tag);
    };
    expect(await gespeicherteTage()).toEqual([tagAusZweiterDatei, TAG_VORHER]);

    await meldungen.getByRole("button", { name: "Trotzdem übernehmen", exact: true }).click();
    await expect(meldungen).toContainText(`stichtag.csv: 2 neue Umsätze für ${KONTO}, 1 schon vorhanden.`);
    await expect(meldungen.getByRole("button", { name: "Trotzdem übernehmen" })).toHaveCount(0);
    await expect(andereDatei).toBeVisible();
    expect(await gespeicherteTage()).toEqual([tagAusZweiterDatei, TAG_VORHER, STICHTAG, TAG_DANACH]);
  } finally {
    await sql.end();
  }
}
