import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Storno und Rechnungskorrektur über die API (#3562): eigenes Recht je Vorgang, nur für Rechnungen der Quelle des Tokens,
 * dasselbe Ergebnis wie von Hand in Haben (Beleg, Nummer, Buchung, Webhook), wiederholbar ohne zweiten Beleg.
 */
describe.skipIf(!testDatabaseUrl)("Storno und Korrektur über die API mit Recht je Quelle (#3562)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let webhooks: typeof import("../webhooks/index.ts");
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
    webhooks = await import("../webhooks/index.ts");
    integrity = await import("../auswertungen/integrity.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const amTag = (tag: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${tag}T10:00:00Z`) });

  async function reset(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "soll" | "ist" = "soll") {
    // Mit neuer Kette und ohne Siegel früherer Fälle: Die Prüfung am Ende sieht nur diesen Fall
    await leeren(sql)`truncate seals, audit_log, audit_chain, webhook_deliveries, webhooks, mcp_calls, mcp_tokens, mail_log, mail_settings,
      year_closings, journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices, invoice_number_counters, contact_versions, contacts,
      company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, kontenrahmen, versteuerung)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', ${kontenrahmen}, ${versteuerung})`;
    await mcp.setMcpEnabled(actor, true);
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["rechnung.festgeschrieben", "rechnung.storniert"] });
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
  }

  /** Festgeschriebene Rechnung über 20 € Grundgebühr und 2 × 5 € Zusatzmodul, netto zu 19 %; ohne Quelle wie in Haben angelegt */
  async function rechnung(reference: { externalSource: string; externalId: string } | null, issueDate = "2026-10-01", festschreiben = true) {
    const input = rechnungen.draftSchema.parse({
      contactId,
      issueDate,
      serviceFrom: issueDate,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "regulaer",
      priceMode: "netto",
      lines: [
        { description: "Abo Grundgebühr Oktober", quantity: 1000, unit: "Monat", unitPrice: 2_000, taxRate: 1900 },
        { description: "Zusatzmodul", quantity: 2000, unit: "Stk.", unitPrice: 500, taxRate: 1900 },
      ],
    });
    const draft = reference ? (await rechnungen.createDraftForReference(actor, input, reference)).invoice : await rechnungen.createDraft(actor, input);
    return festschreiben ? rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand) : draft;
  }

  async function token(scopes: string[], finalizeSource: string | null = "abo") {
    return mcp.createMcpToken({ name: "Abo-Plattform", days: 365, scopes: scopes as never, finalizeSource }, new Date(), actor);
  }

  const post = (bearer: string, path: string, body?: unknown) =>
    api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${bearer}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  /** Buchungszeilen eines Belegs ohne Kennungen, zum Vergleich mit demselben Vorgang von Hand */
  async function buchung(invoiceId: string) {
    return sql<{ date: string; account: string; debit: string; credit: string; tax_code: string | null }[]>`
      select to_char(e.date, 'YYYY-MM-DD') as date, l.account, l.debit, l.credit, l.tax_code
        from journal_lines l join journal_entries e on e.id = l.entry_id
       where e.source_type = 'invoice' and e.source_id = ${invoiceId}
       order by l.account, l.debit, l.credit`;
  }

  const akteure = async (table: string, id: string) =>
    (await sql<{ actor: string }[]>`select distinct actor from audit_log where table_name = ${table} and row_id = ${id}`).map((r) => r.actor);
  const gemeldet = async (type: string) =>
    (await sql<{ object_id: string }[]>`select object_id from webhook_deliveries where type = ${type}`).map((r) => r.object_id);

  /** Kette, Siegel und Sollbestand ohne Befund */
  async function pruefungOhneBefund() {
    const { problems, triggerHints } = await integrity.checkIntegrity();
    expect([...problems, ...triggerHints]).toEqual([]);
  }

  describe("Rechte", () => {
    it("jedes neue Recht braucht die Quelle, hat kein Token von selbst und schließt kein anderes ein", async () => {
      await reset();
      await rechnung({ externalSource: "abo", externalId: "1" });
      for (const scope of ["rechnungen:stornieren", "rechnungen:korrigieren", "rechnungen:mahnen"]) {
        await expect(token([scope], null)).rejects.toThrow(/Quelle wählen/);
        for (const andere of mcp.TOKEN_SCOPES.filter((s) => s !== scope)) expect(mcp.hasScope([scope as never], andere), andere).toBe(false);
        expect(mcp.hasScope(["rechnungen:festschreiben"], scope as never)).toBe(false);
        expect(mcp.hasScope(["rechnungen:entwuerfe"], scope as never)).toBe(false);
      }
      expect(mcp.mcpTokenInputSchema.parse({ name: "x", days: 30 }).scopes).toEqual(["haben:lesen"]);
      await token(["rechnungen:korrigieren"]);
      // Ohne eines der Rechte bleibt keine Quelle am Token hängen
      await mcp.createMcpToken({ name: "Leser", days: 30, scopes: ["rechnungen:lesen"], finalizeSource: "abo" }, new Date(), actor);
      expect((await mcp.listMcpTokens(new Date(), actor)).map((t) => [t.name, t.finalizeSource]).sort()).toEqual([
        ["Abo-Plattform", "abo"],
        ["Leser", null],
      ]);
    });

    it("ohne Recht oder für eine fremde Quelle 403, für eine in Haben angelegte Rechnung 422 wie beim Festschreiben; nichts entsteht", async () => {
      amTag("2026-10-15");
      await reset();
      const eigene = await rechnung({ externalSource: "abo", externalId: "1" });
      const fremde = await rechnung({ externalSource: "shop", externalId: "1" });
      const vonHand = await rechnung(null);
      const { token: lesen } = await token(["rechnungen:festschreiben", "rechnungen:lesen", "rechnungen:entwuerfe"]);
      const { token: alles } = await token(["rechnungen:stornieren", "rechnungen:korrigieren"]);

      for (const path of [`/rechnungen/${eigene.id}/stornieren`, `/rechnungen/${eigene.id}/korrigieren`]) {
        const response = await post(lesen, path, path.endsWith("korrigieren") ? { externalId: "k-1" } : undefined);
        expect(response.status, path).toBe(403);
        expect(await response.json()).toMatchObject({ error: { code: "forbidden", message: expect.stringMatching(/rechnungen:(stornieren|korrigieren)/) } });
      }
      const storno = await post(alles, `/rechnungen/${fremde.id}/stornieren`);
      expect(storno.status).toBe(403);
      expect(await storno.json()).toMatchObject({ error: { code: "forbidden", message: expect.stringMatching(/„abo“/) } });
      expect((await post(alles, `/rechnungen/${fremde.id}/korrigieren`, { externalId: "k-1" })).status).toBe(403);
      // Ohne externe Referenz wie beim Festschreiben (external-finalize.ts): 422, nicht 403
      for (const path of [`/rechnungen/${vonHand.id}/stornieren`, `/rechnungen/${vonHand.id}/korrigieren`]) {
        const response = await post(alles, path, path.endsWith("korrigieren") ? { externalId: "k-1" } : undefined);
        expect(response.status, path).toBe(422);
        expect(await response.json()).toMatchObject({ error: { code: "unprocessable", message: expect.stringMatching(/externer Referenz/) } });
      }
      expect(await sql`select id from invoices where kind <> 'rechnung'`).toHaveLength(0);
    });
  });

  describe.each([
    ["SKR03", "soll"],
    ["SKR03", "ist"],
    ["SKR04", "soll"],
    ["SKR04", "ist"],
  ] as const)("%s, %s", (kontenrahmen, versteuerung) => {
    it("Storno wie von Hand: Beleg, Buchung, Nummer, Webhook, Änderungsprotokoll; Wiederholung ohne zweites Storno", async () => {
      amTag("2026-10-15");
      await reset(kontenrahmen, versteuerung);
      const perApi = await rechnung({ externalSource: "abo", externalId: "4711" });
      const vonHand = await rechnung({ externalSource: "abo", externalId: "4712" });
      const { id: tokenId, token: bearer } = await token(["rechnungen:stornieren"]);

      const response = await post(bearer, `/rechnungen/${perApi.id}/stornieren`);
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(200);
      expect(body).toMatchObject({ kind: "storno", status: "final", correctsId: perApi.id, storniert: true, gross: -perApi.gross, issueDate: "2026-10-15" });
      const handStorno = await rechnungen.cancelInvoice(actor, vonHand.id, "2026-10-15");

      expect(await buchung(body.id)).toEqual(await buchung(handStorno.id));
      expect((await buchung(body.id)).length).toBeGreaterThan(0);
      // Lückenlos im selben Kreis: Rechnung, Rechnung, Storno per API, Storno von Hand
      expect((await sql`select number_counter from invoices order by number_counter`).map((r) => Number(r.number_counter))).toEqual([1, 2, 3, 4]);
      expect(await akteure("invoices", body.id)).toEqual([`api:${tokenId}:Abo-Plattform`]);
      expect((await gemeldet("rechnung.storniert")).sort()).toEqual([perApi.id, vonHand.id].sort());

      const nochmal = await post(bearer, `/rechnungen/${perApi.id}/stornieren`);
      expect(nochmal.status).toBe(200);
      expect(await nochmal.json()).toMatchObject({ id: body.id, number: body.number, storniert: false });
      expect(await sql`select id from invoices where kind = 'storno' and corrects_id = ${perApi.id}`).toHaveLength(1);
      expect(await gemeldet("rechnung.storniert")).toHaveLength(2);
      await pruefungOhneBefund();
    }, 60_000);

    it("Korrektur wie von Hand: gewählte Positionen, Menge und Preis gemindert; Wiederholung mit derselben Kennung ohne zweiten Beleg", async () => {
      amTag("2026-10-15");
      await reset(kontenrahmen, versteuerung);
      const perApi = await rechnung({ externalSource: "abo", externalId: "4711" });
      const vonHand = await rechnung({ externalSource: "abo", externalId: "4712" });
      const { id: tokenId, token: bearer } = await token(["rechnungen:korrigieren"]);

      const response = await post(bearer, `/rechnungen/${perApi.id}/korrigieren`, { externalId: "gutschrift-1", lines: [{ position: 2 }] });
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(200);
      expect(body).toMatchObject({
        kind: "korrektur",
        status: "final",
        correctsId: perApi.id,
        externalSource: "abo",
        externalId: "gutschrift-1",
        korrigiert: true,
        net: -1_000,
        gross: -1_190,
        issueDate: "2026-10-15",
      });
      expect(body.lines).toMatchObject([{ description: "Zusatzmodul", quantity: 2000, unitPrice: -500 }]);
      const [zusatz] = await sql<{ id: string }[]>`select id from invoice_lines where invoice_id = ${vonHand.id} and position = 2`;
      const entwurf = await rechnungen.createCorrection(actor, vonHand.id, "2026-10-15", { kind: "positionen", lineIds: [zusatz!.id] });
      const handKorrektur = await rechnungen.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
      expect(await buchung(body.id)).toEqual(await buchung(handKorrektur.id));
      expect(await akteure("invoices", body.id)).toEqual([`api:${tokenId}:Abo-Plattform`]);
      expect(await gemeldet("rechnung.festgeschrieben")).toContain(body.id);

      // Teil einer Position: eine Einheit weniger, und 5 € Nachlass auf die Grundgebühr
      const teil = await post(bearer, `/rechnungen/${perApi.id}/korrigieren`, {
        externalId: "gutschrift-2",
        note: "Nachlass wegen Ausfall",
        lines: [{ position: 1, unitPrice: 500 }],
      });
      const teilBody = await teil.json();
      expect(teil.status, JSON.stringify(teilBody)).toBe(200);
      expect(teilBody).toMatchObject({ net: -500, gross: -595, note: "Nachlass wegen Ausfall", korrigiert: true });
      expect(teilBody.lines).toMatchObject([{ description: "Abo Grundgebühr Oktober", quantity: 1000, unitPrice: -500 }]);

      const nochmal = await post(bearer, `/rechnungen/${perApi.id}/korrigieren`, { externalId: "gutschrift-1", lines: [{ position: 2 }] });
      expect(nochmal.status).toBe(200);
      expect(await nochmal.json()).toMatchObject({ id: body.id, number: body.number, korrigiert: false });
      expect(await sql`select id from invoices where kind = 'korrektur' and corrects_id = ${perApi.id}`).toHaveLength(2);
      expect((await sql`select number_counter from invoices order by number_counter`).map((r) => Number(r.number_counter))).toEqual([1, 2, 3, 4, 5]);
      await pruefungOhneBefund();
    }, 60_000);
  });

  it("Menge einer Position mindern; Rückfragen wie in Haben als 422, belegte Kennung 409, ohne Kennung 400", async () => {
    amTag("2026-10-15");
    await reset();
    const original = await rechnung({ externalSource: "abo", externalId: "4711" });
    const { token: bearer } = await token(["rechnungen:korrigieren", "rechnungen:entwuerfe"]);
    const korrigieren = (body: unknown) => post(bearer, `/rechnungen/${original.id}/korrigieren`, body);

    expect((await korrigieren({ lines: [{ position: 2 }] })).status).toBe(400);
    expect((await korrigieren({ externalId: "k", lines: [{ position: 9 }] })).status).toBe(422);
    expect((await korrigieren({ externalId: "k", lines: [{ position: 2, quantity: 3000 }] })).status).toBe(422);
    expect((await korrigieren({ externalId: "k", lines: [{ position: 2, unitPrice: 600 }] })).status).toBe(422);
    // Eine Korrektur, die die unbezahlte Rechnung ganz aufhebt, ist ein Storno
    const ganz = await korrigieren({ externalId: "k" });
    expect(ganz.status).toBe(422);
    expect(await ganz.json()).toMatchObject({ error: { message: expect.stringMatching(/Storno/) } });
    // Dieselbe Kennung wie die Rechnung selbst
    expect((await korrigieren({ externalId: "4711", lines: [{ position: 2 }] })).status).toBe(409);
    expect(await sql`select id from invoices where kind = 'korrektur'`).toHaveLength(0);

    const menge = await korrigieren({ externalId: "k", lines: [{ position: 2, quantity: 1000 }] });
    expect(await menge.json()).toMatchObject({ net: -500, gross: -595, lines: [{ quantity: 1000, unitPrice: -500 }] });
    // Andere Positionen mit derselben Kennung: der Beleg steht schon, Haben legt keinen zweiten an
    expect(await (await korrigieren({ externalId: "k", lines: [{ position: 1 }] })).json()).toMatchObject({ net: -500, korrigiert: false });

    // Ein Entwurf der Quelle wird geändert oder gelöscht, nicht korrigiert oder storniert
    const draft = await rechnung({ externalSource: "abo", externalId: "4713" }, "2026-10-01", false);
    const { token: storno } = await token(["rechnungen:stornieren"]);
    expect((await post(storno, `/rechnungen/${draft.id}/stornieren`)).status).toBe(422);
    expect((await post(bearer, `/rechnungen/${draft.id}/korrigieren`, { externalId: "k2" })).status).toBe(422);
  }, 60_000);

  it("abgeschlossenes Jahr: Storno und Korrektur antworten wie von Hand; im offenen Jahr danach geht es", async () => {
    amTag("2026-10-15");
    await reset();
    const perApi = await rechnung({ externalSource: "abo", externalId: "4711" });
    const vonHand = await rechnung({ externalSource: "abo", externalId: "4712" });
    const { token: bearer } = await token(["rechnungen:stornieren", "rechnungen:korrigieren"]);
    await sql`insert into year_closings (year) values (2026)`;

    const vonHandFehler = await rechnungen.cancelInvoice(actor, vonHand.id, "2026-10-15").then(
      () => "kein Fehler",
      (error: Error) => error.message,
    );
    const storno = await post(bearer, `/rechnungen/${perApi.id}/stornieren`);
    expect(storno.status).toBe(422);
    expect(await storno.json()).toMatchObject({ error: { code: "unprocessable", message: vonHandFehler } });
    const korrektur = await post(bearer, `/rechnungen/${perApi.id}/korrigieren`, { externalId: "k", lines: [{ position: 2 }] });
    expect(korrektur.status).toBe(422);
    expect(await sql`select id from invoices where kind <> 'rechnung'`).toHaveLength(0);

    // Im Januar ist 2027 offen: Storno und Korrektur der Rechnung aus dem abgeschlossenen Jahr buchen dort, wie von Hand
    amTag("2027-01-12");
    expect((await post(bearer, `/rechnungen/${vonHand.id}/korrigieren`, { externalId: "k", lines: [{ position: 2 }] })).status).toBe(200);
    const spaeter = await post(bearer, `/rechnungen/${perApi.id}/stornieren`);
    expect(spaeter.status).toBe(200);
    expect(await spaeter.json()).toMatchObject({ issueDate: "2027-01-12", storniert: true });
    await pruefungOhneBefund();
  }, 60_000);
});
