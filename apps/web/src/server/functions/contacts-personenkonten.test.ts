import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

/* Die Server Functions des Kontaktformulars mit ersetzter HTTP-Laufzeit gegen Postgres: „Nummer vergeben“ kommt beim Speichern an (#1439) */
vi.mock("@tanstack/react-start", () => {
  const handler = (schema?: z.ZodType) => (h: (args: object) => unknown) => async (args: { data?: unknown }) =>
    h({ ...args, data: schema ? schema.parse(args.data) : undefined });
  return { createServerFn: () => ({ middleware: () => ({ validator: (schema: z.ZodType) => ({ handler: handler(schema) }), handler: handler() }) }) };
});
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

type Aufruf<T> = (args: { data?: unknown; context: unknown }) => Promise<T>;

describe.skipIf(!testDatabaseUrl)("Kontaktformular speichern mit „Nummer vergeben“ (Postgres, #1439)", () => {
  let sql: postgres.Sql;
  let fns: typeof import("./contacts.ts");
  const context = { user: { id: "test-user" } };
  const contact = {
    kundennummer: "",
    name: "Papier Nord GmbH",
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    isCustomer: true,
    isSupplier: true,
  };
  const speichern = (data: object) => (fns.saveContact as unknown as Aufruf<{ id: string }>)({ data, context });
  const inhaber = (rolle: string, nummer: number) => (fns.getPersonenkontoInhaber as unknown as Aufruf<string | null>)({ data: { rolle, nummer }, context });
  const nummern = async (id: string) => (await sql`select debitor_nr, kreditor_nr from contacts where id = ${id}`)[0];

  beforeAll(async () => {
    sql = await setupTestDb();
    fns = await import("./contacts.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate datev_personenkonten, reserved_ledger_accounts, contact_versions, contacts, company, journal_entries cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  it("vergibt beim Anlegen die Nummer der gewünschten Rolle", async () => {
    const { id } = await speichern({ id: null, contact, personenkonten: ["kreditor"] });
    expect(await nummern(id)).toEqual({ debitor_nr: null, kreditor_nr: 70000 });
  });

  it("vergibt sie auch an einem vorhandenen Kontakt; ohne den Wunsch bleibt er ohne Nummer", async () => {
    const { id } = await speichern({ id: null, contact });
    expect(await nummern(id)).toEqual({ debitor_nr: null, kreditor_nr: null });
    await speichern({ id, contact, personenkonten: ["debitor"] });
    expect(await nummern(id)).toEqual({ debitor_nr: 10000, kreditor_nr: null });
  });

  it("findet den Kontakt zu einer doppelten Nummer nur in ihrer Rolle, auch einen archivierten", async () => {
    const { id } = await speichern({ id: null, contact: { ...contact, debitorNr: 10042, kreditorNr: 70042 } });
    const { id: anderer } = await speichern({ id: null, contact: { ...contact, name: "Anderer GmbH", debitorNr: 10043 } });
    await sql`update contacts set archived_at = now() where id = ${id}`;
    expect([await inhaber("debitor", 10042), await inhaber("kreditor", 70042), await inhaber("debitor", 10043)]).toEqual([id, id, anderer]);
    expect(await inhaber("debitor", 70042)).toBeNull();
  });

  it("fragt den Kontakt nur zu Nummern aus den Bereichen der Personenkonten ab, statt mit einem Fehler der Datenbank zu enden", async () => {
    // Ganze Zahlen ab 2³¹ passen nicht in die Spalte
    for (const nummer of [3_000_000_000, 100_000, 9_999, -70_000]) {
      await expect(inhaber("kreditor", nummer), String(nummer)).rejects.toMatchObject({ issues: [{ path: ["nummer"] }] });
    }
    expect([await inhaber("debitor", 10_000), await inhaber("kreditor", 99_999)]).toEqual([null, null]);
  });
});
