import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import accountFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account.json" with { type: "json" };
import transactionFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account-transaction.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #472: alle Bankumsätze aus sevDesk ins Archiv, auch ohne Zuordnung, jeder einmal, ohne Tage, die Haben selbst führt
describe.skipIf(!testDatabaseUrl)("sevDesk-Bankumsätze (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  const IBAN = "DE89370400440532013000";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let exportBank: typeof import("./export-legacy-bank.ts");
  let transactionsStatus = 200;
  // Das Hauptkonto bekommt eine echte IBAN, damit Haben es seinem Bankkonto zuordnen kann
  const IBAN_605 = "DE02120300000000202051";
  const accounts = accountFixture.objects.map((a) => (a.id === "601" ? { ...a, iban: IBAN } : a.id === "605" ? { ...a, iban: IBAN_605 } : a));

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    exportBank = await import("./export-legacy-bank.ts");
    const importPkg = await import("@haben/import");
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, method, list }) => {
            expect(method).toBe("GET");
            if (path === "/CheckAccount") return list(accounts);
            if (path === "/CheckAccountTransaction")
              return transactionsStatus === 200 ? list(transactionFixture.objects) : json({ error: { message: "kaputt" } }, transactionsStatus);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const archived = () => sql<{ external_id: string; amount: number; status: string; transfer_id: string | null }[]>`
    select external_id, amount, status, transfer_id from legacy_bank_transactions order by external_id`;

  it("meldet nichts, wenn sevDesk den Endpunkt nicht kennt (404), wie bei den Einzelzahlungen", async () => {
    transactionsStatus = 404;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.progress.failed.map((f) => f.number)).not.toContain("Bankumsätze");
    transactionsStatus = 200;
  });

  it("meldet einen fehlgeschlagenen Abruf der Umsätze und bricht den Umzug nicht ab", async () => {
    transactionsStatus = 500;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.status).toBe("fertig");
    expect(latest.progress.failed.map((f) => f.number)).toContain("Bankumsätze");
    expect(await archived()).toEqual([]);
    transactionsStatus = 200;
  });

  it("archiviert jeden Umsatz aller Konten, auch offene, private und Umbuchungen, mit der unveränderten Antwort", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const rows = await archived();
    expect(rows).toHaveLength(transactionFixture.objects.length);
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(["100", "200", "300", "350", "400"]));
    expect(rows.find((r) => r.external_id === "7113")).toMatchObject({ amount: 4200, transfer_id: "7114" });
    const [raw] = await sql<{ raw: unknown }[]>`select raw from legacy_bank_transactions where external_id = '7102'`;
    expect(raw!.raw).toEqual(transactionFixture.objects.find((t) => t.id === "7102"));
    expect((await sevdesk.latestSevdeskImport())!.progress.sevdeskBank).toEqual({ imported: rows.length, known: 0, accounts: 5 });
  });

  it("nennt im Jahresarchiv Buchungstag, Wertstellung und Gebühr", async () => {
    const file = (await exportBank.legacyBankFile(2025))!;
    const [kopf, ...zeilen] = new TextDecoder()
      .decode(file.content as Uint8Array)
      .replace(/^\uFEFF/, "")
      .split("\r\n");
    expect(kopf).toMatch(/^Buchungstag;Wertstellung;.*;Betrag;Gebühr;Währung;/);
    expect(zeilen.find((z) => z.includes(";7110;"))).toMatch(/;-1,00;EUR;/);
  });

  it("legt bei einem zweiten Abruf keinen Umsatz doppelt an", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(await archived()).toHaveLength(transactionFixture.objects.length);
    expect((await sevdesk.latestSevdeskImport())!.progress.sevdeskBank).toMatchObject({ imported: 0, known: transactionFixture.objects.length });
  });

  it("bietet ein Jahr, aus dem nur Bankumsätze aus sevDesk stammen, im Jahresexport an", async () => {
    // 7108 und die beiden Umsätze vom 09.10.2024 sind die einzigen Daten aus 2024
    const exporter = await import("./export.ts");
    expect(await exporter.exportYears(new Date("2026-10-02T10:00:00Z"))).toContain(2024);
  });

  it("sperrt die Archivzeilen gegen Ändern, Löschen und Leeren", async () => {
    await expect(sql`update legacy_bank_transactions set amount = 1 where external_id = '7102'`).rejects.toThrow();
    await expect(sql`delete from legacy_bank_transactions where external_id = '7102'`).rejects.toThrow();
    await expect(sql`truncate legacy_bank_transactions`).rejects.toThrow();
  });

  it("nimmt ins Jahresarchiv nur Tage, die Haben nicht selbst führt, für Bank (IBAN) und PayPal", async () => {
    const ids = async (year: number) => {
      const file = await exportBank.legacyBankFile(year);
      return file ? [...new TextDecoder().decode(file.content as Uint8Array).matchAll(/;(71\d\d);\d+;sevDesk;/g)].map((m) => m[1]) : [];
    };
    const vorher = await ids(2025);
    expect(vorher).toEqual(expect.arrayContaining(["7101", "7102", "7106", "7110", "7111", "7115"]));

    const [bank] = await sql`insert into bank_accounts (name, iban) values ('Geschäftskonto', ${IBAN}) returning id`;
    const [paypal] = await sql`insert into bank_accounts (name, purpose, provider) values ('PayPal', 'zahlungsdienstleister', 'paypal') returning id`;
    // Hauptkonto: Kontoauszug für Mai und einer ab dem 03.11.; PayPal: Abruf ohne Zeitraum mit einem Umsatz am 30.11.
    for (const [konto, von, bis, datum, n] of [
      [bank!.id, "2025-05-01", "2025-05-31", "2025-05-02", 1],
      [bank!.id, "2025-11-03", "2025-11-30", "2025-11-03", 2],
      [paypal!.id, null, null, "2025-11-30", 3],
    ] as const) {
      const [imp] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to)
        values (${konto}, ${`import-${n}`}, ${String(n).repeat(64)}, 'camt053', 1, 0, ${von}, ${bis}) returning id`;
      await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash)
        values (${konto}, ${imp!.id}, ${datum}, -100, 'Umsatz', ${`umsatz-${n}`})`;
    }

    const nachher = await ids(2025);
    for (const weg of ["7101", "7102", "7115", "7117", "7118"]) expect(nachher).not.toContain(weg);
    // Die Lücke zwischen Mai und November führt Haben nicht: Juli und August bleiben aus sevDesk, ebenso der 02.11.
    for (const bleibt of ["7105", "7103", "7106", "7107", "7111"]) expect(nachher).toContain(bleibt);
    // Ein einzelner Umsatz ohne Zeitraum führt den Tag nicht: Umsätze vom Vormittag fehlten sonst in beiden Teilen
    expect(nachher).toContain("7110");
    expect(nachher).toHaveLength(vorher.length - 5);

    // PayPal mit Zeitraum: genau ein PayPal-Konto auf jeder Seite, dann gilt Haben für den November
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to)
      values (${paypal!.id}, 'paypal-november', ${"4".repeat(64)}, 'paypal-csv', 0, 0, '2025-11-01', '2025-11-30')`;
    expect(await ids(2025)).not.toEqual(expect.arrayContaining(["7110"]));
    expect(await ids(2025)).not.toContain("7111");
    // Zwei PayPal-Konten in Haben: welches zu sevDesk gehört, ist unklar, die Zeilen bleiben
    await sql`insert into bank_accounts (name, purpose, provider, ledger_index) values ('PayPal 2', 'zahlungsdienstleister', 'paypal', 2)`;
    expect(await ids(2025)).toEqual(expect.arrayContaining(["7110", "7111"]));

    // Ein ausgeschlossenes Konto führt Haben nicht: dann zählen wieder die Umsätze aus sevDesk
    await sql`update bank_accounts set excluded_at = now() where id = ${bank!.id}`;
    expect(await ids(2025)).toEqual(expect.arrayContaining(["7101", "7102", "7115"]));
  });

  it("führt den letzten Tag eines Abrufs nur, wenn der Abruf nach dem Tag lief, und nie Importe nach Beginn des Exports", async () => {
    const ids = async (year: number, now?: Date) => {
      const file = await exportBank.legacyBankFile(year, now);
      return file ? [...new TextDecoder().decode(file.content as Uint8Array).matchAll(/;(71\d\d);\d+;sevDesk;/g)].map((m) => m[1]) : [];
    };
    const [konto] = await sql`insert into bank_accounts (name, iban) values ('Altkonto', ${IBAN_605}) returning id`;
    // Abruf am 30.12. mittags bis einschließlich 30.12.: spätere Umsätze des Tages fehlten in Haben noch
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to, created_at)
      values (${konto!.id}, 'abruf-mittags', ${"5".repeat(64)}, 'enablebanking', 0, 0, '2024-12-01', '2024-12-30', '2024-12-30T12:00:00+01:00')`;
    expect(await ids(2024)).toContain("7108");
    // Ein Abruf am Folgetag deckt den 30.12. ganz ab
    const [spaeter] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to, created_at)
      values (${konto!.id}, 'abruf-folgetag', ${"6".repeat(64)}, 'enablebanking', 0, 0, '2024-12-01', '2024-12-30', '2024-12-31T09:00:00+01:00') returning created_at`;
    expect(await ids(2024)).not.toContain("7108");
    // Ein Export, der vor diesem Abruf begann, sieht ihn nicht: Haben-Teil und Altbestand haben denselben Stand
    expect(await ids(2024, new Date(new Date(spaeter!.created_at).getTime() - 1000))).toContain("7108");
  });

  it("zählt einen Import, der vor dem Export in der Datenbank steht, auch wenn die Uhr des App-Servers nachgeht", async () => {
    // Das Hauptkonto aus dem Test oben, wieder geführt
    const [konto] = await sql`update bank_accounts set excluded_at = null where iban = ${IBAN} returning id`;
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to)
      values (${konto!.id}, 'auszug-oktober', ${"7".repeat(64)}, 'camt053', 0, 0, '2024-10-01', '2024-10-31')`;
    // Die Uhr des App-Servers geht eine Minute nach: Der Import ist trotzdem vor dem Export gespeichert
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 60_000 });
    try {
      const file = await exportBank.legacyBankFile(2024);
      expect(new TextDecoder().decode(file!.content as Uint8Array)).not.toMatch(/;7114;\d+;sevDesk;/);
    } finally {
      vi.useRealTimers();
    }
  });
});
