import { buildEInvoice, startvorlage, unprintableCharacter } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import { testschrift } from "@haben/dokumente/testschrift";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitEinerVerbindung } from "../../test-db-verbindung.ts";
import { pdfOf } from "../../test-erzeugtes-pdf.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { pdfText } from "./test-pdf-text.ts";

/*
 * Zeichen in Rechnungen aus einem Fremdsystem, an denen später Storno oder Festschreiben scheitern (#4418): unsichtbare in
 * der Nummer und solche, die das Beleg-PDF nicht setzen kann. „東“ hat in keiner Schrift des Containers eine Glyphe; Emojis
 * setzt die Testumgebung teils aus Systemschriften.
 */

const BREITE_NULL = "\u200b";
const SYSTEMSCHRIFT_SETZT_ES = (await unprintableCharacter("東")) === null;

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
    sql = await setupTestDb({ echtePdf: true });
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
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company, custom_fonts, beleg_layouts cascade`;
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
      // Ein geschütztes Leerzeichen am Rand nimmt JavaScript weg, btrim in Postgres nur auf Verlangen
      await frueherUebernommen(id, { number: `2026-007\u00a0${BREITE_NULL}` });
      await expect(uebernehmen()).rejects.toThrow(vergeben);
      const file = datei("rechnung", { "2026-034": "2026-007" });
      expect(await eindeutig.eindeutigeFremdrechnung(file, null)).toMatchObject({ eindeutig: false, grund: vergeben });
      expect(await anzahl()).toBe(1);
    });

    describe("liegen zwei gleich aussehende Nummern vor, gilt die genaue", () => {
      it("für das Storno aus dem Fremdsystem: die, die in der Datei steht (BT-25)", async () => {
        const { id: sichtbar } = await dateiUebernehmen(datei("rechnung"));
        const { id: unsichtbar } = await dateiUebernehmen(datei("rechnung", { "2026-034": "2026-099" }));
        await frueherUebernommen(unsichtbar, { number: `2026-034${BREITE_NULL}`, external_id: `2026-034${BREITE_NULL}` });
        const storniert = async (nummer: string) => (await foreign.foreignInvoiceProposal(datei("storno", { "2026-034": nummer }))).cancels?.invoiceId;
        expect(await storniert("2026-034")).toBe(sichtbar);
        expect(await storniert(`2026-034${BREITE_NULL}`)).toBe(unsichtbar);
        // Keine von beiden genau: Haben rät nicht
        expect(await storniert("2026-034\u2060")).toBeUndefined();
      });

      it("nennt die Datei zwei Rechnungen, zählt jede für sich: Haben schlägt keine vor", async () => {
        const { id } = await dateiUebernehmen(datei("rechnung"));
        await dateiUebernehmen(datei("rechnung", { "2026-034": "2026-099" }));
        const genannt = (number: string, gelieferteNummer = number) => ({ number, gelieferteNummer });
        const mitUnsichtbarem = genannt("2026-099", `2026-099${BREITE_NULL}`);
        expect(await fremdstorno.cancelledForeignInvoice([genannt("2026-034"), mitUnsichtbarem])).toBeNull();
        expect(await fremdstorno.cancelledForeignInvoice([genannt("2026-034"), genannt("2026-034", `2026-034${BREITE_NULL}`)])).toMatchObject({ id });
      });

      it("für die eigene Rechnung unter den Belegen", async () => {
        const { id } = await uebernehmen();
        const { id: andere } = await uebernehmen({ number: "2026-006" });
        await frueherUebernommen(andere, { number: `2026-007${BREITE_NULL}`, external_id: `2026-007${BREITE_NULL}` });
        // Nach einer Änderung liegt die Zeile in Postgres hinter der anderen
        await frueherUebernommen(id, { number: "2026-007" });
        const { knownInvoiceNumber } = await import("../belege/own-invoice.ts");
        expect(await knownInvoiceNumber("2026-007", 476_000, "EUR")).toBe("2026-007");
      });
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

  describe.skipIf(SYSTEMSCHRIFT_SETZT_ES)("Zeichen, die das PDF nicht setzen kann (sofern keine Systemschrift 東 setzt)", () => {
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

    it("lässt durch, was Typst aus einer anderen Schrift setzt, auch auf dem Storno, und unsichtbare Zeichen außerhalb der Nummer", async () => {
      const { id } = await contacts.createContact(actor, kunde("שלום ★ Łódź GmbH"));
      const { id: rechnungId } = await uebernehmen({ contactId: id, buyerOrderReference: "PO-✔\u200e", number: "№ 7/☎" });
      const text = pdfText(await pdfOf(await invoices.cancelInvoice(actor, rechnungId, today)));
      // ☎ für sich: Aus einer Systemschrift steht es auf eigener Höhe, pdftotext trennt es dann vom Rest
      if (text !== null) for (const teil of ["★", "Łódź GmbH", "PO-✔", "№ 7/", "☎"]) expect(text).toContain(teil);
    }, 30_000);

    it("nennt ein zusammengesetztes Zeichen ganz und ein Steuerzeichen nur mit seinem Code", async () => {
      expect(await invoices.zeichenProblem("RE-東\u{e0100}")).toBe("enthält das Zeichen „東\u{e0100}“ (U+6771 U+E0100), das Haben nicht drucken kann");
      expect(await invoices.zeichenProblem("RE\u0007")).toBe("enthält das Zeichen U+0007, das Haben nicht drucken kann");
    });

    it("sieht sich von einem übergroßen Namen aus einer E-Rechnung nur den Anfang an", async () => {
      expect(await invoices.zeichenProblem(`${"★".repeat(200)}東`)).toBeNull();
      expect(await invoices.zeichenProblem(`${"★".repeat(199)}東`)).toContain("東");
    });

    it("die Übernahme kommt mit der Verbindung ihrer Transaktion aus, auch wenn sie ein Zeichen ablehnt", async () => {
      await expect(mitEinerVerbindung(() => uebernehmen({ number: "2026-東" }))).rejects.toThrow(/Die Rechnungsnummer enthält das Zeichen „東“/);
      expect(await mitEinerVerbindung(() => uebernehmen())).toMatchObject({ id: expect.any(String) });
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
        const blatt = pdfText(await pdfOf(storno));
        if (blatt !== null) for (const text of ["2026-□-", "PO-□", "AU-□", "□□ GmbH"]) expect(blatt).toContain(text);
        expect(await mitSaldo()).toHaveLength(0);
      },
      30_000,
    );

    it("mit eigenem Layout ebenso; mit eigener Schrift, die mehr drucken könnte, bleibt es beim Hinweis", async () => {
      const layouts = await import("../stammdaten/layouts.ts");
      const layout = await layouts.createLayout(actor, { name: "Eigenes", art: "beleg", source: startvorlage("beleg") });
      if (!("id" in layout)) throw new Error("Rückfrage statt Anlegen");
      await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id: layout.id });
      await expect(uebernehmen({ buyerOrderReference: "PO-東" })).rejects.toThrow(/Die Bestellnummer enthält das Zeichen „東“/);
      const { saveFont } = await import("../stammdaten/schriften.ts");
      await saveFont(actor, { filename: "Testschrift-Regular.ttf", data: testschrift(), licenseConfirmed: true });
      expect((await foreign.foreignInvoiceProposal(datei("rechnung", { "PO-1": "PO-東" }))).warnings).toEqual([
        expect.stringMatching(/Die Bestellnummer enthält das Zeichen „東“ .*\. Enthält eine deiner eigenen Schriften das Zeichen, kann es bleiben\.$/),
      ]);
      const { id } = await uebernehmen({ buyerOrderReference: "PO-東" });
      const blatt = pdfText(await pdfOf(await invoices.cancelInvoice(actor, id, today)));
      if (blatt !== null) expect(blatt).toContain("PO-□");
    }, 60_000);
  });
});
