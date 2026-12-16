import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* IBAN und USt-IdNr. am Kontakt prüft Haben beim Speichern wie beim Verwenden; alte Stände blocken nur, wenn sie neu gespeichert werden (wie die PLZ, #914). */

describe.skipIf(!testDatabaseUrl)("IBAN und USt-IdNr. am Kontakt (Postgres)", () => {
  let sql: postgres.Sql;
  let contacts: typeof import("./contacts.ts");
  const actor = "test-user";
  const input = (ustId = "", iban = "") => ({
    kundennummer: "",
    name: "Nordwerk GmbH",
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId,
    iban,
    leitwegId: "",
    defaultFormat: null,
  });

  beforeAll(async () => {
    sql = await setupTestDb();
    contacts = await import("./contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  it("speichert eine gültige IBAN ohne Leerzeichen und eine USt-IdNr., die zu ihrem Land passt", async () => {
    const created = await contacts.createContact(actor, input("atu12345678", "de89 3704 0044 0532 0130 00"));
    expect(created.iban).toBe("DE89370400440532013000");
    expect(created.ustId).toBe("ATU12345678");
  });

  it("lehnt eine IBAN mit falscher Prüfziffer ab und nennt das Feld", async () => {
    await expect(contacts.createContact(actor, input("", "DE88370400440532013000"))).rejects.toMatchObject({
      message: "Die IBAN stimmt nicht (Prüfziffer oder Länge).",
      felder: ["iban"],
    });
  });

  it("lehnt eine deutsche USt-IdNr. ohne neun Ziffern und eine österreichische ohne U und acht Ziffern ab", async () => {
    await expect(contacts.createContact(actor, input("DE12345678"))).rejects.toMatchObject({
      message: "DE12345678: eine deutsche USt-IdNr. hat die Form DE123456789",
      felder: ["ustId"],
    });
    await expect(contacts.createContact(actor, input("ATU1234"))).rejects.toMatchObject({
      message: "ATU1234: eine USt-IdNr. aus Österreich hat nach AT ein U und acht Ziffern",
      felder: ["ustId"],
    });
  });

  it("lässt Länder zu, deren Aufbau Haben nicht kennt, wie die alte Regel am Kontakt", async () => {
    const created = await contacts.createContact(actor, input("GB1234567890"));
    expect(created.ustId).toBe("GB1234567890");
  });

  it("ändert einen alten Kontakt mit ungültiger IBAN oder USt-IdNr. nur, wenn die Angabe neu stimmt (#914)", async () => {
    // Stand von vor der Prüfung, direkt in der Datenbank wie ein Umzug aus einer anderen Instanz
    const [alt] = await sql`insert into contacts (name, iban, ust_id) values ('Alte Firma', 'DE00', 'DE1234567') returning *`;
    await expect(contacts.updateContact(actor, alt!.id, input("DE1234567", "DE00"))).resolves.toMatchObject({
      iban: "DE00",
      ustId: "DE1234567",
    });
    await expect(contacts.updateContact(actor, alt!.id, input("DE1234567", "DE88370400440532013000"))).rejects.toMatchObject({ felder: ["iban"] });
    await expect(contacts.updateContact(actor, alt!.id, input("ATU1234", "DE00"))).rejects.toMatchObject({ felder: ["ustId"] });
    // Mit neu gültigen Werten geht das Speichern
    await expect(contacts.updateContact(actor, alt!.id, input("ATU12345678", "DE89 3704 0044 0532 0130 00"))).resolves.toMatchObject({
      iban: "DE89370400440532013000",
      ustId: "ATU12345678",
    });
  });
});
