import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { actor, lines, versandUmgebung } from "./test-geplanter-versand.ts";

/* Von Hand als versendet markiert (#4488): Die Rechnung gilt als beim Kunden, ohne dass Haben etwas sendet */
describe.skipIf(!testDatabaseUrl)("Als versendet markieren (Postgres)", () => {
  const { u, planen, lauf } = versandUmgebung({ mailTransport: () => import("../mail/mail.ts"), umsatzStand: kleinunternehmerStand });

  const heute = "2026-05-15";
  const markieren = (angaben = {}, invoiceId = u.rechnung.id) =>
    u.rechnungen.markDispatched(actor, { invoiceId, sentOn: "2026-05-14", channel: "post", ...angaben }, heute);
  const markierung = async () => (await u.rechnungen.manualDispatchesFor([u.rechnung.id])).get(u.rechnung.id);
  const inDerListe = async () => (await u.rechnungen.rechnungsliste({}, "inhaber", heute)).invoices.find((r) => r.id === u.rechnung.id);

  it("hält Datum, Weg und Notiz fest, ohne E-Mail, und die Liste zeigt sie als versendet", async () => {
    expect((await inDerListe())!.manualDispatch).toBeUndefined();
    await markieren({ note: "  Einschreiben " });

    expect(await markierung()).toEqual({ sentOn: "2026-05-14", channel: "post", note: "Einschreiben" });
    expect(await inDerListe()).toMatchObject({ mailed: false, manualDispatch: { sentOn: "2026-05-14", channel: "post" } });
    expect(u.sent).toEqual([]);
    expect(await u.rechnungen.mailsForInvoice(u.rechnung.id)).toEqual([]);
  });

  it("ersetzt eine bestehende Markierung und lässt sich aufheben; jeder Schritt steht im Änderungsprotokoll", async () => {
    await markieren({ note: "Einschreiben" });
    await markieren({ sentOn: heute, channel: "personal" });
    expect(await markierung()).toEqual({ sentOn: heute, channel: "personal", note: null });

    await u.rechnungen.unmarkDispatched(actor, u.rechnung.id);
    expect(await markierung()).toBeUndefined();
    const protokoll = await u.sql`select actor, action from audit_log
      where table_name = 'manual_dispatches' and coalesce(new_value, old_value) ->> 'invoice_id' = ${u.rechnung.id} order by seq`;
    expect(protokoll.map((zeile) => [zeile.actor, zeile.action])).toEqual([
      [actor, "INSERT"],
      [actor, "UPDATE"],
      [actor, "DELETE"],
    ]);
  });

  it("geht nicht, solange eine geplante E-Mail aussteht: Der Kunde bekäme die Rechnung doppelt", async () => {
    await planen();
    await expect(markieren()).rejects.toThrow(/geplante E-Mail/);
    expect(await markierung()).toBeUndefined();

    await u.rechnungen.cancelScheduledMail(actor, u.rechnung);
    await markieren();
    await lauf();
    expect(u.sent).toEqual([]);
    expect(await markierung()).toMatchObject({ channel: "post" });
  });

  it.each([
    ["sending", null, /gerade gesendet/],
    ["unresolved", "offen", /ungeklärt/],
  ] as const)("bei %s nennt der Konflikt den Grund", async (status, note, meldung) => {
    await planen();
    await u.sql`update scheduled_mails set status = ${status}, note = ${note}`;
    await expect(markieren()).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(meldung) });
    expect(await markierung()).toBeUndefined();
  });

  it("weist ein Datum in der Zukunft, Entwürfe und Stornos ab", async () => {
    await expect(markieren({ sentOn: "2026-05-16" })).rejects.toThrow(/Zukunft/);
    const entwurf = await u.rechnungen.createDraft(actor, {
      contactId: u.contactId,
      issueDate: "2026-05-11",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines,
    });
    await expect(markieren({}, entwurf.id)).rejects.toThrow(/festgeschriebene Rechnungen/);
    const storno = await u.rechnungen.cancelInvoice(actor, u.rechnung.id, heute);
    await expect(markieren({}, storno.id)).rejects.toThrow(/festgeschriebene Rechnungen/);
    expect(await u.sql`select id from manual_dispatches`).toHaveLength(0);
  });

  // #4555: Die Markierung bucht nichts und hängt nicht an der Herkunft der Rechnung
  it("gilt ebenso für eine Rechnung aus einem Fremdsystem, und die Buchungen bleiben, wie sie sind", async () => {
    const { adoptForeignInvoice } = await import("./fremdrechnung.ts");
    const angaben = {
      number: "FS-4555",
      issueDate: "2026-05-11",
      dueDate: "2026-05-25",
      contactId: u.contactId,
      taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
    };
    const original = new TextEncoder().encode("%PDF-1.7\n% Erfundenes Original aus dem Fremdsystem\n");
    const { id } = await adoptForeignInvoice(actor, angaben, original, kleinunternehmerStand);
    const buchungen = () => u.sql`select account, debit, credit from journal_lines order by account, debit, credit`;
    const vorher = await buchungen();
    expect(vorher.length).toBeGreaterThan(0);

    await markieren({}, id);
    expect((await u.rechnungen.manualDispatchesFor([id])).get(id)).toMatchObject({ channel: "post" });
    const zeile = (await u.rechnungen.rechnungsliste({}, "inhaber", heute)).invoices.find((r) => r.id === id);
    expect(zeile).toMatchObject({ uebernommen: true, mailed: false, manualDispatch: { channel: "post" } });
    await u.rechnungen.unmarkDispatched(actor, id);

    expect(await buchungen()).toEqual(vorher);
    const protokoll = await u.sql`select action from audit_log
      where table_name = 'manual_dispatches' and coalesce(new_value, old_value) ->> 'invoice_id' = ${id} order by seq`;
    expect(protokoll.map((zeile) => zeile.action)).toEqual(["INSERT", "DELETE"]);
  });
});
