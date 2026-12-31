import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Zeichen in Rechnungen aus einem Fremdsystem, an denen später Storno oder Festschreiben scheitern (#4418): unsichtbare in
 * der Nummer und solche, die das Beleg-PDF nicht setzen kann. „東“ hat in keiner Schrift des Containers eine Glyphe; Emojis
 * setzt die Testumgebung teils aus Systemschriften.
 */

const BREITE_NULL = "\u200b";

describe.skipIf(!testDatabaseUrl)("Zeichen einer Rechnung aus dem Fremdsystem (Postgres)", () => {
  let foreign: typeof import("./fremdrechnung.ts");
  let eindeutig: typeof import("./fremdrechnung-eindeutig-datei.ts");
  let fremdstorno: typeof import("./fremdstorno.ts");
  let fremdkorrektur: typeof import("./fremdkorrektur-uebernommen.ts");
  let invoices: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  let contactId: string;
  let xmls: Record<"rechnung" | "storno" | "korrektur", string>;
  const actor = "test-user";
  const today = "2026-10-06";
  const pdf = new TextEncoder().encode("%PDF-1.7\n% Original aus dem Fremdsystem\n");

  beforeAll(async () => {
    sql = await setupTestDb();
    foreign = await import("./fremdrechnung.ts");
    eindeutig = await import("./fremdrechnung-eindeutig-datei.ts");
    fremdstorno = await import("./fremdstorno.ts");
    fremdkorrektur = await import("./fremdkorrektur-uebernommen.ts");
    invoices = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    const corrects = { number: "2026-034", issueDate: "2026-10-02" };
    const teil = [{ description: "Teilretoure", quantity: 1000, unit: "Psch." as const, unitPrice: 10_000, taxRate: 1900 as const }];
    xmls = {
      rechnung: (await buildEInvoice({ ...sampleDocument(), references: { buyerOrder: "PO-1", sellerOrder: "AU-1" } })).xml,
      storno: (await buildEInvoice({ ...sampleDocument({ kind: "storno" }), corrects })).xml,
      korrektur: (await buildEInvoice({ ...sampleDocument({ kind: "korrektur", number: "2026-036", lines: teil }), corrects })).xml,
    };
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const kunde = (name = "Beispiel GmbH") => ({
    kundennummer: "",
    name,
    strasse: "Marktplatz 3",
    plz: "93047",
    ort: "Regensburg",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
  });

  beforeEach(() => firma("SKR03"));

  async function firma(kontenrahmen: "SKR03" | "SKR04") {
    await leeren(sql)`truncate write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto, invoice_number_format)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', 'soll', ${kontenrahmen}, 14, '[]'::jsonb, '{JJJJ}-{NNN}')`;
    ({ id: contactId } = await contacts.createContact(actor, kunde()));
  }

  const input = (over: Record<string, unknown> = {}) => ({
    number: "2026-007",
    issueDate: "2026-09-25",
    dueDate: "2026-10-09",
    contactId,
    taxes: [{ rate: 1900, net: 400_000, tax: 76_000 }],
    ...over,
  });
  const uebernehmen = (over: Record<string, unknown> = {}) => foreign.adoptForeignInvoice(actor, input(over), pdf, kleinunternehmerStand);

  /** Die E-Rechnung als XML-Datei, mit ausgetauschtem Text */
  const datei = (art: keyof typeof xmls, tausch: Record<string, string> = {}) => ({
    bytes: new TextEncoder().encode(Object.entries(tausch).reduce((xml, [von, nach]) => xml.replaceAll(von, nach), xmls[art])),
    filename: `${art}.xml`,
    mimeType: "application/xml",
  });
  const dateiUebernehmen = async (file: ReturnType<typeof datei>, over: Record<string, unknown> = {}) =>
    foreign.adoptForeignInvoiceFile(actor, { ...(await foreign.foreignInvoiceProposal(file)), contactId, ...over }, file, kleinunternehmerStand);

  /** Stand vor #4418: eine festgeschriebene Rechnung mit Zeichen, die das Übernehmen heute ablehnt oder entfernt */
  async function frueherUebernommen(id: string, spalten: Record<string, string>, kaeufer?: string) {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update invoices set ${tx(spalten)} where id = ${id}`;
      await tx`update invoice_lines set description = ${`Rechnung ${spalten.number}`} where invoice_id = ${id}`;
      if (kaeufer) await tx`update invoices set buyer = jsonb_set(buyer, '{name}', to_jsonb(${kaeufer}::text)) where id = ${id}`;
    });
  }

  const anzahl = async () => (await sql`select count(*)::int as n from invoices`)[0]!.n as number;
  /** Konten mit Saldo: nach einem Storno keine */
  const mitSaldo = () => sql`select account from journal_lines group by account having sum(debit - credit) <> 0`;

  describe("unsichtbare Zeichen in der Nummer", () => {
    it("gelten nicht: Der Vorschlag nennt die Nummer ohne sie und sagt es, so wird sie gebucht", async () => {
      const file = datei("rechnung", { "2026-034": `2026-034${BREITE_NULL}` });
      const vorschlag = await foreign.foreignInvoiceProposal(file);
      expect(vorschlag.number).toBe("2026-034");
      expect(vorschlag.warnings).toEqual(["Aus der Rechnungsnummer hat Haben unsichtbare Zeichen entfernt (U+200B)."]);
      const { id } = await dateiUebernehmen(file);
      expect(await sql`select number, external_id from invoices where id = ${id}`).toEqual([{ number: "2026-034", external_id: "2026-034" }]);
    });

    it("aus den Angaben der REST-API und von Hand ebenso; nur unsichtbare sind keine Nummer", async () => {
      const angaben = { number: `\u2066SHOP-1${BREITE_NULL}` };
      const vorschlag = await foreign.foreignInvoiceProposal({ bytes: pdf, filename: "r.pdf", mimeType: "application/pdf" }, angaben);
      expect(vorschlag.number).toBe("SHOP-1");
      expect(vorschlag.warnings).toContain("Aus der Rechnungsnummer hat Haben unsichtbare Zeichen entfernt (U+2066, U+200B).");
      const { id } = await uebernehmen({ number: `SHOP-1${BREITE_NULL}` });
      expect(await sql`select number from invoices where id = ${id}`).toEqual([{ number: "SHOP-1" }]);
      await expect(uebernehmen({ number: BREITE_NULL })).rejects.toThrow(/Rechnungsnummer fehlt/);
    });

    it("machen aus einer vergebenen Nummer keine freie, auch wenn die vergebene selbst welche trägt", async () => {
      const { id } = await uebernehmen();
      const vergeben = "Die Rechnungsnummer 2026-007 gibt es in Haben schon.";
      await expect(uebernehmen({ number: `2026-007${BREITE_NULL}` })).rejects.toThrow(vergeben);
      await frueherUebernommen(id, { number: `2026-007${BREITE_NULL}`, external_id: `2026-007${BREITE_NULL}` });
      await expect(uebernehmen()).rejects.toThrow(vergeben);
      await expect(uebernehmen({ number: `2026-007${BREITE_NULL}` })).rejects.toThrow(vergeben);
      const file = datei("rechnung", { "2026-034": "2026-007" });
      expect(await eindeutig.eindeutigeFremdrechnung(file, null)).toMatchObject({ eindeutig: false, grund: vergeben });
      expect(await anzahl()).toBe(1);
    });

    it("zählen für den eigenen Nummernkreis nicht: Die nächste eigene Rechnung bekommt eine höhere Nummer", async () => {
      const { id } = await uebernehmen({ number: `2026-007${BREITE_NULL}` });
      const storno = await invoices.cancelInvoice(actor, id, today);
      expect(storno.number).toBe("2026-008");
    });

    it("stehen dem Storno und der Korrektur aus dem Fremdsystem nicht im Weg, weder in ihrer Nummer noch in BT-25", async () => {
      for (const frueher of [false, true]) {
        await firma("SKR03");
        const { id } = await dateiUebernehmen(datei("rechnung", { "2026-034": `2026-034${BREITE_NULL}` }));
        if (frueher) await frueherUebernommen(id, { number: `2026-034${BREITE_NULL}`, external_id: `2026-034${BREITE_NULL}` });

        const korrektur = datei("korrektur", { "2026-036": `${BREITE_NULL}2026-036`, "2026-034": `2026-034${BREITE_NULL}` });
        const { korrigiert, number } = await foreign.foreignInvoiceProposal(korrektur);
        expect({ number, korrigiert }).toMatchObject({ number: "2026-036", korrigiert: { invoiceId: id, problem: null } });

        const storno = datei("storno", { "2026-035": `2026-035${BREITE_NULL}` });
        const vorschlag = await foreign.foreignInvoiceProposal(storno);
        expect(vorschlag).toMatchObject({ number: "2026-035", cancels: { invoiceId: id, problem: null } });
        const angaben = { invoiceId: id, number: vorschlag.number, issueDate: vorschlag.issueDate };
        const { id: stornoId } = await fremdstorno.adoptForeignCancellationFile(actor, angaben, storno);
        expect(await sql`select number, corrects_id from invoices where id = ${stornoId}`).toEqual([{ number: "2026-035", corrects_id: id }]);
        expect(await mitSaldo()).toHaveLength(0);
      }
    });

    it("die Korrektur aus dem Fremdsystem wird mit der bereinigten Nummer gebucht", async () => {
      const { id } = await dateiUebernehmen(datei("rechnung"));
      const file = datei("korrektur", { "2026-036": `2026-036${BREITE_NULL}` });
      const { number, issueDate } = await foreign.foreignInvoiceProposal(file);
      const { id: korrekturId } = await fremdkorrektur.adoptForeignCorrectionFile(actor, { invoiceId: id, number, issueDate }, file);
      expect(await sql`select number, corrects_id from invoices where id = ${korrekturId}`).toEqual([{ number: "2026-036", corrects_id: id }]);
    });
  });

  describe("Zeichen, die das PDF nicht setzen kann", () => {
    const FELDER = [
      ["number", "Rechnungsnummer", "2026-034", "2026-東"],
      ["buyerOrderReference", "Bestellnummer", "PO-1", "PO-東"],
      ["sellerOrderReference", "Auftragsnummer", "AU-1", "AU-東"],
    ] as const;

    it.each(FELDER)("%s: Vorschlag und Übernehmen nennen Feld und Zeichen, gebucht wird nichts", async (feld, name, alt, neu) => {
      const meldung = new RegExp(`Die ${name} enthält das Zeichen „東“ \\(U\\+6771\\), das Haben nicht drucken kann`);
      const file = datei("rechnung", { [alt]: neu });
      const vorschlag = await foreign.foreignInvoiceProposal(file);
      expect(vorschlag.warnings).toEqual([expect.stringMatching(meldung)]);
      await expect(dateiUebernehmen(file)).rejects.toThrow(meldung);
      await expect(uebernehmen({ [feld]: neu })).rejects.toThrow(meldung);
      expect(await anzahl()).toBe(0);
    });

    it("Kundenname: ebenso, ob vom Kontakt oder vom Käufer der E-Rechnung", async () => {
      const meldung = /Der Kundenname enthält das Zeichen „東“ \(U\+6771\), das Haben nicht drucken kann/;
      const file = datei("rechnung", { "Beispiel GmbH": "東京 GmbH" });
      expect((await foreign.foreignInvoiceProposal(file)).warnings).toEqual([expect.stringMatching(meldung)]);
      const { id } = await contacts.createContact(actor, kunde("東京 GmbH"));
      expect((await foreign.foreignInvoiceProposal(file)).warnings).toEqual([expect.stringMatching(meldung)]);
      await expect(uebernehmen({ contactId: id })).rejects.toThrow(meldung);
      expect(await anzahl()).toBe(0);
    });

    it("lässt durch, was eine der mitgelieferten Schriften setzt, und unsichtbare Zeichen außerhalb der Nummer", async () => {
      const { id } = await contacts.createContact(actor, kunde("שלום ★ Łódź GmbH"));
      const { id: rechnungId } = await uebernehmen({ contactId: id, buyerOrderReference: "PO-✔\u200e", number: "№ 7/☎" });
      const storno = await invoices.cancelInvoice(actor, rechnungId, today);
      expect(storno.status).toBe("final");
    }, 30_000);

    it("nennt ein zusammengesetztes Emoji ganz und ein Steuerzeichen nur mit seinem Code", () => {
      expect(invoices.zeichenProblem("RE-👩‍🚀")).toBe("enthält das Zeichen „👩‍🚀“ (U+1F469 U+200D U+1F680), das Haben nicht drucken kann");
      expect(invoices.zeichenProblem("RE\u0007")).toBe("enthält das Zeichen U+0007, das Haben nicht drucken kann");
    });

    it("hält sich an einem übergroßen Namen aus einer E-Rechnung nicht auf", () => {
      // 20.000 verschiedene Buchstaben mit Vokalzeichen; jeder für sich geprüft dauerte es länger als die 5 Sekunden des Tests
      const zeichen = (i: number) => String.fromCodePoint(0x5d0 + (i % 27), 0x5b0 + (i % 10), 0x591 + (Math.floor(i / 270) % 28), 0x5bf + (i % 3));
      const name = Array.from({ length: 20_000 }, (_, i) => zeichen(i)).join("");
      expect(invoices.zeichenProblem(`${name}東`)).toBeNull();
    });

    it("das Storno aus dem Fremdsystem bleibt möglich, auch wenn seine Nummer ein solches Zeichen trägt", async () => {
      const { id } = await dateiUebernehmen(datei("rechnung"));
      const file = datei("storno", { "2026-035": "2026-東" });
      const vorschlag = await foreign.foreignInvoiceProposal(file);
      expect(vorschlag.warnings).toEqual([]);
      await fremdstorno.adoptForeignCancellationFile(actor, { invoiceId: id, number: vorschlag.number, issueDate: vorschlag.issueDate }, file);
      expect(await mitSaldo()).toHaveLength(0);
    });

    it.each(["SKR03", "SKR04"] as const)(
      "%s: Eine früher übernommene Rechnung mit solchen Zeichen lässt sich stornieren, das XML nennt sie unverändert",
      async (kontenrahmen) => {
        await firma(kontenrahmen);
        const { id } = await uebernehmen();
        const nummer = "2026-東-😀";
        const spalten = { number: nummer, external_id: nummer, buyer_order_reference: "PO-東", seller_order_reference: "AU-京" };
        await frueherUebernommen(id, spalten, "東京 GmbH");
        const storno = await invoices.cancelInvoice(actor, id, today);
        expect(storno).toMatchObject({ status: "final", kind: "storno", correctsId: id });
        const [{ xml }] = (await sql`select xml from invoices where id = ${storno.id}`) as unknown as [{ xml: string }];
        for (const text of [nummer, "PO-東", "AU-京", "東京 GmbH"]) expect(xml).toContain(text);
        expect(await mitSaldo()).toHaveLength(0);
      },
      30_000,
    );
  });
});
