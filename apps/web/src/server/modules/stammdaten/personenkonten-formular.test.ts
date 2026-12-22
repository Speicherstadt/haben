import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Personenkonten im Kontaktformular (#1439): die nächste freie Nummer als Vorschlag, „Nummer vergeben“ beim Speichern und
 * der Kontakt, der eine doppelte Nummer schon hat. Bereiche nach DATEV-Kontenrahmen SKR 03 und SKR 04 (2026), jeweils S. 36.
 */
describe.skipIf(!testDatabaseUrl)("DATEV-Personenkonten im Kontaktformular (Postgres, #1439)", () => {
  let sql: postgres.Sql;
  let contacts: typeof import("./contacts.ts");
  let vergabe: typeof import("./personenkonten-vergabe.ts");
  const actor = "test-user";
  const input = (name: string, extra: Record<string, unknown> = {}) => ({
    kundennummer: "",
    name,
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    ...extra,
  });
  const LIEFERANT = { isCustomer: false, isSupplier: true };
  const lieferant = (name: string, extra: Record<string, unknown> = {}) => input(name, { ...LIEFERANT, ...extra });

  beforeAll(async () => {
    sql = await setupTestDb();
    contacts = await import("./contacts.ts");
    vergabe = await import("./personenkonten-vergabe.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate datev_personenkonten, reserved_ledger_accounts, contact_versions, contacts, company, journal_entries cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  const freihalten = (nummer: number, herkunft: string, name: string | null) =>
    sql`insert into reserved_ledger_accounts (role, number, source, partner_name) values ('kreditor', ${nummer}, ${herkunft}, ${name})`;

  describe("nächste freie Nummer", () => {
    it("beginnt je Rolle am Anfang des Bereichs und folgt der höchsten Nummer an einem Kontakt", async () => {
      expect(await vergabe.naechstePersonenkonten()).toEqual({ debitor: 10000, kreditor: 70000 });
      await contacts.createContact(actor, input("Beides GmbH", { isSupplier: true, debitorNr: 10041, kreditorNr: 70005 }));
      expect(await vergabe.naechstePersonenkonten()).toEqual({ debitor: 10042, kreditor: 70006 });
    });

    it("schlägt nie den Sammelkreditor, eine freigehaltene oder eine frühere Nummer eines Kontakts vor", async () => {
      const frueher = await contacts.createContact(actor, lieferant("Früher GmbH", { kreditorNr: 70000 }));
      await contacts.updateContact(actor, frueher.id, lieferant("Früher GmbH", { kreditorNr: null }));
      await freihalten(70001, "sammelkreditor", null);
      expect((await vergabe.naechstePersonenkonten()).kreditor).toBe(70002);
      await freihalten(70002, "sevdesk", "Gelöscht GmbH");
      expect((await vergabe.naechstePersonenkonten()).kreditor).toBe(70003);
    });

    it("ist nur ein Vorschlag: Ansehen vergibt und schreibt nichts", async () => {
      const protokoll = () => sql`select count(*)::int as n from audit_log`;
      const vorher = await protokoll();
      await vergabe.naechstePersonenkonten();
      expect(await vergabe.naechstePersonenkonten()).toEqual({ debitor: 10000, kreditor: 70000 });
      expect(await protokoll()).toEqual(vorher);
    });
  });

  describe("Nummer vergeben", () => {
    it("gibt einem neuen Kontakt beim Speichern die nächste freie Nummer, nur für die gewünschte Rolle", async () => {
      await freihalten(70000, "sammelkreditor", null);
      const neu = await contacts.createContact(actor, input("Neu GmbH", { isSupplier: true }), undefined, ["kreditor"]);
      expect(neu).toMatchObject({ debitorNr: null, kreditorNr: 70001 });
      const [version] = await sql`select data from contact_versions where contact_id = ${neu.id} and version = 1`;
      expect(version!.data).toMatchObject({ kreditor_nr: 70001 });
      expect(await contacts.createContact(actor, input("Beide GmbH", { isSupplier: true }), undefined, ["debitor", "kreditor"])).toMatchObject({
        debitorNr: 10000,
        kreditorNr: 70002,
      });
    });

    it("gibt sie auch einem vorhandenen Kontakt, in derselben Version wie die übrigen Änderungen", async () => {
      const da = await contacts.createContact(actor, lieferant("Da GmbH"));
      const danach = await contacts.updateContact(actor, da.id, lieferant("Da KG"), undefined, ["kreditor"]);
      expect(danach).toMatchObject({ name: "Da KG", kreditorNr: 70000, version: 2 });
    });

    it("lässt eine Nummer stehen, die der Kontakt seit dem Öffnen des Formulars bekommen hat, etwa durch einen Export", async () => {
      const da = await contacts.createContact(actor, lieferant("Da GmbH"));
      await vergabe.vergibPersonenkonten(actor, [{ contactId: da.id, rolle: "kreditor" }]);
      await contacts.createContact(actor, lieferant("Danach GmbH", { kreditorNr: 70010 }));
      expect((await contacts.updateContact(actor, da.id, lieferant("Da GmbH"), undefined, ["kreditor"])).kreditorNr).toBe(70000);
    });

    it("vergibt bei gleichzeitigem Speichern jede Nummer nur einmal, auch neben Export und Eingabe von Hand", async () => {
      const bestand = await contacts.createContact(actor, lieferant("Bestand GmbH"));
      const export1 = await contacts.createContact(actor, lieferant("Export GmbH"));
      const vergebene = await Promise.all([
        ...Array.from({ length: 6 }, (_, i) => contacts.createContact(actor, lieferant(`Neu ${i} GmbH`), undefined, ["kreditor"]).then((c) => c.kreditorNr)),
        contacts.updateContact(actor, bestand.id, lieferant("Bestand GmbH"), undefined, ["kreditor"]).then((c) => c.kreditorNr),
        vergabe.vergibPersonenkonten(actor, [{ contactId: export1.id, rolle: "kreditor" }]).then((m) => m.get(`${export1.id}:kreditor`)),
      ]);
      expect([...vergebene].sort()).toEqual([70000, 70001, 70002, 70003, 70004, 70005, 70006, 70007]);
      // Von Hand dieselbe Nummer, die gleichzeitig vergeben wird: Beides geht oder die Eingabe scheitert mit dem Namen, nie doppelt
      const [hand, automatisch] = await Promise.allSettled([
        contacts.createContact(actor, lieferant("Hand GmbH", { kreditorNr: 70008 })),
        contacts.createContact(actor, lieferant("Automatisch GmbH"), undefined, ["kreditor"]),
      ]);
      expect(automatisch.status).toBe("fulfilled");
      if (hand.status === "rejected") expect(hand.reason).toMatchObject({ message: "Kreditor 70008 hat schon „Automatisch GmbH“.", felder: ["kreditorNr"] });
      const [{ doppelt }] = (await sql`select count(*)::int - count(distinct kreditor_nr)::int as doppelt from contacts where kreditor_nr is not null`) as [
        { doppelt: number },
      ];
      expect(doppelt).toBe(0);
    });

    it("kommt gleichzeitig mit CSV-Import, Sammelkreditor und Eingabe von Hand nie an dieselbe Nummer", async () => {
      const csv = await import("../datenimport/csv-import.ts");
      const { saveDatevNumbers } = await import("../auswertungen/index.ts");
      const datei = new TextEncoder().encode("Name;Lieferant;DATEV-Kreditor\nImport GmbH;ja;70001\n");
      const ergebnisse = await Promise.allSettled([
        ...Array.from({ length: 4 }, (_, i) => contacts.createContact(actor, lieferant(`Neu ${i} GmbH`), undefined, ["kreditor"])),
        csv.runCsvImport(actor, datei, csv.csvImportOptionsSchema.parse({ kind: "kontakte" })),
        saveDatevNumbers(actor, { beraterNr: "1001", mandantNr: "1", personenkontenAb: 2026, sammelkreditor: 70002 }),
        contacts.createContact(actor, lieferant("Hand GmbH", { kreditorNr: 70003 })),
      ]);
      // Wer zuerst kommt, ist offen: „Nummer vergeben“ weicht aus, die drei mit fester Nummer gelingen oder nennen den Grund
      const automatisch = ergebnisse.slice(0, 4) as PromiseSettledResult<{ kreditorNr: number | null }>[];
      expect(automatisch.map((e) => (e.status === "fulfilled" ? typeof e.value.kreditorNr : String(e.reason)))).toEqual(Array(4).fill("number"));
      for (const e of ergebnisse.slice(4)) if (e.status === "rejected") expect(String(e.reason)).toMatch(/Neu \d GmbH|Nichts zu übernehmen/);
      const belegt = await sql<{ nr: number }[]>`select kreditor_nr as nr from contacts where kreditor_nr is not null union all
        select number from reserved_ledger_accounts where role = 'kreditor'`;
      expect(new Set(belegt.map((r) => r.nr)).size).toBe(belegt.length);
    });

    it("verbraucht keine Nummer, wenn das Speichern danach scheitert", async () => {
      await contacts.createContact(actor, input("Da GmbH", { debitorNr: 10000 }));
      const doppelt = input("Neu GmbH", { isSupplier: true, debitorNr: 10000 });
      await expect(contacts.createContact(actor, doppelt, undefined, ["kreditor"])).rejects.toMatchObject({ felder: ["debitorNr"] });
      expect((await contacts.createContact(actor, lieferant("Danach GmbH"), undefined, ["kreditor"])).kreditorNr).toBe(70000);
    });

    it("vergibt keine Nummer für eine Rolle, die der Kontakt nicht hat", async () => {
      await expect(contacts.createContact(actor, input("Nur Kunde GmbH"), undefined, ["kreditor"])).rejects.toMatchObject({
        message: "Einen Kreditor bekommt nur ein Lieferant. Setze beim Kontakt den Haken „Lieferant“.",
        felder: ["kreditorNr"],
      });
      await expect(contacts.createContact(actor, lieferant("Nur Lieferant GmbH"), undefined, ["debitor"])).rejects.toMatchObject({
        message: "Einen Debitor bekommt nur ein Kunde. Setze beim Kontakt den Haken „Kunde“.",
        felder: ["debitorNr"],
      });
      expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 0 }]);
    });

    it("nennt das Feld, wenn der Bereich voll ist, und legt den Kontakt nicht an", async () => {
      const frueher = await contacts.createContact(actor, lieferant("Früherer Lieferant"));
      await sql`insert into contact_versions (contact_id, version, data)
        select ${frueher.id}, n - 69998, jsonb_build_object('kreditor_nr', n) from generate_series(70000, 99999) n`;
      expect((await vergabe.naechstePersonenkonten()).kreditor).toBeNull();
      await expect(contacts.createContact(actor, lieferant("Neu GmbH"), undefined, ["kreditor"])).rejects.toMatchObject({
        message: "Keine freie Kreditornummer mehr (70000 bis 99999).",
        felder: ["kreditorNr"],
      });
      expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 1 }]);
    }, 30_000);
  });

  describe("doppelte Nummer", () => {
    it("nennt den Kontakt, der sie hat, für den Link am Feld; nicht einen, der sie früher hatte", async () => {
      const alt = await contacts.createContact(actor, lieferant("Alt GmbH", { kreditorNr: 70001 }));
      expect(await vergabe.personenkontoInhaber("kreditor", 70001)).toBe(alt.id);
      await contacts.updateContact(actor, alt.id, lieferant("Alt GmbH", { kreditorNr: null }));
      expect(await vergabe.personenkontoInhaber("kreditor", 70001)).toBeNull();
      expect(await vergabe.personenkontoInhaber("debitor", 10000)).toBeNull();
    });

    it("lässt bei gleichzeitigem Speichern derselben Nummer genau einen Kontakt gewinnen; der andere erfährt, wer sie hat", async () => {
      const ergebnisse = await Promise.allSettled(
        ["Eins GmbH", "Zwei GmbH"].map((name) => contacts.createContact(actor, lieferant(name, { kreditorNr: 70005 }))),
      );
      const [gewinner] = ergebnisse.flatMap((e) => (e.status === "fulfilled" ? [e.value.name] : []));
      const fehler = ergebnisse.flatMap((e) => (e.status === "rejected" ? [e.reason] : []));
      expect(fehler).toHaveLength(1);
      expect(fehler[0]).toMatchObject({ message: `Kreditor 70005 hat schon „${gewinner}“.`, felder: ["kreditorNr"] });
    });
  });

  it("lässt die Nummer einer abgewählten Rolle am Kontakt, wenn das Formular sie nicht mitschickt", async () => {
    const beides = await contacts.createContact(actor, input("Beides GmbH", { isSupplier: true, debitorNr: 10001, kreditorNr: 70001 }));
    expect(await contacts.updateContact(actor, beides.id, lieferant("Beides GmbH", { kreditorNr: 70001 }))).toMatchObject({
      isCustomer: false,
      debitorNr: 10001,
      kreditorNr: 70001,
    });
  });
});
