/*
 * Für die Tests zum Geldtransit über die Bankreferenz von PayPal (#1949): ein PayPal-Konto aus dem Abruf und ein Girokonto aus
 * dem Dateiimport. Der Abruf läuft über den echten `PayPalClient` gegen eine nachgebaute API. Kennungen, Namen und Beträge sind
 * erfunden.
 */

import { PayPalClient } from "@haben/import";
import { expect } from "vitest";
import { leeren, setupTestDb } from "../../test-db.ts";
import { alsPayPal } from "./test-verbindung.ts";

export type Zeile = {
  id: string;
  code: string;
  betrag: string;
  tag?: string;
  bankReferenz?: string;
  zahlung?: string;
  waehrung?: string;
  status?: string;
  betreff?: string;
};
export type Umsatz = { tag?: string; name?: string; zweck: string; betrag: string; kundenreferenz?: string };

export const JETZT = new Date("2026-11-20T10:00:00Z");
/** Drei gleich hohe Zahlungen an einem Tag; die Bank bucht sie zwei Tage später in anderer Reihenfolge ab */
export const KENNUNGEN = ["1234567890121", "1234567890122", "1234567890123"];
export const AUSZAHLUNG = "12345678901234567";

export const gutschrift = (kennung: string, mehr: Partial<Zeile> = {}): Zeile => ({
  id: `GUT${kennung}`,
  code: "T0300",
  betrag: "6.99",
  bankReferenz: kennung,
  zahlung: `ZAHL${kennung}`,
  ...mehr,
});
export const zahlung = (kennung: string): Zeile => ({ id: `ZAHL${kennung}`, code: "T0003", betrag: "-6.99" });
export const lastschrift = (kennung: string, mehr: Partial<Umsatz> = {}): Umsatz => ({
  zweck: `${kennung}/PP.1234.PP/. Beispiel GmbH, Ihr Einkauf bei Beispiel GmbH EREF: ${kennung} MREF: ABCD1234`,
  betrag: "-6,99",
  ...mehr,
});

/** Was die nachgebaute API gerade liefert, ohne Rücksicht auf Zeitraum und Ereigniscode; `anfragen`: wonach sie gefragt wurde */
type ApiStand = { zeilen: Zeile[]; abrufe: number; anfragen: URLSearchParams[] };

function nachgebauteApi(lieferung: ApiStand): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/oauth2/token") return Response.json({ access_token: "token", expires_in: 3600 });
    if (url.pathname === "/v1/reporting/balances") return Response.json({ account_id: "BEISPIELHAENDLER1" });
    lieferung.anfragen.push(url.searchParams);
    return Response.json({
      transaction_details: lieferung.zeilen.map((z) => ({
        transaction_info: {
          transaction_id: z.id,
          transaction_event_code: z.code,
          transaction_initiation_date: `${z.tag ?? "2026-11-10"}T10:00:00Z`,
          transaction_amount: { currency_code: z.waehrung ?? "EUR", value: z.betrag },
          transaction_status: z.status ?? (z.code === "T0300" ? "P" : "S"),
          ...(z.betreff ? { transaction_subject: z.betreff } : {}),
          ...(z.bankReferenz ? { bank_reference_id: z.bankReferenz } : {}),
          ...(z.zahlung ? { paypal_reference_id: z.zahlung, paypal_reference_id_type: "TXN" } : {}),
        },
      })),
      page: 1,
      total_pages: 1,
    });
  }) as typeof fetch;
}

