import type postgres from "postgres";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { toFields, type Extraction } from "../../../server/modules/belege/extraction-schema.ts";
import { lautBelegGelesen } from "../../../server/modules/belege/laut-beleg.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../../server/test-db.ts";
import { type DocumentFields, type DocumentRows, useDocumentRows } from "./-beleg-felder.ts";
import { documentFieldErrors, documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { neuePosition, wechsleBasis } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/*
 * Abrechnung mit alter Aufteilung (#3698): der Weg im Formular, den Hinweis und Doku nennen („speichere den Beleg neu“,
 * „Storniere sie und erfasse sie neu“), mit den Prüfungen, die vor „Buchen“ laufen. Alle Beträge erfunden.
 */

vi.mock("../../../server/modules/belege/extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../../server/modules/belege/extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

const container = {
  ...{ nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml" },
  ...{ addEventListener: () => {}, removeEventListener: () => {} },
  ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
} as unknown as HTMLElement;
function Probe({ data, melden }: { data: Detail; melden: (rows: DocumentRows) => void }) {
  melden(useDocumentRows(data, true));
  return null;
}

type Zeile = readonly [satz: string, netto: string, steuer: string];
const betraege = (...z: Zeile[]) => z.map(([steuersatz, netto, steuer]) => ({ steuersatz, netto, steuer, vorzeichen: "plus" })) as Extraction["betraege"];
const zeilen = (...z: (readonly [string, string])[]) =>
  z.map(([steuersatz, netto], i) => ({ beschreibung: `Posten ${i + 1}`, steuersatz, netto })) as Extraction["positionen"];
const antwort = (brutto: string, mehr: Partial<Extraction>): Extraction => ({
  ...{ lieferant: "Beispiel Hausverwaltung", lieferantUstId: null, empfaenger: null, empfaengerUstId: null, rechnungsnummer: "AW-5" },
  ...{ belegdatum: "2026-11-04", faelligAm: null, waehrung: "EUR", istGutschrift: false, kategorie: "miete" as const, hinweis: null },
  ...{ betraege: [], brutto, positionen: null, abrechnung: { aufwand: brutto, zahlungen: [], saldo: brutto } },
  ...mehr,
});
/** 100,00 € zu 19 % auf drei Zeilen, 100,00 € zu 7 %: das Beispiel aus Issue #3698 */
const nebenkosten = () =>
  antwort("226.00", {
    betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]),
    positionen: zeilen(["19", "33.33"], ["19", "33.33"], ["19", "33.34"], ["7", "100.00"]),
  });

describe.skipIf(!testDatabaseUrl)("Abrechnung mit alter Aufteilung: der Weg im Formular (Postgres)", () => {
  let documents: typeof import("../../../server/modules/belege/index.ts");
  let extraction: typeof import("../../../server/modules/belege/extraction.ts");
  let sql: postgres.Sql;
  const actor = "abrechnung-weg-test";
  let seq = 0;
  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../../../server/modules/belege/index.ts");
    extraction = await import("../../../server/modules/belege/extraction.ts");
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function auslesen(gelesen: Extraction) {
    seq++;
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 155, seq % 256]);
    return (await documents.uploadDocument(actor, { bytes, filename: `weg-${seq}.jpg` })).id;
  }

  /** Der Beleg, wie das Formular ihn öffnet: geändert?, was „Buchen“ aufhält, und was Speichern schickt */
  async function oeffnen(id: string) {
    const { document, amounts, positionen } = (await documents.getDocument(id))!;
    const { extraction: roh, ...doc } = document;
    const issues = documents.bookingIssueList(document, amounts, "2026-12-22", positionen);
    const data = {
      ...{ document: doc, amounts, positionen, issues, lautBeleg: lautBelegGelesen(roh as Record<string, unknown> | null) },
      ...{ privatanteilAmBeleg: false, kleinunternehmer: false, kleinunternehmerStand: { aenderungen: [], aktuell: false }, ohneVorsteuerabzug: false },
    } as unknown as Detail;
    const melden = vi.fn<(rows: DocumentRows) => void>();
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { data, melden })));
    await act(async () => root.unmount());
    const rows = melden.mock.lastCall![0];
    const f = {
      ...{ supplierName: doc.supplierName, supplierUstId: doc.supplierUstId, supplierContactId: null, invoiceNumber: doc.invoiceNumber, note: doc.note },
      ...{ documentDate: doc.documentDate ?? "", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: doc.reverseCharge, paidAt: "" },
      ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
      ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
    } as unknown as DocumentFields;
    const figures = documentFigures(f, rows, data, false);
    const fehler = Object.entries(documentFieldErrors(f, rows, figures, "2026-12-22")).flatMap(([feld, text]) =>
      text ? [`${feld}: ${text.replaceAll("\u00a0", " ")}`] : [],
    );
    /** Fehler und Eingabe mit einem geänderten Stand der Positionen, wie nach einem Klick im Formular */
    const geaendert = (mehr: Partial<DocumentRows>) => {
      const stand = { ...rows, ...mehr };
      const neu = documentFigures(f, stand, data, false);
      return { rest: documentFieldErrors(f, stand, neu, "2026-12-22").rest, eingabe: documentInput(f, stand, neu) as never };
    };
    return {
      dirty: rows.dirty,
      basis: rows.basis,
      rows,
      geaendert,
      fehler,
      eingabe: (note = doc.note) => ({ ...documentInput(f, rows, figures), note }) as never,
    };
  }
  const salden = async (id: string) =>
    Object.fromEntries(
      (
        await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
          from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id} group by l.account order by l.account`
      ).map((r) => [r.account, r.saldo]),
    );
  /** Stand v0.19.1: 226,00 € neu verteilt, je Satz 113,00 € */
  async function verschieben(id: string) {
    await sql`update document_amounts set net = 9496, tax = 1804 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10561, tax = 739 where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = 20057, tax = 2543 where id = ${id}`;
  }

  it("ausgelesener alter Entwurf: gilt als geändert, nichts hält „Buchen“ auf, Speichern und Buchen ergeben 19,00 € und 7,00 €", async () => {
    const id = await auslesen(nebenkosten());
    expect((await oeffnen(id)).dirty).toBe(false);
    await verschieben(id);
    const formular = await oeffnen(id);
    expect([formular.dirty, formular.fehler]).toEqual([true, []]);
    await documents.updateDocument(actor, id, formular.eingabe());
    const danach = await oeffnen(id);
    expect([danach.dirty, danach.fehler]).toEqual([false, []]);
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 700, "1576": 1_900, "1600": -22_600, "4210": 20_000 });
  }, 30_000);

  /** Gebucht mit v0.19.1 (18,04 € und 7,39 €), storniert, neu erfasst; die Positionen tragen wie dort die Steuer je Zeile */
  async function neuErfasst() {
    const id = await auslesen(nebenkosten());
    // Gespeichert steht an jeder Position die Steuer ihres Nettos (6,33 €, 6,33 €, 6,33 €, 7,00 €)
    await documents.updateDocument(actor, id, (await oeffnen(id)).eingabe());
    await documents.bookDocument(actor, id);
    await documents.cancelDocument(actor, id, { reason: "Steuer falsch aufgeteilt", allocationIds: [] }, "2026-12-01");
    const neuId = await documents.reenterDocument(actor, id);
    await verschieben(neuId);
    return neuId;
  }

  it("„Mit KI neu auslesen“ an der Neuerfassung macht sie buchbar, 19,00 € und 7,00 €", async () => {
    const neuId = await neuErfasst();
    const gelesen = nebenkosten();
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    await (await documents.reextractQueued(actor, neuId)).work;
    const formular = await oeffnen(neuId);
    expect([formular.dirty, formular.basis, formular.fehler]).toEqual([false, "netto", []]);
    await documents.bookDocument(actor, neuId);
    expect(await salden(neuId)).toEqual({ "1571": 700, "1576": 1_900, "1600": -22_600, "4210": 20_000 });
  }, 30_000);

  it("Rat der Doku: Fehlt der Neuerfassung ein Cent, hilft „Netto“ oder die verlangte Position; beides bucht auf einen Cent richtig", async () => {
    for (const weg of ["netto", "position"] as const) {
      const neuId = await neuErfasst();
      const { rows, geaendert } = await oeffnen(neuId);
      const stand =
        weg === "netto"
          ? geaendert({ basis: "netto", positionen: wechsleBasis(rows.positionen, "netto") })
          : geaendert({ positionen: [...rows.positionen, { ...neuePosition(rows.positionen, 700, "0,01"), description: "Rundung" }] });
      expect([weg, stand.rest]).toEqual([weg, null]);
      await documents.updateDocument(actor, neuId, stand.eingabe);
      await documents.bookDocument(actor, neuId);
      const g = await salden(neuId);
      expect([weg, Math.abs(g["1571"]! - 700) <= 1, Math.abs(g["1576"]! - 1_900) <= 1, g["1600"]]).toEqual([weg, true, true, -22_600]);
    }
  }, 30_000);

  it("Steuer 3 Cent anders gedruckt: Das Formular lässt nach einer geänderten Notiz buchen, die Steuer je Satz bleibt", async () => {
    const id = await auslesen(antwort("226.03", { betraege: betraege(["19", "100.00", "19.03"], ["7", "100.00", "7.00"]) }));
    const formular = await oeffnen(id);
    // „Buchen“ prüft das Formular, speichert die Notiz und bucht dann (bookNow in -beleg-aktionen.tsx)
    expect(formular.fehler).toEqual([]);
    await documents.updateDocument(actor, id, formular.eingabe("geprüft"));
    await documents.bookDocument(actor, id);
    const g = await salden(id);
    expect({ sieben: Math.abs(g["1571"]! - 700) <= 3, neunzehn: Math.abs(g["1576"]! - 1_903) <= 3, g }).toEqual({ sieben: true, neunzehn: true, g });
  }, 30_000);
});
