import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { actor, aktivieren, quelle, umgebung } from "./test-vorlagen-aktivieren.ts";

/* Rechnungen aus einer Vorlage mit Quelle tragen Quelle und Kennung; der Dienst erkennt sie und schreibt sie mit seinem Recht fest */

describe.skipIf(!testDatabaseUrl)("REST-API: Rechnungen aus Vorlagen mit Quelle", () => {
  const { u, call, create } = umgebung();

  async function rechnungenDerVorlage(token: string, id: string) {
    const response = await call(token, "GET", `/rechnungen?recurringId=${id}`);
    expect(response.status).toBe(200);
    return (await response.json()).data as { id: string; status: string; recurringDate: string; externalSource: string | null; externalId: string | null }[];
  }

  it("vererbt die Quelle an jede Rechnung, mit einer Kennung je Termin; ein zweiter Lauf legt nichts doppelt an", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);

    expect(await u.rechnungen.runDueRecurring("2026-02-28", kleinunternehmerStand)).toMatchObject({ created: 2, errors: [] });
    expect(await u.rechnungen.runDueRecurring("2026-02-28", kleinunternehmerStand)).toMatchObject({ created: 0, errors: [] });

    const rechnungen = await rechnungenDerVorlage(u.readToken, id);
    expect(rechnungen.map((r) => [r.recurringDate, r.externalSource, r.externalId]).sort()).toEqual([
      ["2026-01-31", quelle, `wiederkehrend:${id}:2026-01-31`],
      ["2026-02-28", quelle, `wiederkehrend:${id}:2026-02-28`],
    ]);
    // Die Kennung findet die Rechnung auch ohne die Vorlage
    const gefunden = await call(u.readToken, "GET", `/rechnungen?externalSource=${quelle}&externalId=wiederkehrend:${id}:2026-02-28`);
    expect((await gefunden.json()).data).toHaveLength(1);
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("ein Token mit rechnungen:festschreiben derselben Quelle schreibt einen Entwurf aus dem Lauf fest", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), { mode: "entwurf" })).status).toBe(200);
    expect(await u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand)).toMatchObject({ created: 1, finalized: 0, errors: [] });
    const [entwurf] = await rechnungenDerVorlage(u.readToken, id);
    expect(entwurf).toMatchObject({ status: "draft", externalSource: quelle });

    // Der Dienst hat das Geld eingezogen und trägt die Zahlung am Entwurf ein; die Referenz bleibt
    const entwuerfe = (await u.mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["rechnungen:entwuerfe"] }, new Date(), actor)).token;
    const bezahlt = await call(entwuerfe, "PATCH", `/rechnungen/${entwurf!.id}`, {
      paymentMethod: "bereits_bezahlt",
      paidVia: "Abo-Plattform",
      paidOn: "2026-01-20",
    });
    expect(bezahlt.status, JSON.stringify(await bezahlt.clone().json())).toBe(200);
    expect(await bezahlt.json()).toMatchObject({ externalSource: quelle, externalId: `wiederkehrend:${id}:2026-01-31` });

    const festschreiben = (
      await u.mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["rechnungen:festschreiben"], finalizeSource: quelle }, new Date(), actor)
    ).token;
    const response = await call(festschreiben, "POST", `/rechnungen/${entwurf!.id}/festschreiben`, {});
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    expect(body).toMatchObject({ id: entwurf!.id, status: "final", externalSource: quelle, festgeschrieben: true });

    // Eine andere Quelle schreibt ihn nicht fest
    await create({ externalSource: "anderer-dienst" });
    const fremd = (
      await u.mcp.createMcpToken(
        { name: "Anderer Dienst", days: 30, scopes: ["rechnungen:festschreiben"], finalizeSource: "anderer-dienst" },
        new Date(),
        actor,
      )
    ).token;
    expect((await call(fremd, "POST", `/rechnungen/${entwurf!.id}/festschreiben`, {})).status).toBe(403);
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("eine Vorlage ohne Quelle erzeugt Rechnungen ohne Referenz", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const ohneQuelle = await create({ externalSource: undefined });
    await u.sql`update recurring_invoices set active = true where id = ${ohneQuelle}`;
    expect(await u.rechnungen.runDueRecurring("2026-02-28", kleinunternehmerStand)).toMatchObject({ created: 2, errors: [] });
    const rechnungen = await rechnungenDerVorlage(u.readToken, ohneQuelle);
    expect(rechnungen).toHaveLength(2);
    for (const rechnung of rechnungen) expect(rechnung).toMatchObject({ externalSource: null, externalId: null });
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("eine andere Integration mit rechnungen:entwuerfe nimmt die Kennung eines Termins nicht vorweg", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    // Angriff: Ein Token ohne Quelle legt vor dem Termin einen eigenen Entwurf unter der Kennung des Termins an. Gelänge
    // es, legte der Lauf keine Rechnung an, und der Dienst fände unter seiner Kennung den untergeschobenen Entwurf.
    const fremd = (await u.mcp.createMcpToken({ name: "Webshop", days: 30, scopes: ["rechnungen:entwuerfe"] }, new Date(), actor)).token;
    const kennung = `wiederkehrend:${id}:2026-01-31`;
    await call(fremd, "POST", "/rechnungen", {
      contactId: u.contactWithMail,
      externalSource: quelle,
      externalId: kennung,
      lines: [{ description: "Untergeschoben", quantity: 1000, unit: "Stk.", unitPrice: 99_900, taxRate: 0 }],
    });

    const lauf = await u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand);
    expect(lauf).toMatchObject({ created: 1, errors: [] });
    const gefunden = (await (await call(u.readToken, "GET", `/rechnungen?externalSource=${quelle}&externalId=${kennung}`)).json()).data;
    expect(gefunden).toEqual([expect.objectContaining({ recurringId: id, recurringDate: "2026-01-31", contactId: u.contactId })]);
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("POST /rechnungen lehnt eine Kennung mit wiederkehrend: mit 422 ab, auch mit Leerzeichen davor, und legt nichts an", async () => {
    const entwuerfe = (await u.mcp.createMcpToken({ name: "Webshop", days: 30, scopes: ["rechnungen:entwuerfe"] }, new Date(), actor)).token;
    const vorher = (await u.sql`select count(*)::int as n from invoices`)[0]!.n;
    for (const externalId of ["wiederkehrend:00000000-0000-4000-8000-000000000001:2026-03-31", "  wiederkehrend:frei"]) {
      const response = await call(entwuerfe, "POST", "/rechnungen", {
        contactId: u.contactWithMail,
        externalSource: "webshop",
        externalId,
        lines: [{ description: "Bestellung", quantity: 1000, unit: "Stk.", unitPrice: 1000, taxRate: 0 }],
      });
      expect(response.status, externalId).toBe(422);
      expect(JSON.stringify(await response.json())).toContain("wiederkehrend:");
    }
    expect((await u.sql`select count(*)::int as n from invoices`)[0]!.n).toBe(vorher);
  });

  it("meldet an der Vorlage, wenn eine andere Rechnung die Kennung des Termins schon trägt", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    // Ein Entwurf trägt genau diese Kennung: über die API geht das nicht mehr, also aus der Zeit davor
    const entwuerfe = (await u.mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes: ["rechnungen:entwuerfe"] }, new Date(), actor)).token;
    const angelegt = await call(entwuerfe, "POST", "/rechnungen", {
      contactId: u.contactId,
      lines: [{ description: "Einzelposten", quantity: 1000, unit: "Stk.", unitPrice: 1000, taxRate: 0 }],
    });
    expect(angelegt.status).toBe(201);
    await u.sql`update invoices set external_source = ${quelle}, external_id = ${`wiederkehrend:${id}:2026-01-31`} where id = ${(await angelegt.json()).id}`;

    const lauf = await u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand);
    expect(lauf).toMatchObject({ created: 0 });
    expect(lauf.errors).toEqual([expect.stringMatching(/wiederkehrend:.*2026-01-31.*schon/)]);
    expect((await u.rechnungen.getRecurring(id))!.recurring).toMatchObject({ nextDate: "2026-01-31", lastError: expect.stringMatching(/schon/) });
    await u.sql`update recurring_invoices set active = false where active`;
  });
});
