import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Gespeicherte Lieferanschriften am Kontakt (#913): keine, eine oder mehrere, höchstens eine als Vorgabe. Jede Änderung
 * ersetzt die Liste, erhöht die Version des Kontakts und steht im Audit-Log; das Kontaktformular lässt sie stehen.
 * Alle Daten sind erfunden.
 */

const LAGER = { name: "Nordwerk Software GmbH, Lager Süd", adresszusatz: "Tor 3", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
const BAUSTELLE = { name: "Baustelle Hafencity", strasse: "Kaiserkai 1", plz: "20457", ort: "Hamburg", land: "DE" };

describe.skipIf(!testDatabaseUrl)("Lieferanschriften am Kontakt (Postgres, #913)", () => {
  let sql: postgres.Sql;
  let stammdaten: typeof import("./index.ts");
  const actor = "test-user";
  let contactId: string;
  const kunde = { kundennummer: "", name: "Nordwerk Software GmbH", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE" };
  const formular = { ...kunde, email: "", ustId: "", iban: "", leitwegId: "", defaultFormat: null };

  beforeAll(async () => {
    sql = await setupTestDb();
    stammdaten = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
    contactId = (await stammdaten.createContact(actor, formular)).id;
  });

  const gespeichert = async () => (await stammdaten.getContact(contactId))!.contact;

  it("speichert die Liste getrimmt, erhöht die Version und lässt sie beim Speichern des Formulars stehen", async () => {
    expect((await gespeichert()).lieferanschriften).toEqual([]);
    await stammdaten.setLieferanschriften(actor, contactId, [
      { ...LAGER, ort: " München ", vorgabe: true },
      { ...BAUSTELLE, vorgabe: false },
    ]);
    const nachher = await gespeichert();
    expect(nachher.lieferanschriften).toEqual([
      { ...LAGER, vorgabe: true },
      { ...BAUSTELLE, vorgabe: false },
    ]);
    expect(nachher.version).toBe(2);
    const [audit] = await sql`select action from audit_log where table_name = 'contacts' and action = 'UPDATE' order by id desc limit 1`;
    expect(audit).toBeDefined();

    // Das Formular schickt keine Lieferanschriften mit: Sie bleiben, wie sie sind
    await stammdaten.updateContact(actor, contactId, { ...formular, strasse: "Neue Straße 1" });
    expect((await gespeichert()).lieferanschriften).toHaveLength(2);

    await stammdaten.setLieferanschriften(actor, contactId, []);
    expect((await gespeichert()).lieferanschriften).toEqual([]);
  });

  it("lehnt zwei Vorgaben, fehlenden Ort und eine falsche deutsche PLZ ab", async () => {
    await expect(
      stammdaten.setLieferanschriften(actor, contactId, [
        { ...LAGER, vorgabe: true },
        { ...BAUSTELLE, vorgabe: true },
      ]),
    ).rejects.toThrow("Höchstens eine Lieferanschrift darf Vorgabe sein.");
    await expect(stammdaten.setLieferanschriften(actor, contactId, [{ ...LAGER, ort: "", vorgabe: false }])).rejects.toThrow(/Ort fehlt/);
    await expect(stammdaten.setLieferanschriften(actor, contactId, [{ ...LAGER, plz: "8033", vorgabe: false }])).rejects.toThrow();
    expect((await gespeichert()).lieferanschriften).toEqual([]);
  });

  it("meldet einen unbekannten Kontakt", async () => {
    await expect(stammdaten.setLieferanschriften(actor, "00000000-0000-4000-8000-000000000913", [])).rejects.toThrow(/Kontakt nicht gefunden/);
  });
});
