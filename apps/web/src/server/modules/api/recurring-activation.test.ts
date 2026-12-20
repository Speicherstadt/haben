import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, aktivieren, collection, path, pausieren, quelle, umgebung } from "./test-vorlagen-aktivieren.ts";

/* Recht, Quelle der Vorlage, Validierung und OpenAPI; Ablauf und Lauf in recurring-activation-ablauf.test.ts */

describe.skipIf(!testDatabaseUrl)("REST-API: wiederkehrende Vorlagen aktivieren und pausieren", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  const { u, call, create, stored, audits } = umgebung();

  it("verlangt das eigene Recht: Anlegen und Bearbeiten allein aktivieren und pausieren nichts", async () => {
    const id = await create();
    for (const token of [u.createToken, u.editToken, u.readToken]) {
      expect((await call(token, "POST", aktivieren(id), {})).status).toBe(403);
      expect((await call(token, "POST", pausieren(id))).status).toBe(403);
    }
    expect(await stored(id)).toMatchObject({ active: false, mode: "entwurf", sendByMail: false });
  });

  it("schließt rechnungen:lesen ein wie rechnungen:festschreiben: Vorlagen und ihre Rechnungen lesen, sonst nichts", async () => {
    const id = await create();
    expect(u.mcp.hasScope(["rechnungen:vorlagen-aktivieren"], "rechnungen:lesen")).toBe(true);
    expect((await call(u.activateToken, "GET", path(id))).status).toBe(200);
    expect((await call(u.activateToken, "GET", collection)).status).toBe(200);
    expect((await call(u.activateToken, "GET", `/rechnungen?recurringId=${id}`)).status).toBe(200);
    // Ändern, Löschen, Anlegen und andere Bereiche bleiben bei ihren eigenen Rechten
    expect((await call(u.activateToken, "PATCH", path(id), { name: "Neu" })).status).toBe(403);
    expect((await call(u.activateToken, "DELETE", path(id))).status).toBe(403);
    expect((await call(u.activateToken, "POST", "/rechnungen", { contactId: u.contactId, lines: [] })).status).toBe(403);
    expect((await call(u.activateToken, "GET", "/kontakte")).status).toBe(403);
    // Die Beschreibung des Rechts nennt das Lesen
    expect(u.mcp.TOKEN_SCOPE_LABELS["rechnungen:vorlagen-aktivieren"]).toMatch(/^API: Rechnungen und Vorlagen lesen/);
    expect(u.api.openApiDocument().components.securitySchemes.token.description).toContain(
      "rechnungen:vorlagen-aktivieren (API: Rechnungen und Vorlagen lesen",
    );
  });

  it("ein Token bekommt das Recht nur mit einer Quelle, aus der es Rechnungen oder Vorlagen gibt", async () => {
    const recht = { name: "Abo-Plattform", days: 30 as const, scopes: ["rechnungen:vorlagen-aktivieren" as Scope] };
    await expect(u.mcp.createMcpToken(recht, new Date(), actor)).rejects.toThrow(/Quelle wählen/);
    await expect(u.mcp.createMcpToken({ ...recht, finalizeSource: "unbekannt" }, new Date(), actor)).rejects.toThrow(
      /noch keine Rechnungen und keine Vorlagen/,
    );
    const { id } = await u.mcp.createMcpToken({ ...recht, finalizeSource: quelle }, new Date(), actor);
    expect((await u.mcp.listMcpTokens(new Date(), actor)).find((t) => t.id === id)).toMatchObject({ finalizeSource: quelle });
  });

  it("legt die Vorlage mit ihrer Quelle an; das Änderungsprotokoll nennt sie, PATCH ändert sie nicht", async () => {
    const id = await create();
    expect(await stored(id)).toMatchObject({ externalSource: quelle });
    expect(await (await call(u.readToken, "GET", path(id))).json()).toMatchObject({ externalSource: quelle });
    const [angelegt] = await u.sql`select new_value->>'external_source' as quelle from audit_log
      where table_name = 'recurring_invoices' and action = 'INSERT' and new_value->>'id' = ${id}`;
    expect(angelegt).toMatchObject({ quelle });
    expect((await call(u.editToken, "PATCH", path(id), { externalSource: "anderer-dienst" })).status).toBe(400);
    expect((await call(u.createToken, "POST", collection, { name: "Abo", externalSource: "Mit Leerzeichen" })).status).toBe(400);
    expect(await stored(id)).toMatchObject({ externalSource: quelle });
  });

  it("schaltet nur Vorlagen der eigenen Quelle: fremde Quelle, ohne Quelle und in Haben angelegte 403", async () => {
    const fremd = await create({ externalSource: "anderer-dienst" });
    const ohneQuelle = await create({ externalSource: undefined });
    const ausHaben = (
      await u.rechnungen.createRecurring(actor, {
        name: "Wartung",
        active: true,
        contactId: u.contactId,
        format: "zugferd",
        paymentTermDays: 14,
        note: "",
        taxTreatment: "kleinunternehmer",
        exemptionReason: "",
        lines: [{ description: "Wartung", quantity: 1000, unit: "Stk.", unitPrice: 5000, taxRate: 0 }],
        recurrence: "P1M",
        nextDate: "2026-01-31",
        endDate: null,
        servicePeriod: "laufend",
        mode: "entwurf",
      })
    ).id;
    expect(await stored(ohneQuelle)).toMatchObject({ externalSource: null });
    expect(await stored(ausHaben)).toMatchObject({ externalSource: null, active: true });
    for (const id of [fremd, ohneQuelle, ausHaben]) {
      const aktiviert = await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
      expect(aktiviert.status).toBe(403);
      expect(await aktiviert.json()).toMatchObject({ error: { code: "forbidden", message: expect.stringContaining(quelle) } });
      expect((await call(u.activateToken, "POST", pausieren(id))).status).toBe(403);
    }
    expect(await stored(fremd)).toMatchObject({ active: false, mode: "entwurf" });
    expect(await stored(ohneQuelle)).toMatchObject({ active: false, mode: "entwurf" });
    expect(await stored(ausHaben)).toMatchObject({ active: true, mode: "entwurf" });
    expect(await audits(ausHaben)).toHaveLength(0);
    await u.sql`update recurring_invoices set active = false where id = ${ausHaben}`;
  });

  it("aktiviert eine pausierte Vorlage ohne Angaben im gespeicherten Ablauf und protokolliert das Token", async () => {
    const id = await create();
    const response = await call(u.activateToken, "POST", aktivieren(id), {});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: "aktiv", mode: "entwurf", sendByMail: false, url: `http://localhost:3000${path(id)}` });
    expect(await stored(id)).toMatchObject({ active: true, mode: "entwurf", sendByMail: false });
    const log = await audits(id);
    expect(log).toHaveLength(1);
    expect(log[0]!.actor).toMatch(/^api:[0-9a-f-]{36}:Abo-Plattform$/);

    // Wiederholen ändert nichts und schreibt nichts
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    expect(await audits(id)).toHaveLength(1);
  });

  it("weist unbekannte Vorlagen, unbekannte Felder und ungültige Werte ab", async () => {
    const id = await create();
    const unbekannt = "00000000-0000-4000-8000-000000000000";
    expect((await call(u.activateToken, "POST", aktivieren(unbekannt), {})).status).toBe(404);
    expect((await call(u.activateToken, "POST", pausieren(unbekannt))).status).toBe(404);
    expect((await call(u.activateToken, "POST", aktivieren(id), { mode: "senden" })).status).toBe(400);
    expect((await call(u.activateToken, "POST", aktivieren(id), { active: true })).status).toBe(400);
    expect((await call(u.activateToken, "POST", aktivieren(id), { nextDate: "2026-02-28" })).status).toBe(400);
    expect((await call(u.activateToken, "POST", aktivieren(id), { nachholen: "ja" })).status).toBe(400);
    expect(await stored(id)).toMatchObject({ active: false, nextDate: "2026-01-31" });
  });

  it("beschreibt beide Endpunkte in OpenAPI mit dem eigenen Recht und nennt den Versand an der Vorlage", () => {
    const doc = u.api.openApiDocument();
    // Die Einleitung nennt beide Rechte, über die gebucht wird, nicht nur rechnungen:festschreiben
    expect(doc.info.description).toContain("rechnungen:vorlagen-aktivieren");
    expect(doc.info.description).not.toContain("mit einer Ausnahme");
    expect(doc.paths[`${collection}/{id}/aktivieren`]).toMatchObject({
      post: {
        security: [{ token: ["rechnungen:vorlagen-aktivieren"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/RecurringInvoiceActivate" } } } },
        responses: {
          200: { content: { "application/json": { schema: { $ref: "#/components/schemas/RecurringInvoice" } } } },
          422: { description: expect.any(String) },
        },
      },
    });
    const pause = doc.paths[`${collection}/{id}/pausieren`]!.post!;
    expect(pause).toMatchObject({ security: [{ token: ["rechnungen:vorlagen-aktivieren"] }] });
    expect(pause).not.toHaveProperty("requestBody");
    expect(doc.components.schemas.RecurringInvoiceActivate).toMatchObject({ additionalProperties: false });
    expect(doc.components.schemas.RecurringInvoiceActivate).not.toHaveProperty("required");
    expect(doc.components.schemas.RecurringInvoice!.properties).toHaveProperty("sendByMail");
    expect(doc.components.schemas.RecurringInvoice!.properties).toHaveProperty("externalSource");
    expect(doc.components.schemas.RecurringInvoiceCreate!.properties).toHaveProperty("externalSource");
    expect(doc.components.schemas.RecurringInvoiceActivate!.properties).toHaveProperty("nachholen");
    expect(doc.paths[`${collection}/{id}/aktivieren`]).toHaveProperty(["post", "responses", "403"]);
    // Ändern bleibt getrennt: PATCH kennt weiter weder Aktivierung noch Ablauf
    expect(doc.components.schemas.RecurringInvoicePatch).not.toHaveProperty("properties.active");
    expect(doc.components.schemas.RecurringInvoicePatch).not.toHaveProperty("properties.mode");
  });
});
