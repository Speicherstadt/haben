import { formatDecimal, type BasisPoints } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { abweichendeSteuer, positionenAusDetail } from "../../../routes/_app/belege/-beleg-laden.ts";
import { aenderePositionen, positionenFuerSpeichern, saetzeDerPositionen } from "../../../routes/_app/belege/-beleg-positionen.ts";
import { gelesenOhnePosition, satzEntfernen } from "../../../routes/_app/belege/-beleg-satz-vom-beleg.ts";
import { basisWechseln } from "../../../routes/_app/belege/-beleg-steuer-gehalten.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { Extraction } from "./extraction.ts";

/*
 * Die Schritte aus dem Hinweis zur Versicherungsteuer (#4478), im Formular nachgestellt und gebucht: 1.000,00 € Beitrag und
 * 190,00 € Versicherungsteuer sind 1.190,00 € Aufwand ohne Vorsteuer (§ 4 Nr. 10 Buchst. a, § 15 Abs. 1 Satz 1 Nr. 1 UStG).
 */

vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

describe.skipIf(!testDatabaseUrl)("Hinweis zur Versicherungsteuer bis zur Buchung (Postgres, #4478)", () => {
  let belege: typeof import("./index.ts");
  let extraction: typeof import("./extraction.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    belege = await import("./index.ts");
    extraction = await import("./extraction.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(
      sql,
    )`truncate audit_log, audit_chain, kleinunternehmer_changes, document_cancellations, vat_returns, journal_lines, journal_entries, document_splits, document_amounts, documents,
      year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, false)`;
  }

  /** Hochgeladen und von der KI mit 1.000,00 € und 190,00 € Steuer zu diesem Satz ausgelesen */
  async function ausgelesen(steuersatz: string, mitZeile: boolean) {
    const ki: Extraction = {
      lieferant: "Musterversicherung AG",
      lieferantUstId: null,
      empfaenger: null,
      empfaengerUstId: null,
      rechnungsnummer: `V-${++seq}`,
      belegdatum: "2026-09-30",
      faelligAm: null,
      waehrung: "EUR",
      istGutschrift: false,
      betraege: [{ steuersatz, netto: "1000.00", steuer: "190.00", vorzeichen: "plus" }],
      positionen: mitZeile ? [{ beschreibung: "Berufshaftpflichtversicherung", steuersatz, netto: "1000.00" }] : null,
      brutto: "1190.00",
      kategorie: "versicherung",
      hinweis: null,
    };
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: ki, fields: extraction.toFields(ki) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 44, 78, seq]);
    const { id } = await belege.uploadDocument(actor, { bytes, filename: `beleg-${seq}.jpg` });
    return { id, ...(await belege.getDocument(id))! };
  }

  /** Das Formular nach den Schritten: bei einem Satz über 0 % „Brutto“ und seine Zeile weg, sonst die Steuer zu 0 % leer */
  function nachDenSchritten({ document, amounts, positionen }: Awaited<ReturnType<typeof ausgelesen>>, satz: BasisPoints) {
    const gelesen = belege.lautBelegGelesen(document.extraction);
    const anfang = gelesen?.zeilen ? ("netto" as const) : ("brutto" as const);
    const vorher = Object.fromEntries(abweichendeSteuer(positionen, amounts, false, true).map((a) => [a.taxRate, formatDecimal(a.tax)]));
    const steuer = satz > 0 ? vorher : { ...vorher, 0: "" };
    const geladen = positionenAusDetail(positionen, amounts, false, anfang);
    const basis = satz > 0 ? ("brutto" as const) : anfang;
    const gestellt = basis === anfang ? geladen : basisWechseln(geladen, steuer, anfang, basis).positionen;
    // Getippt: Das Feld ist erst leer, sonst rechnet das Formular bei gleichem Text nicht neu
    const { key } = gestellt[0]!;
    const danach = aenderePositionen(aenderePositionen(gestellt, key, { betrag: "", taxRate: 0 }, basis, steuer), key, { betrag: "1.190,00" }, basis, steuer);
    const { zusatz } = gelesenOhnePosition(
      gelesen,
      amounts.map((a) => a.taxRate),
      false,
    );
    const stand = { zusatz, steuer, verworfen: [] };
    const ende = satz > 0 ? satzEntfernen(stand, satz, zusatz) : stand;
    return { positionen: positionenFuerSpeichern(danach, basis), saetze: saetzeDerPositionen(danach, ende.steuer, basis), verworfen: ende.verworfen };
  }

  it.each([
    {
      rahmen: "SKR03",
      versteuerung: "ist",
      satz: "19",
      mitZeile: true,
      schritt: "entferne in den Summen die Zeile zu 19\u00a0%",
      aufwand: "4360",
      kreditor: "1600",
    },
    {
      rahmen: "SKR04",
      versteuerung: "soll",
      satz: "0",
      mitZeile: true,
      schritt: "Leere in den Summen die Umsatzsteuer zu 0 %",
      aufwand: "6400",
      kreditor: "3300",
    },
    {
      rahmen: "SKR03",
      versteuerung: "ist",
      satz: "0",
      mitZeile: false,
      schritt: "Leere in den Summen die Umsatzsteuer zu 0 %",
      aufwand: "4360",
      kreditor: "1600",
    },
  ] as const)(
    "$rahmen/$versteuerung, zu $satz % gelesen, Belegzeile $mitZeile: 1.190,00 € Aufwand ohne Vorsteuer",
    async (fall) => {
      await firma(fall.rahmen, fall.versteuerung);
      const beleg = await ausgelesen(fall.satz, fall.mitZeile);
      expect(beleg.document.extractionError).toContain(fall.schritt);
      const { positionen, saetze, verworfen } = nachDenSchritten(beleg, Number(fall.satz) * 100);
      expect(saetze).toMatchObject([{ taxRate: 0, net: 119_000, tax: 0 }]);
      const { supplierName, invoiceNumber, documentDate, statedGross } = beleg.document;
      await belege.updateDocument(actor, beleg.id, {
        ...{ supplierName, supplierUstId: "", invoiceNumber, documentDate, dueDate: null, payment: "bank", note: "" },
        ...{ reverseCharge: null, currency: "EUR", exchangeRate: null, amounts: [], statedGross, verworfeneSaetze: verworfen, positions: positionen },
      } as unknown as Parameters<typeof belege.updateDocument>[2]);
      await belege.bookDocument(actor, beleg.id);
      expect(await sql`select account, (debit - credit)::int as saldo from journal_lines order by saldo desc`).toEqual([
        { account: fall.aufwand, saldo: 119_000 },
        { account: fall.kreditor, saldo: -119_000 },
      ]);
    },
    60_000,
  );
});
