import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

/* Die Server Functions der Darlehensseite mit ersetzter HTTP-Laufzeit gegen Postgres: Laden, Unterlagen und wer im Audit-Log steht (#325) */
vi.mock("@tanstack/react-start", () => {
  type Validator = z.ZodType | ((data: unknown) => unknown);
  const pruefen = (validator: Validator, data: unknown) => (typeof validator === "function" ? validator(data) : validator.parse(data));
  const handler = (validator?: Validator) => (h: (args: object) => unknown) => async (args: { data?: unknown }) =>
    h({ ...args, data: validator ? pruefen(validator, args.data) : undefined });
  return { createServerFn: () => ({ middleware: () => ({ validator: (validator: Validator) => ({ handler: handler(validator) }), handler: handler() }) }) };
});
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

const aufrufen = <T>(fn: unknown, wer: string, data: unknown) => (fn as (args: object) => Promise<T>)({ data, context: { user: { id: wer } } });

describe.skipIf(!testDatabaseUrl)("Darlehensseite über die Server Functions (Postgres, #325)", () => {
  let sql: postgres.Sql;
  let fns: typeof import("./loan-files.ts");
  let darlehen: typeof import("./darlehen.ts");
  let loanId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    fns = await import("./loan-files.ts");
    darlehen = await import("./darlehen.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate loan_files, loans, cost_centers, company, audit_log cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist')`;
    loanId = (await sql<{ id: string }[]>`insert into loans (name, lender, term, purpose) values ('Hausbank', 'bank', 'ohne', 'betrieb') returning id`)[0]!.id;
  });

  const formular = (felder: Record<string, string | File>) => {
    const form = new FormData();
    for (const [name, wert] of Object.entries(felder)) form.set(name, wert);
    return form;
  };
  const datei = () => new File(["%PDF-1.7\nvertrag\n%%EOF"], "vertrag.pdf", { type: "application/pdf" });
  const alles = () => ({ loanId, file: datei(), label: "Darlehensvertrag", date: "2026-03-01" });

  it("liefert Kostenstellen und eigene Konten mit, aus denen die Seite die Vorgaben beim Namen nennt", async () => {
    const seite = () => aufrufen<{ kostenstellen: { code: string }[]; ownAccounts: unknown[] }>(darlehen.getLoan, "liest", loanId);
    expect(await seite()).toMatchObject({ loan: { defaultKost1Id: null, interestOwnAccountId: null }, kostenstellen: [], ownAccounts: [] });
    await sql`insert into cost_centers (dimension, code, name, created_by) values ('kost1', 'KREDIT', 'Finanzierung', 'test')`;
    expect((await seite()).kostenstellen.map((k) => k.code)).toEqual(["KREDIT"]);
  });

  it("lädt das Darlehen mit seinen Unterlagen; Hochladen, Ändern und Löschen tragen den angemeldeten Namen", async () => {
    await aufrufen(fns.uploadLoanFile, "laedt-hoch", formular(alles()));
    const seite = await aufrufen<{ loan: { name: string }; files: { id: string }[] }>(darlehen.getLoan, "liest", loanId);
    expect(seite).toMatchObject({ loan: { name: "Hausbank", bestand: 0 }, zahlungen: [], files: [{ label: "Darlehensvertrag", filename: "vertrag.pdf" }] });
    const id = seite.files[0]!.id;
    const aendern = { id, input: { label: "Kreditvertrag", date: "2026-03-01" } };
    expect(await aufrufen(fns.saveLoanFile, "aendert", aendern)).toEqual({ found: true });
    expect(await aufrufen(fns.deleteLoanFileFn, "loescht", { id })).toEqual({ found: true });
    expect(await aufrufen(fns.saveLoanFile, "aendert", aendern)).toEqual({ found: false });
    const log = await sql`select action, actor from audit_log where table_name = 'loan_files' order by seq`;
    expect(log.map((zeile) => [zeile.action, zeile.actor])).toEqual([
      ["INSERT", "laedt-hoch"],
      ["UPDATE", "aendert"],
      ["DELETE", "loescht"],
    ]);
  });

  it("nennt beim Hochladen, was fehlt", async () => {
    const hochladen = (felder: Record<string, string | File>) => aufrufen(fns.uploadLoanFile, "laedt-hoch", formular(felder));
    await expect(hochladen({ ...alles(), loanId: "x" })).rejects.toThrow("Darlehen fehlt.");
    await expect(hochladen({ ...alles(), file: "vertrag.pdf" })).rejects.toThrow("Keine Datei ausgewählt.");
    await expect(hochladen({ ...alles(), label: " " })).rejects.toThrow("Bezeichnung fehlt");
    expect(await sql`select id from loan_files`).toHaveLength(0);
  });

  it("gibt für ein unbekanntes Darlehen und eine kaputte Adresse „nicht gefunden“ zurück", async () => {
    await expect(aufrufen(darlehen.getLoan, "liest", crypto.randomUUID())).rejects.toMatchObject({ isNotFound: true });
    await expect(aufrufen(darlehen.getLoan, "liest", "kaputt")).rejects.toMatchObject({ isNotFound: true });
  });
});
