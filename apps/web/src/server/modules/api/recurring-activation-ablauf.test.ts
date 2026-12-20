import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { actor, aktivieren, path, pausieren, umgebung } from "./test-vorlagen-aktivieren.ts";

/* Ablauf am Termin, verpasste Termine, Versand, Lastschrift, Pausieren und der Lauf; Recht und Quelle in recurring-activation.test.ts */

describe.skipIf(!testDatabaseUrl)("REST-API: Ablauf aktivierter Vorlagen und der Lauf", () => {
  const { u, call, create, stored, audits } = umgebung();
  /** Zahl der Sperren auf invoices, auf die eine Verbindung wartet: Der Lauf steht dann beim Anlegen der Rechnung */
  const wartendeAufRechnungen = async () => {
    const [{ wartend } = { wartend: 0 }] = await u.sql<{ wartend: number }[]>`
      select count(*)::int as wartend from pg_locks where not granted and relation = 'invoices'::regclass`;
    return wartend;
  };

  it("lehnt ab, wenn der nächste Termin verpasst ist, und nennt die Zahl; mit nachholen holt der Lauf sie nach", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create({ nextDate: "2025-11-30" });
    const abgelehnt = await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
    expect(abgelehnt.status).toBe(422);
    // Verpasst sind der 30.11. und der 30.12.2025 (Ankertag 30); der 30.01.2026 kommt erst noch
    expect(await abgelehnt.json()).toMatchObject({ error: { code: "unprocessable", message: expect.stringMatching(/2 verpasste Termine.*nachholen/) } });
    expect(await stored(id)).toMatchObject({ active: false, mode: "entwurf" });
    expect(await audits(id)).toHaveLength(0);

    const nachgeholt = await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben", nachholen: true });
    expect(nachgeholt.status).toBe(200);
    expect(await nachgeholt.json()).toMatchObject({ status: "aktiv", mode: "festschreiben" });
    expect(await u.rechnungen.runDueRecurring("2026-01-20", kleinunternehmerStand)).toMatchObject({ created: 2, finalized: 2, errors: [] });
    expect(await stored(id)).toMatchObject({ active: true, nextDate: "2026-01-30" });

    // Ein Termin heute ist nicht verpasst, den erzeugt der Lauf heute
    const heute = await create({ nextDate: "2026-01-20" });
    expect((await call(u.activateToken, "POST", aktivieren(heute), {})).status).toBe(200);
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("fragt an einer schon aktiven Vorlage mit verpasstem Termin beim Ablaufwechsel nicht nach; den Termin holt der Lauf ohnehin nach", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    // Der Lauf ist am 31.12.2025 ausgefallen, die aktive Vorlage steht noch auf diesem Termin
    await u.sql`update recurring_invoices set next_date = '2025-12-31' where id = ${id}`;

    const wechsel = await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
    expect(wechsel.status).toBe(200);
    expect(await wechsel.json()).toMatchObject({ status: "aktiv", mode: "festschreiben", nextDate: "2025-12-31" });
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("ein Ablaufwechsel während des Laufs gilt ab dem nächsten Lauf", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);

    // Der Lauf hat die Vorlage im Entwurfsmodus gelesen und wartet beim Anlegen der Rechnung; jetzt stellt der Dienst um
    const sperre = await u.sql.reserve();
    try {
      await sperre`begin`;
      await sperre`lock table invoices in share mode`;
      const lauf = u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand);
      for (let i = 0; i < 100; i++) {
        if ((await wartendeAufRechnungen()) > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect((await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben" })).status).toBe(200);
      await sperre`commit`;
      expect(await lauf).toMatchObject({ created: 1, finalized: 0 });
    } finally {
      sperre.release();
    }

    // Die Rechnung dieses Laufs bleibt Entwurf; der Ablauf steht danach auf festschreiben, der nächste Lauf schreibt fest
    expect(await stored(id)).toMatchObject({ active: true, mode: "festschreiben", nextDate: "2026-02-28" });
    expect(await u.rechnungen.runDueRecurring("2026-02-28", kleinunternehmerStand)).toMatchObject({ created: 1, finalized: 1, errors: [] });
    const rechnungenDerVorlage = (await u.rechnungen.getRecurring(id))!.invoices;
    expect(rechnungenDerVorlage.map((i) => [i.recurringDate, i.status])).toEqual([
      ["2026-02-28", "final"],
      ["2026-01-31", "draft"],
    ]);
    await u.sql`update recurring_invoices set active = false where active`;
  });

  it("setzt den Ablauf am Termin; die Rechnung schreibt der Lauf wie bei einer in Haben aktivierten Vorlage fest", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    const response = await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "aktiv", mode: "festschreiben", sendByMail: false });

    expect(await u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand)).toMatchObject({ created: 1, finalized: 1, mailed: 0, errors: [] });
    const [invoice] = (await u.rechnungen.getRecurring(id))!.invoices;
    expect(invoice).toMatchObject({ status: "final", number: expect.any(String), recurringDate: "2026-01-31" });
    const [festgeschrieben] =
      await u.sql`select actor from audit_log where table_name = 'invoices' and action = 'UPDATE' and new_value->>'id' = ${invoice!.id} and new_value->>'status' = 'final' order by seq desc limit 1`;
    expect(festgeschrieben!.actor).toBe(u.rechnungen.RECURRING_ACTOR);

    // Ablauf an der aktiven Vorlage wechseln, ohne sie anzuhalten
    const zurueck = await call(u.activateToken, "POST", aktivieren(id), { mode: "entwurf" });
    expect(await zurueck.json()).toMatchObject({ status: "aktiv", mode: "entwurf", sendByMail: false });
  });

  it("nimmt den Versand per E-Mail nur mit Festschreiben, E-Mail-Zugang und Adresse des Kunden an", async () => {
    const ohneAdresse = await create();
    const mitAdresse = await create({ contactId: u.contactWithMail });
    const senden = { mode: "festschreiben", sendByMail: true };

    const nurEntwurf = await call(u.activateToken, "POST", aktivieren(mitAdresse), { mode: "entwurf", sendByMail: true });
    expect(nurEntwurf.status).toBe(422);
    const ohneZugang = await call(u.activateToken, "POST", aktivieren(mitAdresse), senden);
    expect(ohneZugang.status).toBe(422);
    expect(await ohneZugang.json()).toMatchObject({ error: { code: "unprocessable", message: expect.stringContaining("E-Mail-Zugang") } });

    const mail = await import("../mail/index.ts");
    await mail.saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "haben@example.com",
      reminderTo: "max@example.com",
      remindersEnabled: false,
      reminderDays: [7, 1],
    } as never);
    const ohneEmpfaenger = await call(u.activateToken, "POST", aktivieren(ohneAdresse), senden);
    expect(ohneEmpfaenger.status).toBe(422);
    expect(await ohneEmpfaenger.json()).toMatchObject({ error: { message: expect.stringContaining("E-Mail-Adresse") } });
    for (const id of [ohneAdresse, mitAdresse]) expect(await stored(id)).toMatchObject({ active: false, mode: "entwurf", sendByMail: false });

    const response = await call(u.activateToken, "POST", aktivieren(mitAdresse), senden);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "aktiv", mode: "festschreiben", sendByMail: true });
    // Ohne Angaben bleibt der gespeicherte Ablauf; zurück auf Entwurf nimmt den Versand mit
    expect(await (await call(u.activateToken, "POST", aktivieren(mitAdresse), {})).json()).toMatchObject({ mode: "festschreiben", sendByMail: true });
    expect(await (await call(u.activateToken, "POST", aktivieren(mitAdresse), { mode: "entwurf" })).json()).toMatchObject({
      mode: "entwurf",
      sendByMail: false,
    });
  });

  it("aktiviert eine Vorlage mit Lastschrift nur mit einem Mandat, das am Einzugstag gilt", async () => {
    const stammdaten = await import("../stammdaten/index.ts");
    const id = await create({ contactId: u.contactWithMail, paymentMethod: "lastschrift", nextDate: "2026-03-31" });
    const ohneMandat = await call(u.activateToken, "POST", aktivieren(id), {});
    expect(ohneMandat.status).toBe(422);
    expect(await ohneMandat.json()).toMatchObject({ error: { message: expect.stringContaining("Lastschriftmandat") } });
    expect(await stored(id)).toMatchObject({ active: false });

    await stammdaten.createMandate(
      actor,
      u.contactWithMail,
      {
        reference: "ABO-0001",
        signedOn: "2026-01-15",
        scheme: "CORE",
        firstSequence: "FRST",
        debtorName: "Kunde mit Adresse",
        debtorIban: "DE02120300000000202051",
      },
      "2026-02-01",
    );
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);
    expect(await stored(id)).toMatchObject({ active: true, paymentMethod: "lastschrift" });
  });

  it("aktiviert keine beendete Vorlage und löscht beim Aktivieren den Fehler des letzten Laufs", async () => {
    const beendet = await create();
    await u.sql`update recurring_invoices set next_date = '2026-03-31', end_date = '2026-02-28' where id = ${beendet}`;
    const response = await call(u.activateToken, "POST", aktivieren(beendet), {});
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { message: expect.stringContaining("Enddatum") } });

    const mitFehler = await create();
    await u.sql`update recurring_invoices set last_error = 'Letzter Lauf fehlgeschlagen' where id = ${mitFehler}`;
    expect(await (await call(u.activateToken, "POST", aktivieren(mitFehler), {})).json()).toMatchObject({ status: "aktiv", lastError: null });
  });

  it("pausiert eine aktive Vorlage, danach lässt sie sich ändern und mit ihrem Ablauf wieder aktivieren", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), { mode: "festschreiben" })).status).toBe(200);
    expect((await call(u.editToken, "PATCH", path(id), { name: "Abo Plus" })).status).toBe(409);

    const pausiert = await call(u.activateToken, "POST", pausieren(id));
    expect(pausiert.status).toBe(200);
    expect(await pausiert.json()).toMatchObject({ id, status: "pausiert", mode: "festschreiben" });
    expect(await u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand)).toMatchObject({ created: 0 });
    const eintraege = (await audits(id)).length;
    expect((await call(u.activateToken, "POST", pausieren(id))).status).toBe(200);
    expect(await audits(id)).toHaveLength(eintraege);

    expect((await call(u.editToken, "PATCH", path(id), { name: "Abo Plus", endDate: "2026-12-31" })).status).toBe(200);
    expect(await (await call(u.activateToken, "POST", aktivieren(id), {})).json()).toMatchObject({
      name: "Abo Plus",
      status: "aktiv",
      mode: "festschreiben",
      endDate: "2026-12-31",
    });
    expect((await audits(id)).every((row) => /^api:/.test(row.actor))).toBe(true);
  });

  it("bleibt pausiert, wenn der Aufruf kommt, während der Lauf die Vorlage abarbeitet", async () => {
    await u.sql`update recurring_invoices set active = false where active`;
    const id = await create();
    expect((await call(u.activateToken, "POST", aktivieren(id), {})).status).toBe(200);

    // Der Lauf hat die Vorlage gelesen und wartet beim Anlegen der Rechnung; in dieser Zeit pausiert der Dienst
    const sperre = await u.sql.reserve();
    try {
      await sperre`begin`;
      await sperre`lock table invoices in share mode`;
      const lauf = u.rechnungen.runDueRecurring("2026-01-31", kleinunternehmerStand);
      for (let i = 0; i < 100; i++) {
        if ((await wartendeAufRechnungen()) > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect((await call(u.activateToken, "POST", pausieren(id))).status).toBe(200);
      await sperre`commit`;
      expect(await lauf).toMatchObject({ created: 1 });
    } finally {
      sperre.release();
    }

    // Die Rechnung des Termins entsteht noch, danach steht die Vorlage still
    expect(await stored(id)).toMatchObject({ active: false, nextDate: "2026-02-28" });
    expect(await u.rechnungen.runDueRecurring("2026-03-31", kleinunternehmerStand)).toMatchObject({ created: 0 });
  });
});
