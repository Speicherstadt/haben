import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/${name}`, import.meta.url)));

describe.skipIf(!testDatabaseUrl)("Volks- und Raiffeisenbank-CSV (Postgres, #2496)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts cascade`;
  });

  it("importiert ohne Spaltenzuordnung ins Konto der IBAN, übernimmt Salden und erkennt Dubletten", async () => {
    const file = { bytes: fixture("volksbank.csv"), filename: "Umsaetze_DE17123456780004711000_2026.06.30.csv" };
    const erster = await bank.importStatementFile(actor, file, null);
    expect(erster).toMatchObject({ added: 5, skipped: 0, mitZuordnung: false, zuordnungGespeichert: false, warnings: [], quelle: null });

    const [konto] = await sql`select id, iban, name from bank_accounts`;
    expect(konto).toMatchObject({ id: erster.accountId, iban: "DE17123456780004711000", name: "Geschäftskonto" });
    const [imp] = await sql`select format, opening_balance, closing_balance from bank_imports where bank_account_id = ${erster.accountId}`;
    expect(imp).toMatchObject({ format: "volksbank-csv", opening_balance: 138_279, closing_balance: 234_567 });

    const zweiter = await bank.importStatementFile(actor, { ...file, filename: "Umsaetze-2.csv" }, erster.accountId);
    expect(zweiter).toMatchObject({ added: 0, skipped: 5, mitZuordnung: false, quelle: null });
  });

  it("lässt zwei gleiche Zeilen derselben Datei von Hand als Dublette markieren", async () => {
    const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
    const text = new TextDecoder().decode(fixture("volksbank.csv")).replace(/^﻿/, "");
    const [kopf, , , , , karte] = text.trimEnd().split("\r\n");
    // Zwei gleiche Kartenzahlungen am selben Tag; der Saldo der oberen ist um die untere gemindert
    const doppelt = [kopf, karte!.replace("1.359,34", "1.335,89"), karte].join("\r\n");
    const r = await bank.importStatementFile(actor, { bytes: new TextEncoder().encode(doppelt), filename: "Umsaetze.csv" }, null);
    expect(r).toMatchObject({ added: 2 });

    const [erste, zweite] = await sql<{ id: string }[]>`select id from bank_transactions where bank_account_id = ${r.accountId} order by dedup_hash`;
    expect(await manuelleDublettenOriginale({ transactionId: erste!.id, suche: "" })).toEqual([expect.objectContaining({ id: zweite!.id, amount: -2345 })]);
    await markiereManuelleDublette(actor, { transactionId: erste!.id, originalId: zweite!.id, requestId: crypto.randomUUID() });
    expect((await bank.listAccounts()).find(({ id }) => id === r.accountId)).toMatchObject({ openCount: 1 });
  });
});
