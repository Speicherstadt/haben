import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Rechte der Quelle (#3562) unter gleichzeitigen Aufrufen und über Umwege: zwei Stornos, zwei Korrekturen und zwei
 * Mahnungen derselben Stufe zugleich ergeben je einen Beleg ohne Lücke in den Nummern; Stornos, Korrekturen und
 * Mahnungen anderer Rechnungen erreicht ein Token weder über ihre Id noch über den Pfad einer anderen Rechnung.
 */
describe.skipIf(!testDatabaseUrl)("Storno, Korrektur und Mahnung über die API: gleichzeitig und über Umwege (#3562)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let integrity: typeof import("../auswertungen/integrity.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.HABEN_SCHEDULER = "off";
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    integrity = await import("../auswertungen/integrity.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-15T10:00:00Z") });
    await leeren(sql)`truncate seals, audit_log, audit_chain, webhook_deliveries, webhooks, mcp_calls, mcp_tokens, mail_log, mail_settings,
      dunnings, journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices, invoice_number_counters, contact_versions, contacts,
      company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, kontenrahmen, dunning)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 'SKR03',
              '{"baseRate": 127, "fees": {"1": 0, "2": 500, "3": 1000}, "deadlineDays": 10}')`;
    await mcp.setMcpEnabled(actor, true);
    contactId = (
      await stammdaten.createContact(actor, {
        kundennummer: "",
        name: "Erika Mustermann",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "erika@example.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
  }, 30_000);

  /** Festgeschriebene Rechnung vom 1. September über 20 € und 2 × 5 €, fällig am 15. */
  async function rechnung(externalId: string) {
    const input = rechnungen.draftSchema.parse({
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: "2026-09-01",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "regulaer",
      priceMode: "netto",
      lines: [
        { description: "Abo Grundgebühr September", quantity: 1000, unit: "Monat", unitPrice: 2_000, taxRate: 1900 },
        { description: "Zusatzmodul", quantity: 2000, unit: "Stk.", unitPrice: 500, taxRate: 1900 },
      ],
    });
    const draft = (await rechnungen.createDraftForReference(actor, input, { externalSource: "abo", externalId })).invoice;
    return rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  const token = async (scopes: string[]) =>
    (await mcp.createMcpToken({ name: "Abo-Plattform", days: 365, scopes: scopes as never, finalizeSource: "abo" }, new Date(), actor)).token;

  const request = (bearer: string, method: "GET" | "POST", path: string, body?: unknown) =>
    api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${bearer}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  const nummern = async () =>
    (await sql`select number_counter from invoices where number_counter is not null order by number_counter`).map((r) => Number(r.number_counter));

  async function pruefungOhneBefund() {
    const { problems, triggerHints } = await integrity.checkIntegrity();
    expect([...problems, ...triggerHints]).toEqual([]);
  }

  it("zwei Stornos zugleich: ein Storno, beide Antworten 200 mit demselben Beleg, Nummern lückenlos", async () => {
    const original = await rechnung("4711");
    const bearer = await token(["rechnungen:stornieren"]);
    const antworten = await Promise.all([1, 2].map(() => request(bearer, "POST", `/rechnungen/${original.id}/stornieren`)));
    const bodies = await Promise.all(antworten.map((r) => r.json()));
    expect(
      antworten.map((r) => r.status),
      JSON.stringify(bodies),
    ).toEqual([200, 200]);
    expect(new Set(bodies.map((b) => b.id)).size).toBe(1);
    expect(bodies.map((b) => b.storniert).sort()).toEqual([false, true]);
    expect(await sql`select id from invoices where kind = 'storno'`).toHaveLength(1);
    expect(await nummern()).toEqual([1, 2]);
    await pruefungOhneBefund();
  }, 60_000);

  it("zwei Korrekturen mit derselben Kennung zugleich: ein Beleg; mit verschiedenen Kennungen über den Rest hinaus: eine geht, die andere 422 ohne Lücke", async () => {
    const original = await rechnung("4711");
    const bearer = await token(["rechnungen:korrigieren"]);
    const korrigieren = (body: unknown) => request(bearer, "POST", `/rechnungen/${original.id}/korrigieren`, body);

    const gleich = await Promise.all([1, 2].map(() => korrigieren({ externalId: "g-1", lines: [{ position: 2 }] })));
    const gleichBodies = await Promise.all(gleich.map((r) => r.json()));
    expect(
      gleich.map((r) => r.status),
      JSON.stringify(gleichBodies),
    ).toEqual([200, 200]);
    expect(new Set(gleichBodies.map((b) => b.id)).size).toBe(1);
    expect(gleichBodies.map((b) => b.korrigiert).sort()).toEqual([false, true]);

    // Rest 20 € netto: zwei Gutschriften über je 15 € zugleich mindern die Rechnung unter 0, nur eine darf durch
    const verschieden = await Promise.all(["g-2", "g-3"].map((externalId) => korrigieren({ externalId, lines: [{ position: 1, unitPrice: 1_500 }] })));
    const verschiedenBodies = await Promise.all(verschieden.map((r) => r.json()));
    expect(verschieden.map((r) => r.status).sort(), JSON.stringify(verschiedenBodies)).toEqual([200, 422]);
    expect(await sql`select id from invoices where kind = 'korrektur'`).toHaveLength(2);
    // Keine Entwürfe bleiben zurück, die Nummern laufen ohne Lücke weiter
    expect(await sql`select id from invoices where status = 'draft'`).toHaveLength(0);
    expect(await nummern()).toEqual([1, 2, 3]);
    await pruefungOhneBefund();
  }, 60_000);

  it("zwei Mahnungen derselben Stufe zugleich: eine Mahnung", async () => {
    const original = await rechnung("4711");
    const bearer = await token(["rechnungen:mahnen"]);
    const antworten = await Promise.all([1, 2].map(() => request(bearer, "POST", `/rechnungen/${original.id}/mahnungen`, { level: 1 })));
    const bodies = await Promise.all(antworten.map((r) => r.json()));
    expect(
      antworten.map((r) => r.status),
      JSON.stringify(bodies),
    ).toEqual([200, 200]);
    expect(new Set(bodies.map((b) => b.id)).size).toBe(1);
    expect(bodies.map((b) => b.gemahnt).sort()).toEqual([false, true]);
    expect(await sql`select id from dunnings`).toHaveLength(1);
    // Eine frühere Stufe als die nächste geht wie in Haben nicht
    expect((await request(bearer, "POST", `/rechnungen/${original.id}/mahnungen`, { level: 3 })).status).toBe(200);
    expect((await request(bearer, "POST", `/rechnungen/${original.id}/mahnungen`, { level: 2 })).status).toBe(422);
    await pruefungOhneBefund();
  }, 60_000);

  it("über Umwege: Storno und Korrektur per Id stornieren, korrigieren oder mahnen 422; Mahnung einer anderen Rechnung nicht über deren Pfad", async () => {
    const erste = await rechnung("4711");
    const zweite = await rechnung("4712");
    const bearer = await token(["rechnungen:stornieren", "rechnungen:korrigieren", "rechnungen:mahnen", "rechnungen:lesen"]);

    const korrektur = await (await request(bearer, "POST", `/rechnungen/${erste.id}/korrigieren`, { externalId: "g-1", lines: [{ position: 2 }] })).json();
    expect(korrektur).toMatchObject({ kind: "korrektur", externalSource: "abo" });
    // Die Korrektur trägt die Quelle, ist aber keine Rechnung: weder stornieren noch korrigieren noch mahnen
    expect((await request(bearer, "POST", `/rechnungen/${korrektur.id}/stornieren`)).status).toBe(422);
    expect((await request(bearer, "POST", `/rechnungen/${korrektur.id}/korrigieren`, { externalId: "g-2" })).status).toBe(422);
    expect((await request(bearer, "POST", `/rechnungen/${korrektur.id}/mahnungen`, { level: 1 })).status).toBe(422);

    const mahnung = await (await request(bearer, "POST", `/rechnungen/${zweite.id}/mahnungen`, { level: 1 })).json();
    expect((await request(bearer, "GET", `/rechnungen/${zweite.id}/mahnungen/${mahnung.id}/pdf`)).status).toBe(200);
    expect((await request(bearer, "GET", `/rechnungen/${erste.id}/mahnungen/${mahnung.id}/pdf`)).status).toBe(404);

    const storno = await (await request(bearer, "POST", `/rechnungen/${erste.id}/stornieren`)).json();
    expect(storno).toMatchObject({ kind: "storno", storniert: true });
    // Das Storno selbst (ohne Quelle) und die stornierte Rechnung: kein zweites Storno, keine Korrektur, keine Mahnung
    expect((await request(bearer, "POST", `/rechnungen/${storno.id}/stornieren`)).status).toBe(422);
    expect((await request(bearer, "POST", `/rechnungen/${storno.id}/korrigieren`, { externalId: "g-3" })).status).toBe(422);
    expect((await request(bearer, "POST", `/rechnungen/${erste.id}/korrigieren`, { externalId: "g-4", lines: [{ position: 1 }] })).status).toBe(422);
    expect((await request(bearer, "POST", `/rechnungen/${erste.id}/mahnungen`, { level: 1 })).status).toBe(422);
    expect(await sql`select id from invoices where kind = 'storno'`).toHaveLength(2);
    expect(await sql`select id from dunnings`).toHaveLength(1);
    await pruefungOhneBefund();
  }, 60_000);

  it("ein Recht der Quelle liest nichts: ohne rechnungen:lesen kein GET", async () => {
    await rechnung("4711");
    const bearer = await token(["rechnungen:stornieren", "rechnungen:korrigieren", "rechnungen:mahnen"]);
    expect((await request(bearer, "GET", "/rechnungen")).status).toBe(403);
  });
});
