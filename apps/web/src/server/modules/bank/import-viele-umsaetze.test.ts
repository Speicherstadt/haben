import { randomUUID } from "node:crypto";
import type { BankCsvMapping, ImportMovement, ParsedTransaction } from "@haben/import";
import { sql as rawSql } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { type DkbZeile, dkbCsv } from "./test-auszuege.ts";

/*
 * Mehr Umsätze, als eine einzige Anweisung aufnimmt (#4115): Der Treiber erlaubt 65.534 Werte je Anweisung. Ein neuer Umsatz
 * braucht 13, eine Suche einen je Umsatz der Datei. Den ersten Abruf über Enable Banking prüft abruf-viele-umsaetze.test.ts.
 */
const VIELE = 6000;
const UEBER_DER_GRENZE = 65_600;
const ACTOR = "test-user";
const LAEUFT_LANGE = 60_000;

const liste = <T>(anzahl: number, eintrag: (i: number) => T) => Array.from({ length: anzahl }, (_, i) => eintrag(i));
const zweistellig = (n: number) => String(n).padStart(2, "0");
/** Verteilt die Umsätze auf 336 Tage des Jahres 2025 */
const tagUndMonat = (i: number) => `${zweistellig((i % 28) + 1)}.${zweistellig((Math.floor(i / 28) % 12) + 1)}`;
const betrag = (i: number) => `-${(i % 90) + 1},${zweistellig(i % 100)}`;

const mapping: BankCsvMapping = { header: ["Datum", "Text", "Betrag"], columns: { bookingDate: 0, purpose: 1, amount: 2 }, amountFormat: "de" };
const csv = (zeilen: string[]) => ({ filename: "viele.csv", bytes: new TextEncoder().encode(`Datum;Text;Betrag\n${zeilen.join("\n")}\n`) });
const zahlungen = (anzahl: number) => liste(anzahl, (i) => `${tagUndMonat(i)}.2025;Zahlung ${i + 1};${betrag(i)}`);

const umsatz = (i: number): ParsedTransaction & { dedupHash: string } => ({
  bookingDate: "2025-03-01",
  amount: -100,
  currency: "EUR",
  counterpartyName: "",
  purpose: `Zahlung ${i}`,
  bankReference: `R-${i}`,
  index: i,
  dedupHash: `hash-${i}`,
});
const bewegung = (i: number): ImportMovement => ({
  sourceEventId: `R-${i}`,
  component: "main",
  kind: "payment",
  bookingDate: "2025-03-01",
  amount: -100,
  currency: "EUR",
  counterpartyName: "",
  purpose: `Zahlung ${i}`,
  references: {},
});

