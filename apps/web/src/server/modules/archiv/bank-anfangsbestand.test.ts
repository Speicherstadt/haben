import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import accountFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account.json" with { type: "json" };
import transactionFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account-transaction.json" with { type: "json" };
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * Anfangsbestand der Bankkonten aus sevDesk (#472) an den echten, anonymisierten Antworten: Konto 601 hat am Konto einen
 * höheren Kontostand als die Summe seiner Umsätze (sevDesk kennt frühe Umsätze nicht), Konto 605 nicht.
 */
describe.skipIf(!testDatabaseUrl)("Anfangsbestand der Bankkonten aus sevDesk (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  const IBAN_601 = "DE89370400440532013000";
  const IBAN_605 = "DE02120300000000202051";
  const STICHTAG = "2025-12-31";
  let sql: postgres.Sql;
  let modul: typeof import("./bank-anfangsbestand.ts");
  const accounts = accountFixture.objects.map((a) => (a.id === "601" ? { ...a, iban: IBAN_601 } : a.id === "605" ? { ...a, iban: IBAN_605 } : a));
  // sevDesk rechnet den Stand als Summe aller Umsätze; hier wie im Echtkonto
  const summe = (konto: string) =>
    transactionFixture.objects.filter((t) => t.checkAccount.id === konto).reduce((s, t) => s + Math.round(Number(t.amount) * 100), 0) / 100;

  async function bankkonto(iban: string, anfang: number | null, von = "2026-01-01") {
    const [konto] = await sql`insert into bank_accounts (name, iban) values (${`Konto ${iban.slice(-4)}`}, ${iban}) returning id`;
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to, opening_balance)
      values (${konto!.id}, ${`auszug-${iban}`}, ${iban.padEnd(64, "0")}, 'camt053', 0, 0, ${von}, '2026-01-31', ${anfang})`;
    return String(konto!.id);
  }

  async function firma(rechtsform: string, kontenrahmen = "SKR03") {
    await leeren(sql)`truncate company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, 'ist', ${rechtsform})`;
  }

  beforeAll(async () => {
    sql = await setupTestDb();
    const sevdesk = await import("./sevdesk.ts");
    modul = await import("./bank-anfangsbestand.ts");
    const importPkg = await import("@haben/import");
    await firma("gmbh");
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, list }) => {
            if (path === "/CheckAccount") return list(accounts);
            if (path === "/CheckAccountTransaction") return list(transactionFixture.objects);
            const stand = /^\/CheckAccount\/(\d+)\/getBalanceAtDate$/.exec(path);
            if (stand) return json({ objects: String(summe(stand[1]!)) });
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    // Der letzte Beleg in sevDesk ist von 2025: So schlägt Haben STICHTAG vor, gleich in welchem Jahr der Test läuft
    await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
      values ('sevdesk', 'invoice/1', (select id from lexoffice_imports limit 1), 'invoice', 'einnahme', 'RE-1', '2025-12-01', 'paid', 100, 19, 119,
        '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`;
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("speichert beim Abruf je Zahlungskonto den Stand aus sevDesk mit dem Konto", async () => {
    const rows = await sql<{ check_account_id: string; balance: number }[]>`select check_account_id, balance from sevdesk_check_account_balances order by 1`;
    expect(rows.map((r) => r.check_account_id)).toEqual(accounts.map((a) => a.id).sort());
    expect(rows.find((r) => r.check_account_id === "605")!.balance).toBe(10000);
    await expect(sql`update sevdesk_check_account_balances set balance = 0`).rejects.toThrow();
  });

  let konto601: string;
  let konto605: string;

  it("vergleicht den Stand am Stichtag mit Haben: passt, weicht ab, unsicher", async () => {
    konto605 = await bankkonto(IBAN_605, 10000);
    const [stand601] = await sql<
      { s: string }[]
    >`select coalesce(sum(amount), 0)::text as s from legacy_bank_transactions where account_id = '601' and date <= ${STICHTAG}`;
    konto601 = await bankkonto(IBAN_601, Number(stand601!.s) + 5000);
    const liste = await modul.anfangsbestaende(STICHTAG);
    const k605 = liste.find((a) => a.bankAccountId === konto605)!;
    expect(k605).toMatchObject({ stichtag: STICHTAG, sevdesk: 10000, haben: 10000, differenz: 0, gruende: [], ergebnis: "passt" });
    const k601 = liste.find((a) => a.bankAccountId === konto601)!;
    expect(k601.differenz).toBe(5000);
    expect(k601.ergebnis).toBe("unsicher");
    expect(k601.gruende).toEqual([expect.stringContaining("Kontostand der Bank weicht von der Summe der Umsätze ab")]);
  });

  it("weicht ab, wenn die Stände nicht passen, und wird unsicher ohne Anfangssaldo in Haben", async () => {
    await leeren(sql)`truncate bank_opening_balances`;
    const [imp] = await sql`select id from bank_imports where bank_account_id = ${konto605}`;
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update bank_imports set opening_balance = 15000 where id = ${imp!.id}`;
    });
    expect((await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)).toMatchObject({ differenz: 5000, ergebnis: "abweichung" });
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update bank_imports set opening_balance = null where id = ${imp!.id}`;
    });
    const ohne = (await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)!;
    expect(ohne).toMatchObject({ haben: null, differenz: null, ergebnis: "unsicher" });
    expect(ohne.gruende).toEqual(["Der erste Kontoauszug in Haben nennt keinen Anfangssaldo."]);
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update bank_imports set opening_balance = 10000 where id = ${imp!.id}`;
    });
  });

  it("nimmt eine Bestätigung nur mit dem gezeigten Stand an und hält sie als Nachtrag fest", async () => {
    const k601 = (await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto601)!;
    const basis = { bankAccountId: konto601, stichtag: STICHTAG, gesehen: k601.sevdesk };
    await expect(modul.entscheideAnfangsbestand("test-user", { ...basis, art: "confirmed", betrag: k601.sevdesk + 1 })).rejects.toThrow(/nur mit dem Stand/);
    await expect(modul.entscheideAnfangsbestand("test-user", { ...basis, gesehen: k601.sevdesk + 1, art: "confirmed", betrag: k601.sevdesk })).rejects.toThrow(
      /hat sich geändert/,
    );
    await modul.entscheideAnfangsbestand("test-user", { ...basis, art: "confirmed", betrag: k601.sevdesk });
    expect((await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto601)).toMatchObject({ ergebnis: "bestaetigt" });
    // Eine spätere Entscheidung ersetzt die frühere; die Zeilen bleiben
    await modul.entscheideAnfangsbestand("test-user", { ...basis, art: "set", betrag: k601.sevdesk + 5000, notiz: "Kontoauszug Juni" });
    expect((await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto601)).toMatchObject({
      ergebnis: "festgelegt",
      entscheidung: { betrag: k601.sevdesk + 5000, art: "set", notiz: "Kontoauszug Juni" },
    });
    const [n] = await sql`select count(*)::int as n from bank_opening_balances where bank_account_id = ${konto601}`;
    expect(n!.n).toBe(2);
    await expect(sql`delete from bank_opening_balances`).rejects.toThrow();
    const [protokoll] = await sql`select count(*)::int as n from audit_log where table_name = 'bank_opening_balances'`;
    expect(protokoll!.n).toBe(2);
  });

  it.each([
    ["SKR03", "1200"],
    ["SKR04", "1800"],
  ])("schlägt bei GmbH in %s nur entschiedene Bestände für die Eröffnung vor, auf das Bankkonto %s gegen 9000", async (kontenrahmen, bank) => {
    await sql`update company set kontenrahmen = ${kontenrahmen}, rechtsform = 'gmbh'`;
    const vorschlag = (await modul.eroeffnungAusSevdesk())!;
    const [k601] = await sql<
      { amount: number }[]
    >`select amount from bank_opening_balances where bank_account_id = ${konto601} order by created_at desc limit 1`;
    expect(vorschlag.datum).toBe("2026-01-01");
    // Nur das entschiedene Konto 601, 605 ist noch offen, obwohl es passt: erst nach Bestätigung
    expect(vorschlag.zeilen).toEqual([{ konto: bank, bezeichnung: "Konto 3000", betrag: k601!.amount }]);
    expect(vorschlag.offen).toEqual(["Konto 2051"]);
  });

  it("füllt eine Bestätigung zu einem anderen Stichtag nicht vor, sondern nennt beide Tage", async () => {
    await sql`update company set kontenrahmen = 'SKR03', rechtsform = 'gmbh'`;
    // Konto 605 wurde zu einem anderen Stichtag bestätigt als dem, zu dem die Eröffnung steht
    await sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, suggested, source, decided_by)
      values (${konto605}, '2025-06-30', 10000, 'confirmed', 10000, 'sevdesk', 'test-user')`;
    const vorschlag = (await modul.eroeffnungAusSevdesk())!;
    expect(vorschlag.zeilen.map((z) => z.bezeichnung)).toEqual(["Konto 3000"]);
    expect(vorschlag.offen).toEqual([]);
    expect(vorschlag.anderesDatum).toEqual([{ name: "Konto 2051", bestaetigtZum: "2025-06-30" }]);
  });

  it("schlägt einem Einzelunternehmen keine Eröffnung vor", async () => {
    await sql`update company set rechtsform = 'einzelunternehmen'`;
    expect(await modul.eroeffnungAusSevdesk()).toBeNull();
    await sql`update company set rechtsform = 'gmbh'`;
  });

  it("wird unsicher, wenn dem Archiv Umsätze fehlen: Stand aus sevDesk beim Abruf ungleich der Summe im Archiv", async () => {
    const setze = (balance: number) =>
      sql.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update sevdesk_check_account_balances set balance = ${balance} where check_account_id = '605'`;
      });
    await setze(12345);
    try {
      const k605 = (await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)!;
      expect(k605.gruende).toContainEqual(expect.stringContaining("Im Archiv fehlen Umsätze"));
      expect(k605.ergebnis).toBe("unsicher");
    } finally {
      await setze(10000);
    }
  });

  it.each([
    ["SKR03", "1203"],
    ["SKR04", "1803"],
  ])("Bankkonto mit eigenem Sachkonto (#1853): in %s auf %s eröffnet; mit Anfangsbestand ist das Sachkonto fest", async (kontenrahmen, sachkonto) => {
    await sql`update company set kontenrahmen = ${kontenrahmen}, rechtsform = 'gmbh'`;
    // Mit Anfangsbestand lehnt die Datenbank ein anderes Sachkonto ab (Trigger bank_accounts_geldkonto_fest)
    await expect(sql`update bank_accounts set bank_ledger_index = 3 where id = ${konto601}`).rejects.toThrow(/Anfangsbestand; das Sachkonto ist fest/);
    const sachkontoSetzen = (index: number | null) =>
      sql.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update bank_accounts set bank_ledger_index = ${index} where id = ${konto601}`;
      });
    await sachkontoSetzen(3);
    try {
      const vorschlag = (await modul.eroeffnungAusSevdesk())!;
      expect(vorschlag.zeilen.map((z) => z.konto)).toEqual([sachkonto]);
    } finally {
      await sachkontoSetzen(null);
    }
  });

  it("schlägt ein privates Konto nicht für die Eröffnung der GmbH vor", async () => {
    await sql`update company set kontenrahmen = 'SKR03', rechtsform = 'gmbh'`;
    await sql`update bank_accounts set purpose = 'privat' where id = ${konto605}`;
    try {
      await modul.entscheideAnfangsbestand("test-user", { bankAccountId: konto605, stichtag: STICHTAG, art: "confirmed", betrag: 10000, gesehen: 10000 });
      const vorschlag = (await modul.eroeffnungAusSevdesk())!;
      const [k601] = await sql<
        { amount: number }[]
      >`select amount from bank_opening_balances where bank_account_id = ${konto601} order by created_at desc limit 1`;
      // Das Geld auf dem privaten Konto gehört nicht der Gesellschaft: nicht auf 1200, auch nicht als offen
      expect(vorschlag.zeilen).toEqual([{ konto: "1200", bezeichnung: "Konto 3000", betrag: k601!.amount }]);
      expect(vorschlag.offen).toEqual([]);
    } finally {
      await sql`update bank_accounts set purpose = 'geschaeft' where id = ${konto605}`;
    }
  });

  /** Ändert den Import von Konto 605 ohne die Sperre der Importe; danach wieder wie zu Beginn */
  async function import605(werte: { von: string; bis: string; anfang: number }) {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update bank_imports set period_from = ${werte.von}, period_to = ${werte.bis}, opening_balance = ${werte.anfang} where bank_account_id = ${konto605} and format = 'camt053'`;
    });
  }
  const start605 = { von: "2026-01-01", bis: "2026-01-31", anfang: 10000 };

  it("wird unsicher, wenn die Kontoauszüge in Haben vor dem Stichtag enden", async () => {
    await import605({ von: "2025-11-01", bis: "2025-12-20", anfang: 10000 });
    try {
      const k605 = (await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)!;
      expect(k605.haben).toBeNull();
      expect(k605.gruende).toEqual(["Die Kontoauszüge in Haben reichen nur bis 20.12.2025, nicht bis zum Stichtag."]);
    } finally {
      await import605(start605);
    }
  });

  it("rechnet bestätigte Dubletten aus dem Stand in Haben heraus", async () => {
    const { withActor } = await import("../../db/actor.ts");
    const { decideDuplicate } = await import("../bank/duplicate-review.ts");
    const { sql: query } = await import("drizzle-orm");
    await import605({ von: "2025-12-01", bis: "2026-01-31", anfang: 10500 });
    try {
      const [imp] = await sql`select id from bank_imports where bank_account_id = ${konto605}`;
      // Die Dublette kommt aus einem zweiten Abruf ohne Zeitraum; ein Verdacht braucht verschiedene Importe
      const [zweiter] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
        values (${konto605}, 'abruf-dublette.json', ${"d".repeat(64)}, 'enablebanking', 1, 0) returning id`;
      const ids: string[] = [];
      for (const [i, quelle] of [imp!.id, zweiter!.id].entries()) {
        const [t] = await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash)
          values (${konto605}, ${quelle}, '2025-12-15', -500, 'Gebühr', ${`gebuehr-${i}`}) returning id`;
        ids.push(String(t!.id));
      }
      const [review] = await withActor("system:bank-import", (tx) =>
        tx.execute<{ id: string }>(
          query`insert into bank_duplicate_reviews (transaction_id, original_transaction_id) values (${ids[1]}, ${ids[0]}) returning id`,
        ),
      );
      await decideDuplicate("test-user", { id: review!.id, decision: "duplicate", requestId: crypto.randomUUID() });
      // 105,00 Anfangssaldo minus einmal 5,00 Gebühr: wie in sevDesk; die Dublette zählt nicht
      expect((await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)).toMatchObject({ haben: 10000, differenz: 0, gruende: [] });
    } finally {
      await import605(start605);
    }
  });

  it("bestätigt keinen Stand in fremder Währung; festlegen geht in Euro", async () => {
    const waehrung = (currency: string) =>
      sql.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update legacy_bank_transactions set currency = ${currency} where account_id = '605'`;
      });
    await waehrung("USD");
    try {
      const k605 = (await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)!;
      expect(k605.fremdwaehrung).toBe(true);
      const basis = { bankAccountId: konto605, stichtag: STICHTAG, gesehen: k605.sevdesk };
      await expect(modul.entscheideAnfangsbestand("test-user", { ...basis, art: "confirmed", betrag: k605.sevdesk })).rejects.toThrow(/in Euro fest/);
      await modul.entscheideAnfangsbestand("test-user", { ...basis, art: "set", betrag: 9200, notiz: "Kurs am Stichtag" });
      expect((await modul.anfangsbestaende(STICHTAG)).find((a) => a.bankAccountId === konto605)).toMatchObject({ ergebnis: "festgelegt" });
    } finally {
      await waehrung("EUR");
    }
  });

  it("übergeht einen Anfangsbestand von Hand (#2503): keine Entscheidung zu sevDesk, kein anderes Datum", async () => {
    await sql`update company set kontenrahmen = 'SKR03', rechtsform = 'gmbh'`;
    const vorher = { bestaende: await modul.anfangsbestaende(), vorschlag: await modul.eroeffnungAusSevdesk() };
    // Von Hand gibt es ihn nur beim Konto eines Dienstleisters; die Abfragen hier schauen nur auf die Herkunft
    await sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, source, decided_by)
      values (${konto601}, ${STICHTAG}, 777, 'set', 'eingabe', 'test-user'), (${konto605}, '2025-03-31', 888, 'set', 'eingabe', 'test-user')`;
    expect(await modul.anfangsbestaende()).toEqual(vorher.bestaende);
    expect(await modul.eroeffnungAusSevdesk()).toEqual(vorher.vorschlag);
  });

  it("ein Anfangsbestand von Hand ist auch ohne Entscheidung zu sevDesk weder Entscheidung noch anderes Datum (#2503)", async () => {
    await sql`update company set kontenrahmen = 'SKR03', rechtsform = 'gmbh'`;
    // Ohne Entscheidungen aus sevDesk, sonst kommen die Abfragen nach der Herkunft gar nicht zum Zug
    await leeren(sql)`truncate bank_opening_balances`;
    await sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, source, decided_by)
      values (${konto601}, ${STICHTAG}, 777, 'set', 'eingabe', 'test-user'), (${konto605}, '2025-03-31', 888, 'set', 'eingabe', 'test-user')`;
    expect((await modul.anfangsbestaende()).map((a) => a.entscheidung)).toEqual([null, null]);
    const vorschlag = (await modul.eroeffnungAusSevdesk())!;
    expect(vorschlag.anderesDatum).toEqual([]);
    expect(vorschlag.offen).toEqual(["Konto 2051", "Konto 3000"]);
  });

  it("schlägt nichts vor, wenn zu dem Tag schon eine Eröffnung steht", async () => {
    await sql`update company set kontenrahmen = 'SKR03', rechtsform = 'gmbh'`;
    const { createManualEntry } = await import("../buchhaltung/index.ts");
    await createManualEntry(
      "test-user",
      {
        kind: "eroeffnung",
        date: "2026-01-01",
        description: "Eröffnung",
        lines: [
          { account: "0800", debit: 0, credit: 2500000, taxCode: null },
          { account: "9000", debit: 2500000, credit: 0, taxCode: null },
        ],
      },
      "2026-02-01",
    );
    expect(await modul.eroeffnungAusSevdesk()).toBeNull();
  });
});
