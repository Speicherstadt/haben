import { PgDialect } from "drizzle-orm/pg-core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { effectivePayment } from "./payment-history.ts";

type Plan = {
  "Node Type": string;
  "Relation Name"?: string;
  Alias?: string;
  "Actual Loops": number;
  Plans?: Plan[];
};

function belegeWiederholtLesen(plan: Plan): string[] {
  const wiederholt = plan["Node Type"] === "Seq Scan" && plan["Relation Name"] === "lexoffice_vouchers" && plan["Actual Loops"] > 1;
  return [...(wiederholt ? [`${plan.Alias}: ${plan["Actual Loops"]} Durchläufe`] : []), ...(plan.Plans ?? []).flatMap(belegeWiederholtLesen)];
}

describe.skipIf(!testDatabaseUrl)("Abfrage der sevDesk-Stornopaare (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30_000);

  afterAll(() => sql?.end());

  it("liest den Belegbestand für die Storno-Paarsuche ohne vollständigen Scan je Stornokandidat", async () => {
    const [importZeile] = await sql<
      { id: string }[]
    >`insert into lexoffice_imports (status, progress, source) values ('fertig', '{}'::jsonb, 'sevdesk') returning id`;
    const importId = importZeile!.id;
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, payment, raw)
      select 'invoice/' || n, 'sevdesk', ${importId}, 'invoice', 'einnahme', 'RE-' || n, '2025-03-10', 'paid', 10000, 1900, 11900,
        '[]'::jsonb, '[]'::jsonb, '{"items":[],"openAmount":0}'::jsonb, '{"invoiceType":"RE","paidAmount":0}'::jsonb
      from generate_series(1, 1800) n`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, payment, raw)
      select 'storno/' || n, 'sevdesk', ${importId}, 'creditnote', 'einnahme', 'SR-' || n, '2025-04-10', 'paid', -10000, -1900, -11900,
        '[]'::jsonb, '[]'::jsonb, '{"items":[],"openAmount":0}'::jsonb,
        jsonb_build_object('invoiceType', 'SR', 'paidAmount', 0, 'origin', jsonb_build_object('id', n::text, 'objectName', 'Invoice'))
      from generate_series(1, 18) n`;
    // Auch ein SR, das selbst kein gültiger Stornokandidat ist, macht den sevDesk-Ursprung mehrdeutig.
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, payment, raw)
      values ('fehlerhaft/18', 'sevdesk', ${importId}, 'invoice', 'einnahme', 'SR-FEHLER', '2025-04-10', 'paid', -1, 0, -1,
        '[]'::jsonb, '[]'::jsonb, '{"items":[],"openAmount":0}'::jsonb, '{"invoiceType":"sr","origin":{"id":"18"}}'::jsonb)`;
    await sql`analyze lexoffice_vouchers`;

    const ausdruck = new PgDialect().sqlToQuery(effectivePayment("v")).sql;
    const abfrage = `select v.lexoffice_id, ${ausdruck} as payment from lexoffice_vouchers v`;
    await sql.begin(async (tx) => {
      await tx`set local jit = off`;
      const [zeile] = await tx.unsafe<{ "QUERY PLAN": [{ Plan: Plan }] }[]>(`explain (analyze, buffers, format json) ${abfrage}`);
      const [{ Plan: plan }] = zeile!["QUERY PLAN"];
      expect(belegeWiederholtLesen(plan)).toEqual([]);

      const payments = await tx.unsafe(abfrage);
      const storniert = payments.filter(({ payment }) => payment.history === "storno");
      expect(storniert).toHaveLength(34);
      expect(storniert.some(({ lexoffice_id }) => lexoffice_id === "invoice/18" || lexoffice_id === "storno/18")).toBe(false);
      expect(storniert[0]!.payment).toMatchObject({ status: "cancelled", cancelledOn: "2025-04-10", items: [] });
    });
  });
});