describe.skipIf(!testDatabaseUrl)("Import mit vielen Umsätzen (Postgres, #4115)", () => {
  let bank: typeof import("./index.ts");
  let zuordnung: typeof import("./csv-zuordnung.ts");
  let actors: typeof import("../../db/actor.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    zuordnung = await import("./csv-zuordnung.ts");
    actors = await import("../../db/actor.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts, audit_log cascade`;
  });

  const account = (iban = "DE89370400440532013000") => bank.createAccount(ACTOR, { name: "Geschäftskonto", iban });
  const importe = () => sql`select added, skipped from bank_imports order by created_at`;
  const anzahlUmsaetze = async () => (await sql`select count(*)::int as n from bank_transactions`)[0]!.n as number;
  /** Verwendungszwecke in der Reihenfolge, in der sie ins Änderungsprotokoll kamen */
  const protokolliert = async () =>
    (await sql`select new_value->>'purpose' as p from audit_log where table_name = 'bank_transactions' order by id`).map((r) => r.p as string);

  describe("Datei", () => {
    it(
      "mit Spaltenzuordnung: alle neu, in einem Import und in der Reihenfolge der Datei, beim zweiten Mal alle übersprungen",
      async () => {
        const konto = await account();
        const zeilen = zahlungen(VIELE);
        // Zwei echte gleiche Zahlungen, die in verschiedene Blöcke fallen: beide zählen
        zeilen[VIELE - 2] = zeilen[1]!;
        const eingabe = { accountId: konto.id, headerRow: 0, mapping };
        expect(await zuordnung.importCsvZuordnung(ACTOR, csv(zeilen), eingabe)).toMatchObject({
          added: VIELE,
          skipped: 0,
          warnings: [],
          gap: null,
          quelle: null,
        });
        expect(await importe()).toEqual([{ added: VIELE, skipped: 0 }]);
        expect(await protokolliert()).toEqual(zeilen.map((zeile) => zeile.split(";")[1]));
        const jeImport = await sql`select action, count(*)::int as n from audit_log where table_name = 'bank_imports' group by action`;
        expect(jeImport).toEqual([{ action: "INSERT", n: 1 }]);

        expect(await zuordnung.importCsvZuordnung(ACTOR, csv(zeilen), eingabe)).toMatchObject({ added: 0, skipped: VIELE });
        expect(await importe()).toEqual([
          { added: VIELE, skipped: 0 },
          { added: 0, skipped: VIELE },
        ]);
        expect(await anzahlUmsaetze()).toBe(VIELE);
      },
      LAEUFT_LANGE,
    );

    it(
      "der DKB: alle neu, beim zweiten Mal alle übersprungen",
      async () => {
        const datei = dkbCsv(liste(VIELE, (i): DkbZeile => [`${tagUndMonat(i)}.25`, `Laden ${i % 50}`, `Einkauf ${i + 1}`, betrag(i)]));
        expect(await bank.importStatement(ACTOR, datei, null)).toMatchObject({ added: VIELE, skipped: 0 });
        expect(await bank.importStatement(ACTOR, datei, null)).toMatchObject({ added: 0, skipped: VIELE });
        expect(await importe()).toEqual([
          { added: VIELE, skipped: 0 },
          { added: 0, skipped: VIELE },
        ]);
        expect(await anzahlUmsaetze()).toBe(VIELE);
      },
      LAEUFT_LANGE,
    );

    it(
      "mit mehr Umsätzen als erlaubten Werten je Anweisung kommt vollständig an",
      async () => {
        const konto = await account();
        const result = await zuordnung.importCsvZuordnung(ACTOR, csv(zahlungen(UEBER_DER_GRENZE)), { accountId: konto.id, headerRow: 0, mapping });
        expect(result).toMatchObject({ added: UEBER_DER_GRENZE, skipped: 0 });
        expect(await importe()).toEqual([{ added: UEBER_DER_GRENZE, skipped: 0 }]);
        expect(await anzahlUmsaetze()).toBe(UEBER_DER_GRENZE);
      },
      LAEUFT_LANGE,
    );

    it(
      "speichert nichts, wenn erst ein späterer Block scheitert",
      async () => {
        const konto = await account();
        const transactions = liste(VIELE, umsatz);
        // Den 31. Februar lehnt die Datenbank ab, erst im letzten Block
        transactions[VIELE - 1] = { ...transactions[VIELE - 1]!, bookingDate: "2025-02-31" };
        const statement = { format: "csv-zuordnung" as const, currency: "EUR", transactions, warnings: [] };
        const versuch = actors.withActor(ACTOR, (tx) => bank.storeStatement(tx, statement, { filename: "viele.csv", sha256: "x" }, konto.id));
        await expect(versuch).rejects.toMatchObject({ cause: { code: "22008" } });
        expect(await importe()).toEqual([]);
        expect(await anzahlUmsaetze()).toBe(0);
        expect(await sql`select 1 from audit_log where table_name in ('bank_imports', 'bank_transactions')`).toEqual([]);
      },
      LAEUFT_LANGE,
    );
  });

  /*
   * Jede weitere Abfrage und jedes Einfügen auf dem Weg eines Imports einzeln: Ein erster und ein zweiter Abruf über die
   * Grenze dauerten zusammen rund 20 Sekunden.
   */
  describe("Abfragen auf dem Weg", () => {
    const rows = liste(UEBER_DER_GRENZE, umsatz);
    const ids = liste(UEBER_DER_GRENZE, () => randomUUID());
    const quelle = { createdAt: new Date(), cutoverDate: null, provider: "enablebanking" };
    const eventOf = (t: ParsedTransaction) => t.bankReference;

    it("sucht schon übernommene Bewegungen", async () => {
      const { knownMovements } = await import("./import-batch.ts");
      const binding = { provider: "enablebanking", externalAccountId: "x", accountKind: "bank" as const };
      const { known } = await actors.withActor(ACTOR, (tx) => knownMovements(tx, { id: randomUUID() }, binding, liste(UEBER_DER_GRENZE, bewegung)));
      expect(known.size).toBe(0);
    });

    it("plant neue Bewegungen, auch neben Umsätzen aus der Zeit vor der Quellenbindung", async () => {
      const { planRows } = await import("./import-batch-plan.ts");
      const { id } = await account();
      const fresh = new Map(liste(UEBER_DER_GRENZE, bewegung).map((m) => [m.sourceEventId, m]));
      const plan = await actors.withActor(ACTOR, (tx) => planRows(tx, id, quelle, rows, fresh, eventOf, undefined));
      expect(plan.insert).toHaveLength(UEBER_DER_GRENZE);
      expect(plan.linked).toHaveLength(UEBER_DER_GRENZE);
    });

    it("plant Umsätze ohne Kennung neben schon erkannten", async () => {
      const { planRows } = await import("./import-batch-plan.ts");
      const { id } = await account();
      const fallback = { events: new Set<string>(), accepted: new Set<string>(), stableIds: ids };
      const plan = await actors.withActor(ACTOR, (tx) => planRows(tx, id, quelle, [umsatz(1)], new Map(), () => undefined, undefined, fallback));
      expect(plan.insert).toHaveLength(1);
    });

    it("lässt schon verbundene Umsätze anderer Importe aus", async () => {
      const { otherImports } = await import("./andere-importe.ts");
      const { id } = await account();
      const statement = { format: "csv-zuordnung" as const, currency: "EUR", transactions: [umsatz(1), umsatz(2)], warnings: [] };
      await actors.withActor(ACTOR, (tx) => bank.storeStatement(tx, statement, { filename: "a.csv", sha256: "x" }, id));
      const [verbunden, frei] = await sql`select id from bank_transactions order by purpose`;
      const andere = await actors.withActor(ACTOR, (tx) => otherImports(tx, id, ["2025-03-01"], [...ids, verbunden!.id]));
      expect([...andere]).toEqual([["2025-03-01|-100", [frei!.id]]]);
    });

    it("sperrt die wieder gelieferten Umsätze und liefert nur sie", async () => {
      const { lockImportObservations } = await import("./import-observations.ts");
      const { id } = await account();
      const statement = { format: "csv-zuordnung" as const, currency: "EUR", transactions: [umsatz(1), umsatz(2), umsatz(3), umsatz(4)], warnings: [] };
      await actors.withActor(ACTOR, (tx) => bank.storeStatement(tx, statement, { filename: "a.csv", sha256: "x" }, id));
      const [eins, zwei, drei] = await sql`select id, dedup_hash as "dedupHash", currency from bank_transactions order by purpose`;
      const wieder = { ids: [...ids, eins!.id], hashes: [...rows, { dedupHash: zwei!.dedupHash, currency: "EUR" }], alsoLock: [drei!.id] };
      const gefunden = await actors.withActor(ACTOR, (tx) => lockImportObservations(tx, id, [], wieder));
      expect(gefunden).toEqual([eins!.id, zwei!.id].sort());
    });

    it(
      "hält viele wieder gelieferte Umsätze fest",
      async () => {
        const { recordImportObservations } = await import("./import-observations.ts");
        await actors.withActor(ACTOR, async (tx) => {
          // Ohne Trigger und Fremdschlüssel, damit die Umsätze dazu nicht erst entstehen müssen
          await tx.execute(rawSql`set local session_replication_role = replica`);
          await recordImportObservations(tx, randomUUID(), ids);
        });
        expect((await sql`select count(*)::int as n from bank_import_transactions`)[0]!.n).toBe(UEBER_DER_GRENZE);
      },
      LAEUFT_LANGE,
    );

    it(
      "hält viele Konflikte eines abgelehnten Abrufs fest",
      async () => {
        const { MovementConflictError } = await import("./import-batch.ts");
        const { recordRefusedBatch } = await import("./import-konflikt.ts");
        const { id } = await account();
        // Acht Werte je Konflikt: ab 8.192 zu viele für eine Anweisung
        const conflicts = liste(8200, (i) => ({ movementId: ids[i]!, movement: bewegung(i) }));
        const input = {
          statement: { format: "enablebanking" as const, currency: "EUR", transactions: [], warnings: [] },
          source: { filename: "Abruf", sha256: "x" },
          eventOf: () => undefined,
        } as unknown as Parameters<typeof recordRefusedBatch>[2];
        await actors.withActor(ACTOR, async (tx) => {
          await tx.execute(rawSql`set local session_replication_role = replica`);
          await recordRefusedBatch(tx, id, input, new MovementConflictError("Konflikt", conflicts));
        });
        expect((await sql`select count(*)::int as n from import_conflicts`)[0]!.n).toBe(8200);
      },
      LAEUFT_LANGE,
    );

    it("gleicht viele PayPal-Umsätze mit der anderen Quelle ab", async () => {
      const { paypalDateiabgleich } = await import("./paypal-dateiabgleich.ts");
      expect((await actors.withActor(ACTOR, (tx) => paypalDateiabgleich(tx, randomUUID(), rows, "datei"))).size).toBe(0);
    });
  });
});
