import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Eine über die REST-API aktivierte Vorlage mit mode festschreiben bucht im Lauf wie eine in Haben aktivierte: Forderung,
 * Erlös und Umsatzsteuer (Soll) bzw. Umsatzsteuer nicht fällig (Ist), für SKR03 und SKR04. Danach sind Kette und Siegel
 * ohne Befund (Prüfung aus auswertungen/integrity.ts).
 */
describe.skipIf(!testDatabaseUrl)("REST-API: per API aktivierte Vorlage bucht im Lauf (Postgres)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let auswertungen: typeof import("../auswertungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const quelle = "abo-plattform";

  // Forderung, Erlös 19 %, Umsatzsteuer 19 % (Soll) und nicht fällige Umsatzsteuer 19 % (Ist), wie in rechnungen/rabatte.test.ts
  const ACCOUNTS = {
    SKR03: { forderung: "1400", erloes: "8400", soll: "1776", ist: "1766" },
    SKR04: { forderung: "1200", erloes: "4400", soll: "3806", ist: "3816" },
  } as const;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-02T12:00:00Z") });
    sql = await setupTestDb();
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    auswertungen = await import("../auswertungen/index.ts");
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
  }, 30_000);

  afterAll(async () => {
    vi.useRealTimers();
    await sql?.end();
  });

  function call(token: string, method: string, requestPath: string, body?: object) {
    return api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${requestPath}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "soll" | "ist") {
    // Mit Siegeln und neuer Kette: Siegel früherer Fälle ohne ihre Rechnungen wären sonst ein Befund
    await leeren(sql)`truncate seals, audit_log, audit_chain, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters,
      recurring_invoices, mcp_tokens, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', ${versteuerung}, ${kontenrahmen})`;
    await mcp.setMcpEnabled(actor, true);
  }

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["soll", "ist"] as const) {
      it(`${kontenrahmen}, ${versteuerung === "soll" ? "Soll" : "Ist"}: festgeschrieben, gebucht und gesiegelt, Prüfung ohne Befund`, async () => {
        await reset(kontenrahmen, versteuerung);
        const anlegen = (
          await mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["kontakte:schreiben", "rechnungen:vorlagen-anlegen"] }, new Date(), actor)
        ).token;
        const kunde = await call(anlegen, "POST", "/kontakte", { name: "Erika Mustermann", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg" });
        const vorlage = await call(anlegen, "POST", "/rechnungen/wiederkehrend", {
          name: "Abo",
          contactId: (await kunde.json()).id,
          nextDate: "2026-03-02",
          recurrence: "P1M",
          externalSource: quelle,
          lines: [{ description: "Abo {monat} {jahr}", quantity: 1000, unit: "Stk.", unitPrice: 5000, taxRate: 1900 }],
        });
        expect(vorlage.status).toBe(201);
        const { id } = await vorlage.json();
        const aktivieren = (
          await mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["rechnungen:vorlagen-aktivieren"], finalizeSource: quelle }, new Date(), actor)
        ).token;
        expect((await call(aktivieren, "POST", `/rechnungen/wiederkehrend/${id}/aktivieren`, { mode: "festschreiben" })).status).toBe(200);

        expect(await rechnungen.runDueRecurring("2026-03-02", kleinunternehmerStand)).toMatchObject({ created: 1, finalized: 1, errors: [] });
        const [rechnung] = (await rechnungen.getRecurring(id))!.invoices;
        expect(rechnung).toMatchObject({ status: "final", gross: 5950, recurringDate: "2026-03-02" });
        const a = ACCOUNTS[kontenrahmen];
        // Saldo je Konto über alle Buchungen der Rechnung. Bei Soll entsteht die Steuer mit dem Ende des Leistungszeitraums
        // (servicePeriod laufend: März), Haben bucht dafür über das Konto der nicht fälligen Steuer um
        const salden = await sql`select l.account, sum(l.debit - l.credit)::int as saldo, count(distinct e.id)::int as buchungen
          from journal_lines l join journal_entries e on e.id = l.entry_id
          where e.source_id = ${rechnung!.id} group by l.account having sum(l.debit - l.credit) <> 0 order by l.account`;
        expect(salden.map((l) => [l.account, l.saldo])).toEqual(
          [
            [a.forderung, 5950],
            [a[versteuerung], -950],
            [a.erloes, -5000],
          ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
        );
        const tage = await sql`select distinct e.date from journal_entries e where e.source_id = ${rechnung!.id}`;
        expect(tage.map((t) => t.date)).toEqual([versteuerung === "soll" ? "2026-03-31" : "2026-03-02"]);
        const [siegel] = await sql`select count(*)::int as n from seals where table_name = 'invoices' and row_id = ${rechnung!.id}`;
        expect(siegel!.n).toBe(1);

        const pruefung = await auswertungen.checkIntegrity();
        expect([...pruefung.problems, ...pruefung.triggerHints]).toEqual([]);
        expect(pruefung.abgleich.abweichungen).toEqual([]);
      }, 60_000);
    }
  }
});
