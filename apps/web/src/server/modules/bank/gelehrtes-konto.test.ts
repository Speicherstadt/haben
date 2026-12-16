import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Gelernte Vorschläge mit eigenem Aufwandskonto (#270): Die Historie gruppiert über das Konto, der Vorschlag bringt es
 * aufgelöst mit — im Zuordnungsdialog wie im Sammelweg („… bestätigen“). Ein inzwischen archiviertes Konto lässt den
 * ganzen Vorschlag wegfallen, statt still auf das Konto der Kategorie zurückzufallen; dasselbe gilt für ein Konto
 * des alten Kontenrahmens nach einem Wechsel. Alle Daten sind erfunden.
 */

const COMPANY_IBAN = "DE89370400440532013000";
const CUSTOMER_IBAN = "DE02100100100006820101";

function dkbCsv(rows: [date: string, name: string, purpose: string, amount: string][]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const body = rows
    .map(([date, name, purpose, amount]) =>
      [
        date,
        date,
        "Gebucht",
        amount.startsWith("-") ? "Testfirma" : name,
        amount.startsWith("-") ? name : "Testfirma",
        purpose,
        amount.startsWith("-") ? "Ausgang" : "Eingang",
        CUSTOMER_IBAN,
        amount,
        "",
        "",
        "",
      ]
        .map((c) => `"${c}"`)
        .join(";"),
    )
    .join("\n");
  return { bytes: new TextEncoder().encode(`﻿${header}${columns}${body}\n`), filename: "auszug.csv" };
}

describe.skipIf(!testDatabaseUrl)("Gelerntes eigenes Aufwandskonto (Postgres, #270)", () => {
  let bank: typeof import("./index.ts");
  let bestaetigen: typeof import("./bestaetigen.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    bestaetigen = await import("./bestaetigen.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma() {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      own_accounts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, rechtsform, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', ${COMPANY_IBAN}, 'ist', 'SKR03', 14, 'einzelunternehmen', false)`;
  }

  const eigenesKonto = async () =>
    (
      await sql<{ id: string }[]>`
        insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
        values ('SKR03', '4985', 'Werkstattbedarf', 'telefon', 'test-user') returning id`
    )[0]!.id;

  const idVon = async (purpose: string) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${purpose}`)[0]!.id;

  /** Die Konten der Buchungen aus Zuordnungen, je Konto Soll − Haben */
  async function salden() {
    const rows = await sql<{ account: string; saldo: number }[]>`
      select l.account, sum(l.debit - l.credit)::int as saldo from journal_lines l join journal_entries e on e.id = l.entry_id
       where e.source_type = 'allocation' group by l.account having sum(l.debit - l.credit) <> 0 order by l.account`;
    return Object.fromEntries(rows.map((r) => [r.account, r.saldo]));
  }

  /** Der Vorschlag, den „… bestätigen“ in der Liste bucht */
  async function bestaetigung(purpose: string) {
    const konten = await bank.listAccounts();
    const rows = await bank.listTransactions(
      konten.map((k) => k.id),
      "offen",
      "",
    );
    const { mitHinweisen } = await import("./umsatzauswahl.ts");
    const mit = await mitHinweisen(rows, await bank.openItems(), await bank.ownAccounts(), konten);
    return mit.find((r) => r.purpose === purpose)?.bestaetigung ?? null;
  }

  it("Dialog und Sammelweg tragen das Konto und buchen es auch", async () => {
    await firma();
    const konto = await eigenesKonto();
    await bank.importStatement(
      actor,
      dkbCsv([
        ["01.05.26", "Funknetz Mobil", "Erste", "-35,70"],
        ["02.05.26", "Funknetz Mobil", "Zweite", "-35,70"],
        ["03.05.26", "Funknetz Mobil", "Dritte", "-35,70"],
      ]),
      null,
    );
    for (const purpose of ["Erste", "Zweite"]) {
      await bank.allocate(actor, {
        kind: "kategorie",
        transactionId: await idVon(purpose),
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: konto },
      });
    }

    // Dialog: Der Vorschlag bringt das Konto aufgelöst mit, nicht nur die ID
    const detail = await bank.transactionDetail(await idVon("Dritte"));
    expect(detail?.direct?.kategorie).toMatchObject({
      kategorie: "telefon",
      steuersatz: 0,
      ownAccount: { id: konto, account: "4985", name: "Werkstattbedarf", parentCategory: "telefon" },
    });

    // Sammelweg: Die Zeile nennt Nummer und Namen des Kontos, bestätigt wird genau das, was dasteht
    const zeile = await bestaetigung("Dritte");
    expect(zeile?.text).toBe("Werkstattbedarf (4985)");
    await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Dritte")]);
    expect(await salden()).toEqual({ "1200": -107_10, "4985": 107_10 });
    expect(await sql`select own_account_id from allocations where transaction_id = ${await idVon("Dritte")}`).toMatchObject([{ own_account_id: konto }]);
  });

  it("ein archiviertes Konto lässt den ganzen Vorschlag wegfallen, statt auf die Kategorie zurückzufallen", async () => {
    await firma();
    const konto = await eigenesKonto();
    await bank.importStatement(
      actor,
      dkbCsv([
        ["01.05.26", "Funknetz Mobil", "Erste", "-35,70"],
        ["02.05.26", "Funknetz Mobil", "Zweite", "-35,70"],
        ["03.05.26", "Funknetz Mobil", "Dritte", "-35,70"],
      ]),
      null,
    );
    for (const purpose of ["Erste", "Zweite"]) {
      await bank.allocate(actor, {
        kind: "kategorie",
        transactionId: await idVon(purpose),
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: konto },
      });
    }
    await sql`update own_accounts set archived_at = now() where id = ${konto}`;

    // Kein Vorschlag auf das Konto der Kategorie: Der gelernte Vorgang ist ein anderer
    expect((await bank.transactionDetail(await idVon("Dritte")))?.direct ?? null).toBeNull();
    expect(await bestaetigung("Dritte")).toBeNull();
  });

  it("nach dem Wechsel des Kontenrahmens schlägt Haben das Konto des alten Rahmens nicht mehr vor", async () => {
    await firma();
    const konto = await eigenesKonto();
    await bank.importStatement(
      actor,
      dkbCsv([
        ["01.05.25", "Funknetz Mobil", "Erste", "-35,70"],
        ["02.05.25", "Funknetz Mobil", "Zweite", "-35,70"],
        ["03.05.25", "Funknetz Mobil", "Dritte", "-35,70"],
      ]),
      null,
    );
    for (const purpose of ["Erste", "Zweite"]) {
      await bank.allocate(actor, {
        kind: "kategorie",
        transactionId: await idVon(purpose),
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: konto },
      });
    }

    // Kontrollzeile: vor dem Wechsel trägt der Vorschlag das Konto
    expect((await bank.transactionDetail(await idVon("Dritte")))?.direct?.kategorie).toMatchObject({
      ownAccount: { id: konto, account: "4985" },
    });

    // 4985 gibt es nur in SKR03. Der Wechsel ist zum Jahreswechsel erlaubt, weil 2026 noch nichts gebucht ist; die
    // Buchung würde das Konto im neuen Rahmen ablehnen, also entfällt der Vorschlag
    await sql`update company set kontenrahmen = 'SKR04'`;

    expect((await bank.transactionDetail(await idVon("Dritte")))?.direct ?? null).toBeNull();
    expect(await bestaetigung("Dritte")).toBeNull();
  });
});
