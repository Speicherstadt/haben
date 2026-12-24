import { getTableName } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Kontakte löschen (#3830): nur, solange nichts auf den Kontakt verweist, sonst archivieren. Ansprechpartner und Tags gehen
 * mit, Versionen und Antworten des BZSt bleiben als Nachweis stehen. Alle Daten sind erfunden.
 */

describe.skipIf(!testDatabaseUrl)("Kontakte löschen (Postgres, #3830)", () => {
  let sql: postgres.Sql;
  let contacts: typeof import("./contacts.ts");
  let loeschen: typeof import("./contact-loeschen.ts");
  const actor = "wer-loescht";
  let doppelt: string;
  let bleibt: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    contacts = await import("./contacts.ts");
    loeschen = await import("./contact-loeschen.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate invoices, quotes, documents, sepa_mandates, service_entries, articles, text_blocks, store_connections, tags,
      inbox_outgoing, ustid_bestaetigungen, datev_personenkonten, contact_persons, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
    const rows = await sql<{ id: string }[]>`insert into contacts (name, is_customer, is_supplier, debitor_nr) values
      ('Nordwerk Software GmbH', true, true, 10001), ('Nordwerk GmbH', true, true, null) returning id`;
    [doppelt, bleibt] = rows.map((row) => row.id) as [string, string];
  });

  const kunde = {
    ...{ name: "Nordwerk GmbH", kundennummer: "", strasse: "", plz: "", ort: "", land: "DE", email: "", ustId: "", iban: "" },
    ...{ leitwegId: "", defaultFormat: "zugferd" as const },
  };
  /** Zeilen dieses Kontakts, die die Integritätsprüfung bemängelt; Reste früherer Tests (truncate) zählen nicht */
  const maengel = async (tabelle: string, id: string) =>
    (await sql`select zeile from haben_append_only_problems(100000) where tabelle = ${tabelle}`).filter((row) => row.zeile === id);
  const wartetAufSperre = async () => {
    const [wartend] = await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
    expect(wartend!.n).toBe(1);
  };
  const namen = async () => (await contacts.listContacts(true)).map((contact) => contact.name);

  it("löscht einen Kontakt samt Ansprechpartnern und Tags; der letzte Stand steht im Audit-Log", async () => {
    await sql`insert into contact_persons (contact_id, name, created_by) values (${doppelt}, 'Mara Beispiel', 'x'), (${bleibt}, 'Jonas Muster', 'x')`;
    const [tag] = await sql`insert into tags (name) values ('Stammkunde') returning id`;
    await sql`insert into contact_tags (contact_id, tag_id) values (${doppelt}, ${tag!.id})`;
    expect(await loeschen.contactUsage(doppelt)).toEqual([]);

    await loeschen.deleteContact(actor, doppelt);

    expect(await namen()).toEqual(["Nordwerk GmbH"]);
    expect((await sql`select name from contact_persons`).map((row) => row.name)).toEqual(["Jonas Muster"]);
    expect(await sql`select 1 from contact_tags`).toHaveLength(0);
    expect(await sql`select 1 from tags`).toHaveLength(1);
    const audit =
      await sql`select actor, table_name, old_value->>'name' as name, new_value from audit_log where action = 'DELETE' order by table_name collate "C"`;
    expect(audit.map((row) => ({ ...row }))).toEqual([
      { actor, table_name: "contact_persons", name: "Mara Beispiel", new_value: null },
      { actor, table_name: "contact_tags", name: null, new_value: null },
      { actor, table_name: "contacts", name: "Nordwerk Software GmbH", new_value: null },
    ]);
    await expect(loeschen.deleteContact(actor, doppelt)).rejects.toThrow("Kontakt nicht gefunden.");
  });

  it("löscht auch einen archivierten Kontakt", async () => {
    await contacts.setContactArchived(actor, doppelt, true);
    await loeschen.deleteContact(actor, doppelt);
    expect(await namen()).toEqual(["Nordwerk GmbH"]);
  });

  it("lässt die Versionen stehen, ändern oder löschen lassen sie sich weiter nicht, und die Integritätsprüfung bleibt grün", async () => {
    await loeschen.deleteContact(actor, doppelt);
    const versionen = await sql`select id::text, version, data->>'name' as name from contact_versions where contact_id = ${doppelt}`;
    expect(versionen.map(({ version, name }) => ({ version, name }))).toEqual([{ version: 1, name: "Nordwerk Software GmbH" }]);
    await expect(sql`delete from contact_versions where contact_id = ${doppelt}`).rejects.toThrow();
    expect(await maengel("contact_versions", versionen[0]!.id)).toEqual([]);
  });

  it("vergibt die Debitorennummer nicht von selbst neu, der verbleibende Kontakt darf sie aber bekommen", async () => {
    const { naechstePersonenkonten } = await import("./personenkonten-vergabe.ts");
    await loeschen.deleteContact(actor, doppelt);
    expect((await naechstePersonenkonten()).debitor).toBe(10002);
    await contacts.updateContact(actor, bleibt, { ...kunde, debitorNr: 10001 });
    expect((await contacts.getContact(bleibt))?.contact.debitorNr).toBe(10001);
  });

  const verweise: [string, string, (id: string) => Promise<unknown>][] = [
    ["ein Rechnungsentwurf", "Rechnungen", (id) => sql`insert into invoices (contact_id, issue_date, due_date) values (${id}, '2026-01-10', '2026-01-24')`],
    ["ein Angebotsentwurf", "Angebote", (id) => sql`insert into quotes (contact_id, issue_date, valid_until) values (${id}, '2026-01-10', '2026-01-24')`],
    [
      "ein Mandat",
      "SEPA-Mandate",
      (id) =>
        sql`insert into sepa_mandates (contact_id, reference, signed_on, scheme, first_sequence, debtor_name, debtor_iban, created_by)
          values (${id}, 'M-1', '2026-01-10', 'CORE', 'FRST', 'Nordwerk', 'DE02120300000000202051', 'x')`,
    ],
    [
      "ein Zeiteintrag",
      "Zeiteinträge",
      (id) => sql`insert into service_entries (contact_id, worked_on, minutes, created_by) values (${id}, '2026-01-10', 60, 'x')`,
    ],
    ["ein eigener Textbaustein", "Textbausteine", (id) => sql`insert into text_blocks (name, kind, text, contact_id) values ('Gruß', 'kopf', 'Hallo', ${id})`],
    [
      "ein exportiertes Personenkonto",
      "DATEV-Export",
      (id) => sql`insert into datev_personenkonten (contact_id, rolle, nummer, jahr) values (${id}, 'debitor', 10001, 2026)`,
    ],
  ];

  it.each(verweise)("löscht nicht, solange %s auf den Kontakt verweist, auch nicht an der Anwendung vorbei", async (_, label, anlegen) => {
    await anlegen(doppelt);
    expect(await loeschen.contactUsage(doppelt)).toEqual([label]);
    expect(await loeschen.contactUsage(bleibt)).toEqual([]);
    await expect(loeschen.deleteContact(actor, doppelt)).rejects.toThrow(
      `„Nordwerk Software GmbH“ lässt sich nur archivieren, denn darauf verweisen: ${label}.`,
    );
    await expect(sql`delete from contacts where id = ${doppelt}`).rejects.toThrow(/foreign key/);
    expect(await namen()).toHaveLength(2);
  });

  it("nennt alles, was auf den Kontakt verweist, und behält bei einer Ablehnung auch Ansprechpartner und Tags", async () => {
    await verweise[0]![2](doppelt);
    await verweise[1]![2](doppelt);
    await sql`insert into contact_persons (contact_id, name, created_by) values (${doppelt}, 'Mara Beispiel', 'x')`;
    await expect(loeschen.deleteContact(actor, doppelt)).rejects.toThrow(/verweisen: Rechnungen, Angebote\.$/);
    expect(await sql`select 1 from contact_persons`).toHaveLength(1);
  });

  it("löscht nicht die Store-Gesellschaft einer App-Store-Anbindung; darauf zeigt kein Fremdschlüssel", async () => {
    await sql`insert into store_connections (store, config, ciphertext, fetch_from) values
      ('googleplay', ${JSON.stringify({ store: "googleplay", bucket: "b", clientEmail: "a@b.example", contactId: doppelt })}::text::jsonb, '\\x00', '2026-01-01')`;
    expect(await loeschen.contactUsage(doppelt)).toEqual(["App-Store-Anbindung"]);
    await expect(loeschen.deleteContact(actor, doppelt)).rejects.toThrow(/verweisen: App-Store-Anbindung\.$/);
    expect(await loeschen.contactUsage(bleibt)).toEqual([]);
  });

  it("löscht nicht den Kunden einer Rechnung aus der REST-API, die noch zum Übernehmen wartet; darauf zeigt kein Fremdschlüssel", async () => {
    await sql`insert into inbox_outgoing (sha256, filename, mime_type, size, sender, subject, herkunft, angaben) values
      ('a', 'R-1.pdf', 'application/pdf', 1, 'Webshop', '', 'api', ${JSON.stringify({ number: "R-1", contactId: doppelt })}::text::jsonb)`;
    expect(await loeschen.contactUsage(doppelt)).toEqual(["Ausgangsrechnungen zum Übernehmen"]);
    await expect(loeschen.deleteContact(actor, doppelt)).rejects.toThrow(/verweisen: Ausgangsrechnungen zum Übernehmen\.$/);
    expect(await loeschen.contactUsage(bleibt)).toEqual([]);
    // Verworfen wartet sie nicht mehr
    await sql`update inbox_outgoing set status = 'verworfen'`;
    expect(await loeschen.contactUsage(doppelt)).toEqual([]);
  });

  it("prüft jeden Fremdschlüssel der Datenbank auf contacts", async () => {
    const rows = await sql`select c.conrelid::regclass::text as tabelle, a.attname as spalte from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
      where c.contype = 'f' and c.confrelid = 'contacts'::regclass`;
    const geprueft = loeschen.CONTACT_REFERENCES.flatMap(({ columns }) => columns.map((column) => `${getTableName(column.table)}.${column.name}`));
    // Diese beiden löscht Haben mit
    const mitgeloescht = ["contact_persons.contact_id", "contact_tags.contact_id"];
    expect([...geprueft, ...mitgeloescht].sort()).toEqual(rows.map((row) => `${row.tabelle}.${row.spalte}`).sort());
  });

  it("wartet auf einen Entwurf, der den Kontakt gerade wählt, und lehnt dann ab", async () => {
    let ergebnis: Promise<unknown> | undefined;
    let fertig = false;
    await sql.begin(async (tx) => {
      await tx`insert into invoices (contact_id, issue_date, due_date) values (${doppelt}, '2026-01-10', '2026-01-24')`;
      ergebnis = loeschen.deleteContact(actor, doppelt).then(
        () => null,
        (error: unknown) => error,
      );
      void ergebnis.then(() => (fertig = true));
      await vi.waitFor(wartetAufSperre);
      expect(fertig).toBe(false);
    });
    expect(String(await ergebnis)).toMatch(/verweisen: Rechnungen\./);
    expect(await namen()).toHaveLength(2);
  });

  it("legt keinen Ansprechpartner an einem Kontakt an, der gerade gelöscht wird, und sagt, dass es ihn nicht mehr gibt", async () => {
    const { createContactPerson } = await import("./contact-persons.ts");
    let ergebnis: Promise<unknown> | undefined;
    await sql.begin(async (tx) => {
      await tx`delete from contacts where id = ${doppelt}`;
      ergebnis = createContactPerson(actor, doppelt, { name: "Mara Beispiel" }).then(
        () => null,
        (error: unknown) => error,
      );
      await vi.waitFor(wartetAufSperre);
    });
    expect(String(await ergebnis)).toMatch(/Kontakt nicht gefunden\.$/);
  });

  it("behält die Antwort des BZSt mit dem Namen des gelöschten Kontakts im Jahresarchiv und als PDF", async () => {
    const [antwort] = await sql<{ id: string }[]>`insert into ustid_bestaetigungen
      (contact_id, art, anfragende_ustid, angefragte_ustid, status, anfrage_zeitpunkt, antwort, created_by)
      values (${doppelt}, 'einfach', 'DE123456789', 'ATU12345678', 'evatr-0000', '2026-03-10T10:00:00Z', '{}', 'x') returning id`;
    await contacts.updateContact(actor, doppelt, { ...kunde, name: "Nordwerk Wien GmbH" });
    // Der andere Kontakt steht auf einer höheren Version; sein Name gehört nicht an den Nachweis
    for (const ort of ["Bremen", "Kiel"]) await contacts.updateContact(actor, bleibt, { ...kunde, ort });
    await loeschen.deleteContact(actor, doppelt);

    const { kontaktFiles } = await import("../archiv/export-kontakte.ts");
    const dateien = new Map<string, string>();
    for await (const datei of kontaktFiles(2026)) dateien.set(datei.path, Buffer.from(datei.content as Uint8Array).toString());
    expect(dateien.get("stammdaten/ustid-bestaetigungen.csv")).toContain("Nordwerk Wien GmbH");
    const { ustIdBestaetigungPdf } = await import("./ustid-bestaetigung-pdf.ts");
    expect(await ustIdBestaetigungPdf(antwort!.id, "2026-12-24")).not.toBeNull();
    expect(await maengel("ustid_bestaetigungen", antwort!.id)).toEqual([]);
  });
});
