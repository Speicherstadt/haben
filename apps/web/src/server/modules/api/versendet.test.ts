import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Versand über die REST-API melden (#4536): Ein anderes Programm hat die Rechnung verschickt, Haben setzt die Markierung
 * „als versendet“ (#4488) und sendet und bucht dabei nichts. Alle Rechnungen hier sind erfunden.
 */

const pdf = (marker: string) => new TextEncoder().encode(`%PDF-1.4\n% ${marker}\n%%EOF\n`);

describe.skipIf(!testDatabaseUrl)("REST-API: Versand melden (Postgres)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let belege: typeof import("../belege/index.ts");
  let uebernahme: typeof import("../belege/rechnung-uebernommen.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let storage: typeof import("../../storage.ts");
  let withActor: typeof import("../../db/actor.ts").withActor;
  let rechnungPdf: Uint8Array<ArrayBuffer>;
  let stornoPdf: Uint8Array<ArrayBuffer>;
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    belege = await import("../belege/index.ts");
    storage = await import("../../storage.ts");
    ({ withActor } = await import("../../db/actor.ts"));
    uebernahme = await import("../belege/rechnung-uebernommen.ts");
    rechnungen = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    rechnungPdf = new Uint8Array((await buildEInvoice(sampleDocument())).pdf);
    stornoPdf = new Uint8Array((await buildEInvoice({ ...sampleDocument({ kind: "storno" }), corrects: { number: "2026-034", issueDate: "2026-10-02" } })).pdf);
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, inbox_outgoing, manual_dispatches, write_offs, allocations, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, cost_centers, company, lexoffice_vouchers, lexoffice_imports cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', 'soll', 'SKR03', 14, '[]'::jsonb)`;
    ({ id: contactId } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Musterkunde GmbH",
      strasse: "Marktplatz 3",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    }));
  });

  type Scope = import("../mcp/index.ts").TokenScope;
  type Json = Record<string, unknown> & { error?: { code: string; message: string; issues?: { path: string; message: string }[] } };

  async function token(scopes: Scope[]) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "Webshop", days: 30, scopes }, new Date(), actor)).token;
  }
  const melder = () => token(["rechnungen:versand-melden"]);
  const shop = () => token(["rechnungen:extern"]);

  async function send(tokenValue: string, method: string, path: string, body?: unknown) {
    const form = body instanceof FormData;
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${tokenValue}`, ...(body && !form ? { "Content-Type": "application/json" } : {}) },
        body: form ? body : body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, json: (await response.json()) as Json };
  }

  function einliefern(tokenValue: string, file: Uint8Array<ArrayBuffer>, angaben?: Record<string, unknown>) {
    const form = new FormData();
    form.append("datei", new File([file], "Rechnung.pdf"));
    if (angaben) form.append("angaben", JSON.stringify(angaben));
    return send(tokenValue, "POST", "/rechnungen/extern", form);
  }

  const entwurf = () =>
    rechnungen.createDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std.", unitPrice: 10_000, taxRate: 1900 }],
    });
  const festgeschrieben = async () => {
    const draft = await entwurf();
    await rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    return draft.id;
  };

  const markierungen = () => sql`select invoice_id, sent_on::text as sent_on, channel from manual_dispatches`;
  const buchungen = async () => (await sql`select count(*)::int as n from journal_lines`)[0]!.n as number;

  /** Übernimmt eine wartende Datei wie das Formular; `postfach: null` = dieselbe Datei direkt hochgeladen */
  async function uebernehmen(
    file: Uint8Array<ArrayBuffer>,
    postfach: string | null,
    vorDemCommit?: () => Promise<void>,
    vorDemAbschluss?: () => Promise<void>,
  ) {
    const datei = { bytes: file, filename: "Rechnung.pdf", mimeType: "application/pdf" };
    const vorschlag = await rechnungen.foreignInvoiceProposal(datei);
    const angaben = {
      ...vorschlag,
      contactId,
      number: vorschlag.number || "SHOP-1001",
      issueDate: vorschlag.issueDate || "2026-09-25",
      dueDate: vorschlag.dueDate || "2026-10-09",
      taxes: vorschlag.taxes.length ? vorschlag.taxes : [{ rate: 1900 as const, net: 10_000, tax: 1_900 }],
    };
    const abschluss = uebernahme.rechnungUebernommen(actor, { postfach });
    const danach: typeof abschluss = async (tx, invoiceId) => {
      await vorDemAbschluss?.();
      await abschluss(tx, invoiceId);
      await vorDemCommit?.();
    };
    return (await rechnungen.adoptForeignInvoiceFile(actor, angaben, datei, kleinunternehmerStand, danach)).id;
  }

  describe("eigene Rechnung: POST /rechnungen/{id}/versendet", () => {
    it("markiert mit Weg „email“, ohne zu buchen; die Antworten nennen die Markierung, ein zweiter Aufruf ersetzt sie", async () => {
      const id = await festgeschrieben();
      const t = await melder();
      expect((await send(t, "GET", `/rechnungen/${id}`)).json).toMatchObject({ sentOn: null, sentChannel: null });
      const vorher = await buchungen();

      const erste = await send(t, "POST", `/rechnungen/${id}/versendet`, { sentOn: "2026-09-03" });
      expect(erste).toMatchObject({ status: 200, json: { id, sentOn: "2026-09-03", sentChannel: "email" } });
      const zweite = await send(t, "POST", `/rechnungen/${id}/versendet`, { sentOn: "2026-09-04", sentChannel: "post" });
      expect(zweite).toMatchObject({ status: 200, json: { sentOn: "2026-09-04", sentChannel: "post" } });

      expect(await markierungen()).toEqual([{ invoice_id: id, sent_on: "2026-09-04", channel: "post" }]);
      const liste = await send(t, "GET", "/rechnungen");
      expect(liste.json.data).toEqual([expect.objectContaining({ id, sentOn: "2026-09-04", sentChannel: "post" })]);
      expect(await buchungen()).toBe(vorher);
      const [audit] = await sql`select actor from audit_log where table_name = 'manual_dispatches' order by seq desc limit 1`;
      expect(audit!.actor).toMatch(/^api:[0-9a-f-]{36}:Webshop$/);
    });

    it("braucht das Recht rechnungen:versand-melden; andere Schreibrechte reichen nicht", async () => {
      const id = await festgeschrieben();
      for (const scope of ["rechnungen:lesen", "rechnungen:entwuerfe", "rechnungen:extern"] as const) {
        const antwort = await send(await token([scope]), "POST", `/rechnungen/${id}/versendet`, { sentOn: "2026-09-03" });
        expect(antwort.status).toBe(403);
        expect(antwort.json.error!.message).toContain("rechnungen:versand-melden");
      }
      expect(await markierungen()).toHaveLength(0);
    });

    it("unbekannt 404, Entwurf 409, Storno 422", async () => {
      const t = await melder();
      const body = { sentOn: "2026-09-03" };
      expect((await send(t, "POST", "/rechnungen/00000000-0000-4000-8000-000000000000/versendet", body)).status).toBe(404);
      expect((await send(t, "POST", `/rechnungen/${(await entwurf()).id}/versendet`, body)).status).toBe(409);
      const storno = await rechnungen.cancelInvoice(actor, await festgeschrieben(), "2026-09-05");
      expect((await send(t, "POST", `/rechnungen/${storno.id}/versendet`, body)).status).toBe(422);
      expect(await markierungen()).toHaveLength(0);
    });

    it("ein Datum in der Zukunft, ungültig oder fehlend ergibt 422 am Feld sentOn, ein unbekannter Weg 400", async () => {
      const id = await festgeschrieben();
      const t = await melder();
      for (const body of [{ sentOn: "2999-01-01" }, { sentOn: "03.09.2026" }, {}]) {
        const antwort = await send(t, "POST", `/rechnungen/${id}/versendet`, body);
        expect(antwort.status).toBe(422);
        expect(antwort.json.error!.issues).toEqual([{ path: "sentOn", message: expect.any(String) }]);
      }
      expect((await send(t, "POST", `/rechnungen/${id}/versendet`, { sentOn: "2026-09-03", sentChannel: "fax" })).status).toBe(400);
      expect(await markierungen()).toHaveLength(0);
    });

    it("eine beim Umzug übernommene Rechnung lässt sich nicht markieren (422)", async () => {
      const draft = await entwurf();
      const [lauf] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{}'::jsonb, 'lexoffice') returning id`;
      const [beleg] = await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, type, direction, date, status, net, tax, gross, taxes, categories, raw)
        values ('umzug-1', ${lauf!.id as string}, 'invoice', 'einnahme', '2026-09-01', 'open', 10000, 1900, 11900, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)
        returning id`;
      await sql`update invoices set lexoffice_voucher_id = ${beleg!.id as string} where id = ${draft.id}`;
      await rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
      const antwort = await send(await melder(), "POST", `/rechnungen/${draft.id}/versendet`, { sentOn: "2026-09-03" });
      expect(antwort.status).toBe(422);
      expect(antwort.json.error!.message).toMatch(/Umzug/);
    });
  });

  describe("Fremdrechnung: POST /rechnungen/extern/{id}/versendet und angaben.sentOn", () => {
    it("wartend: merkt sich die Meldung und setzt sie beim Übernehmen; danach wirkt derselbe Aufruf auf die Rechnung", async () => {
      const t = await shop();
      const { json } = await einliefern(t, pdf("wartend"));
      const eintrag = json.id as string;
      expect(json).toMatchObject({ sentOn: null, sentChannel: null });

      const gemeldet = await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" });
      expect(gemeldet).toMatchObject({ status: 200, json: { id: eintrag, status: "offen", sentOn: "2026-09-26", sentChannel: "email" } });
      expect(await markierungen()).toHaveLength(0);

      const invoiceId = await uebernehmen(pdf("wartend"), eintrag);
      expect(await markierungen()).toEqual([{ invoice_id: invoiceId, sent_on: "2026-09-26", channel: "email" }]);
      expect((await send(t, "GET", `/rechnungen/extern/${eintrag}`)).json).toMatchObject({ status: "uebernommen", sentOn: "2026-09-26" });

      const neu = await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-27", sentChannel: "post" });
      expect(neu).toMatchObject({ status: 200, json: { status: "uebernommen", sentOn: "2026-09-27", sentChannel: "post" } });
      expect(await markierungen()).toEqual([{ invoice_id: invoiceId, sent_on: "2026-09-27", channel: "post" }]);
    });

    it("verworfen 409, unbekannt 404, Storno 422", async () => {
      const t = await shop();
      const body = { sentOn: "2026-09-26" };
      const verworfen = (await einliefern(t, pdf("verworfen"))).json.id as string;
      await belege.discardOutgoing(actor, verworfen);
      expect((await send(t, "POST", `/rechnungen/extern/${verworfen}/versendet`, body)).status).toBe(409);
      expect((await send(t, "POST", "/rechnungen/extern/00000000-0000-4000-8000-000000000000/versendet", body)).status).toBe(404);
      const storno = (await einliefern(t, stornoPdf)).json.id as string;
      expect((await send(t, "POST", `/rechnungen/extern/${storno}/versendet`, body)).status).toBe(422);
      expect((await einliefern(t, new Uint8Array(await buildStorno("2026-099")), body)).status).toBe(422);
    });

    const buildStorno = async (number: string) =>
      (await buildEInvoice({ ...sampleDocument({ kind: "storno", number }), corrects: { number: "2026-001", issueDate: "2026-10-02" } })).pdf;

    it.each([
      ["ohne E-Rechnung", () => pdf("angaben")],
      ["mit E-Rechnung", () => rechnungPdf],
    ])("angaben.sentOn beim Einliefern, Datei %s: Nach dem Übernehmen steht die Rechnung als versendet da", async (_name, datei) => {
      const t = await shop();
      const { status, json } = await einliefern(t, datei(), { sentOn: "2026-09-26" });
      expect(status).toBe(201);
      expect(json).toMatchObject({ sentOn: "2026-09-26", sentChannel: "email" });
      const invoiceId = await uebernehmen(datei(), json.id as string);
      expect(await markierungen()).toEqual([{ invoice_id: invoiceId, sent_on: "2026-09-26", channel: "email" }]);
    });

    it("angaben.sentOn in der Zukunft oder ungültig: 422, nichts wird abgelegt", async () => {
      const t = await shop();
      for (const sentOn of ["2999-01-01", "26.09.2026"]) {
        const antwort = await einliefern(t, pdf("zukunft"), { sentOn });
        expect(antwort.status).toBe(422);
        expect(antwort.json.error!.issues).toEqual([{ path: "angaben.sentOn", message: expect.any(String) }]);
      }
      expect(await sql`select id from inbox_outgoing`).toHaveLength(0);
    });

    it("dieselbe Datei direkt in Haben hochgeladen und übernommen: Die Meldung geht nicht verloren", async () => {
      const t = await shop();
      await einliefern(t, pdf("direkt"), { sentOn: "2026-09-26" });
      const invoiceId = await uebernehmen(pdf("direkt"), null);
      expect(await markierungen()).toEqual([{ invoice_id: invoiceId, sent_on: "2026-09-26", channel: "email" }]);
    });

    it("meldet das Programm erst nach dem direkten Hochladen und Übernehmen, wirkt die Meldung auf die Rechnung", async () => {
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("spaet"))).json.id as string;
      const invoiceId = await uebernehmen(pdf("spaet"), null);
      const gemeldet = await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" });
      expect(gemeldet).toMatchObject({ status: 200, json: { sentOn: "2026-09-26", sentChannel: "email" } });
      expect(await markierungen()).toEqual([{ invoice_id: invoiceId, sent_on: "2026-09-26", channel: "email" }]);
    });

    it("nur über die API Eingeliefertes: Was aus Haben stammt, bleibt samt Notiz unberührt (409)", async () => {
      const { row } = await belege.einliefernAusBeleg(actor, { bytes: pdf("hochgeladen"), filename: "h.pdf" }, { sender: "Beleg", angaben: {} });
      const invoiceId = await uebernehmen(pdf("hochgeladen"), row.id);
      await rechnungen.markDispatched(actor, { invoiceId, sentOn: "2026-09-25", channel: "post", note: "Einschreiben" }, "2026-10-01");
      const antwort = await send(await shop(), "POST", `/rechnungen/extern/${row.id}/versendet`, { sentOn: "2026-09-26" });
      expect(antwort.status).toBe(409);
      expect(await sql`select channel, note from manual_dispatches`).toEqual([{ channel: "post", note: "Einschreiben" }]);
    });

    it("sentOn allein belegt nichts vor: Ohne E-Rechnung bleibt der Hinweis, von Hand einzutragen", async () => {
      const { json } = await einliefern(await shop(), pdf("hinweis"), { sentOn: "2026-09-26" });
      expect((json.hinweise as string[]).join(" ")).toMatch(/von Hand eintragen/);
    });

    it("trifft über die Datei nur Fremdrechnungen: Das PDF einer Haben-Rechnung ändert deren Markierung nicht", async () => {
      const id = await festgeschrieben();
      await rechnungen.markDispatched(actor, { invoiceId: id, sentOn: "2026-09-25", channel: "post", note: "Einschreiben" }, "2026-10-01");
      const [row] = await sql<{ sha256: string }[]>`select pdf_sha256 as sha256 from invoices where id = ${id}`;
      const t = await shop();
      const eintrag = (await einliefern(t, new Uint8Array(await storage.loadFile(row!.sha256)))).json.id as string;
      await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" });
      expect(await sql`select channel, note from manual_dispatches`).toEqual([{ channel: "post", note: "Einschreiben" }]);
    });

    it("ein Datum, das die Datenbank nicht kennt (Jahr 0000), ist 422 und legt nichts ab", async () => {
      const sentOn = "0000-01-01";
      expect((await einliefern(await shop(), pdf("jahr0"), { sentOn })).status).toBe(422);
      expect(await sql`select id from inbox_outgoing`).toHaveLength(0);
      const id = await festgeschrieben();
      expect((await send(await melder(), "POST", `/rechnungen/${id}/versendet`, { sentOn })).status).toBe(422);
    });

    it("eine Meldung, während dieselbe Datei direkt hochgeladen wird, geht nicht verloren", async () => {
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("wettlauf"))).json.id as string;
      let meldung!: ReturnType<typeof send>;
      await uebernehmen(pdf("wettlauf"), null, async () => {
        meldung = send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" });
        await new Promise((resolve) => setTimeout(resolve, 1000));
      });
      expect((await meldung).status).toBe(200);
      expect(await markierungen()).toHaveLength(1);
    });

    it("Angaben nur mit Kostenstelle gelten weiter als vorbelegt", async () => {
      await sql`insert into cost_centers (dimension, code, name, created_by) values ('kost1', 'PV_1', 'Projekt 1', ${actor})`;
      const { json } = await einliefern(await shop(), pdf("kost"), { kost1: "PV_1" });
      expect((json.hinweise as string[]).join(" ")).toMatch(/sind vorbelegt/);
    });

    it("sentChannel ohne sentOn ist 422", async () => {
      const antwort = await einliefern(await shop(), pdf("weg"), { sentChannel: "post" });
      expect(antwort.status).toBe(422);
      expect(antwort.json.error!.issues).toEqual([{ path: "angaben.sentChannel", message: expect.any(String) }]);
    });

    it("ein Storno wird beim Übernehmen nie markiert", async () => {
      const id = await festgeschrieben();
      const { id: stornoId } = await rechnungen.cancelInvoice(actor, id, "2026-09-05");
      await withActor(actor, (tx) => rechnungen.meldungMarkieren(tx, stornoId, { sentOn: "2026-09-26" }));
      expect(await markierungen()).toHaveLength(0);
    });

    it.each([
      ["direkt hochgeladen", false],
      ["aus „Zu übernehmen“", true],
    ])("eine Meldung, während die Übernahme schon bucht (%s), führt zu keinem Deadlock", async (_weg, ausDemPostfach) => {
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("mitten"))).json.id as string;
      let meldung!: ReturnType<typeof send>;
      await uebernehmen(pdf("mitten"), ausDemPostfach ? eintrag : null, undefined, async () => {
        meldung = send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" });
        await new Promise((resolve) => setTimeout(resolve, 1000));
      });
      expect((await meldung).status).toBe(200);
      expect(await markierungen()).toHaveLength(1);
    });

    it("über die Datei bleibt eine in Haben gesetzte Markierung mit Notiz stehen (409)", async () => {
      const id = await uebernehmen(pdf("notiz"), null);
      await rechnungen.markDispatched(actor, { invoiceId: id, sentOn: "2026-09-25", channel: "post", note: "Einschreiben" }, "2026-10-01");
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("notiz"))).json.id as string;
      expect((await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" })).status).toBe(409);
      expect(await sql`select channel, note from manual_dispatches`).toEqual([{ channel: "post", note: "Einschreiben" }]);
    });

    it("nach dem Aufheben der Markierung nennt GET keinen Versand mehr", async () => {
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("aufgehoben"), { sentOn: "2026-09-26" })).json.id as string;
      await rechnungen.unmarkDispatched(actor, await uebernehmen(pdf("aufgehoben"), null));
      expect((await send(t, "GET", `/rechnungen/extern/${eintrag}`)).json).toMatchObject({ sentOn: null, sentChannel: null });
    });

    it("verworfen bleibt 409, auch wenn die Datei inzwischen eine Rechnung ist", async () => {
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("weg-damit"))).json.id as string;
      await belege.discardOutgoing(actor, eintrag);
      await uebernehmen(pdf("weg-damit"), null);
      expect((await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" })).status).toBe(409);
      expect(await markierungen()).toHaveLength(0);
    });

    it("erst direkt hochgeladen, dann mit angaben.sentOn eingeliefert: Die Rechnung steht als versendet da", async () => {
      const invoiceId = await uebernehmen(pdf("danach"), null);
      const { status, json } = await einliefern(await shop(), pdf("danach"), { sentOn: "2026-09-26" });
      expect(status).toBe(201);
      expect(json).toMatchObject({ sentOn: "2026-09-26", sentChannel: "email" });
      expect(await markierungen()).toEqual([{ invoice_id: invoiceId, sent_on: "2026-09-26", channel: "email" }]);
    });

    it.each(["planned", "sending"])("mit geplanter E-Mail (%s) markiert angaben.sentOn die direkt hochgeladene Rechnung nicht", async (status) => {
      const invoiceId = await uebernehmen(pdf("geplant"), null);
      await sql`
        insert into scheduled_mails (invoice_id, send_at, status, recipient, subject, body, copy_to_me, contact_person_copy, attachment_ids)
        values (${invoiceId}, '2026-10-05T08:00:00Z', ${status}, 'kunde@example.org', 'Rechnung', 'Hallo', false, false, '{}')
      `;
      const antwort = await einliefern(await shop(), pdf("geplant"), { sentOn: "2026-09-26" });
      expect(antwort.status).toBe(201);
      expect(antwort.json).toMatchObject({ sentOn: null, sentChannel: null });
      expect(await markierungen()).toHaveLength(0);
    });

    it.each(["planned", "sending", "unresolved"])("mit geplanter E-Mail (%s) antwortet die Meldung 409", async (status) => {
      const invoiceId = await uebernehmen(pdf("konflikt"), null);
      const t = await shop();
      const eintrag = (await einliefern(t, pdf("konflikt"))).json.id as string;
      await sql`
        insert into scheduled_mails (invoice_id, send_at, status, note, recipient, subject, body, copy_to_me, contact_person_copy, attachment_ids)
        values (${invoiceId}, '2026-10-05T08:00:00Z', ${status}, ${status === "unresolved" ? "offen" : null}, 'kunde@example.org', 'Rechnung', 'Hallo', false, false, '{}')
      `;
      expect((await send(t, "POST", `/rechnungen/extern/${eintrag}/versendet`, { sentOn: "2026-09-26" })).status).toBe(409);
      expect(await markierungen()).toHaveLength(0);
    });

    it("ohne die Felder bleibt alles wie bisher: keine Markierung", async () => {
      const t = await shop();
      const { json } = await einliefern(t, pdf("ohne"), { number: "SHOP-1001" });
      await uebernehmen(pdf("ohne"), json.id as string);
      expect(await markierungen()).toHaveLength(0);
    });
  });
});