/** Kontoauszug des Girokontos als CSV der DKB */
function dkbDatei(umsaetze: Umsatz[], iban: string) {
  const kopf = `"Girokonto";"${iban}"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const zeilen = umsaetze.map(({ tag = "12.11.26", name = "PayPal Europe S.a.r.l. et Cie S.C.A", zweck, betrag, kundenreferenz = "" }) => {
    const aus = betrag.startsWith("-");
    const felder = [
      tag,
      tag,
      "Gebucht",
      aus ? "Nordlicht" : name,
      aus ? name : "Nordlicht",
      zweck,
      aus ? "Ausgang" : "Eingang",
      "",
      betrag,
      "",
      "",
      kundenreferenz,
    ];
    return felder.map((f) => `"${f}"`).join(";");
  });
  return new TextEncoder().encode(`﻿${kopf}${zeilen.join("\n")}\n`);
}

export type Umgebung = Awaited<ReturnType<typeof bankreferenzUmgebung>>;

/** Datenbank, Module und die Schritte, aus denen die Tests ihren Stand bauen; einmal je Testdatei in `beforeAll` */
export async function bankreferenzUmgebung() {
  const actor = "test-user";
  const lieferung: ApiStand = { zeilen: [], abrufe: 0, anfragen: [] };
  const sql = await setupTestDb();
  const psp = await import("./index.ts");
  const paypal = alsPayPal(psp);
  const bank = await import("../bank/index.ts");
  paypal.setPayPalClientFactory(
    (options) => new PayPalClient({ ...options, fetch: nachgebauteApi(lieferung), now: () => JETZT.getTime(), sleep: async () => {} }),
  );

  /**
   * Firma, PayPal-Konto mit diesen Zeilen aus dem Abruf und ein Girokonto mit diesen Umsätzen; `vorher` füllt das PayPal-Konto, bevor
   * es verbunden wird
   */
  async function stand(
    paypalZeilen: Zeile[],
    bankUmsaetze: Umsatz[],
    [kontenrahmen, versteuerung] = ["SKR03", "ist"],
    vorher?: (kontoId: string) => Promise<unknown>,
  ) {
    await leeren(sql)`truncate psp_connections, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, documents,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen!}, ${versteuerung!})`;
    if (vorher) {
      const [konto] = await sql<{ id: string }[]>`insert into bank_accounts (name, purpose, provider, ledger_index)
        values ('PayPal', 'zahlungsdienstleister', 'paypal', 3) returning id`;
      await vorher(konto!.id);
    }
    await paypal.savePayPalConnection(actor, { clientId: "AaBbCcDdEeFf1234", clientSecret: "geheim-geheim-geheim", fetchFrom: "2026-11-01" });
    await abrufen(paypalZeilen);
    await auszug(bankUmsaetze);
  }

  async function abrufen(zeilen: Zeile[]) {
    lieferung.zeilen = zeilen;
    const ergebnis = await paypal.syncPayPal(actor, new Date(JETZT.getTime() + ++lieferung.abrufe * 1000));
    expect(ergebnis.error).toBeNull();
    return ergebnis;
  }

  async function auszug(umsaetze: Umsatz[], iban = "DE12120300001234567890") {
    await bank.importStatement(actor, { bytes: dkbDatei(umsaetze, iban), filename: "dkb.csv" }, null);
  }

  const id = async (muster: string) => {
    const treffer = await sql<
      { id: string }[]
    >`select id from bank_transactions where bank_reference = ${muster} or purpose like ${`%${muster}%`} order by purpose`;
    expect(treffer).toHaveLength(1);
    return treffer[0]!.id;
  };
  const lastschriftId = (kennung: string) => id(`EREF: ${kennung}`);
  const detail = async (transactionId: string) => (await bank.transactionDetail(transactionId))!;
  /** Die Umsatzliste mit ihren Vorschlägen: alle Konten oder eines, auf Wunsch mit Suche */
  const liste = async ({ konto, suche = "" }: { konto?: string; suche?: string } = {}) => {
    const konten = await bank.listAccounts();
    const zeilen = await bank.umsatzauswahl(
      konten.filter((k) => !konto || k.id === konto),
      "alle",
      suche,
      { feld: "datum", richtung: "ab" },
    );
    return new Map(zeilen.map((z) => [z.id, z]));
  };

  const salden = async () => {
    const konten = await sql<{ account: string; saldo: number }[]>`select account, sum(debit - credit)::int as saldo from journal_lines group by account`;
    return Object.fromEntries(konten.map((k) => [k.account, k.saldo]));
  };
  const zuordnungen = async () => (await sql<{ n: number }[]>`select count(*)::int as n from allocations`)[0]!.n;

  return {
    actor,
    sql,
    bank,
    psp,
    lieferung,
    bestaetigeVorschlaege: bank.bestaetigeVorschlaege,
    stand,
    abrufen,
    auszug,
    id,
    lastschriftId,
    detail,
    liste,
    salden,
    zuordnungen,
  };
}
