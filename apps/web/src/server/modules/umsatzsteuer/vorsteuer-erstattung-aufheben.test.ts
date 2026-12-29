import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Aufheben und erneut ausgleichen bei Belegen ohne Freigabe zur Ausführung: die Gutschrift, die bereits Bezahltes erstattet
 * (#786), und die Rechnung, deren Leistungsjahr abgeschlossen ist. Die Berichtigung steht in dem Zeitraum, in dem das Geld
 * geflossen ist (§ 17 Abs. 1 UStG) bzw. Rechnung und Zahlung vorlagen (§ 15 Abs. 1 Satz 1 Nr. 1 UStG), und zwar einmal:
 * Bis zur Aufhebung gilt die erste Zuordnung (#782), die zweite bringt für denselben Tag nichts hinzu. Erst was die
 * Aufhebung zurücknimmt, trägt an ihrem Tag die neue Zuordnung. Kz 66 je Monat aus Journal und Nebenbüchern.
 */
describe.skipIf(!testDatabaseUrl)("Vorsteuer ohne Freigabe: nach dem Aufheben erneut ausgeglichen", () => {
  let figures: typeof import("./vat-figures.ts");
  let bank: typeof import("../bank/index.ts");
  let verrechnung: typeof import("../bank/verrechnung.ts");
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let sql: postgres.Sql;
  const actor = "erstattung-aufheben";
  let lauf = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    figures = await import("./vat-figures.ts");
    bank = await import("../bank/index.ts");
    verrechnung = await import("../bank/verrechnung.ts");
    documents = await import("../belege/documents.ts");
    cancellation = await import("../belege/cancellation.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(p: Variante, journalAb: number) {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, vat_return_submissions, year_closings,
      write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_amounts, document_splits, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban,
        versteuerung, kontenrahmen, rechtsform, kleinunternehmer, payment_term_days, journal_ab)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${p.versteuerung}, ${p.kontenrahmen}, 'einzelunternehmen', false, 14, ${journalAb})`;
  }

  /** Gebuchter Eingangsbeleg zu 19 %; negatives Netto ist eine Gutschrift, die bereits Bezahltes erstattet */
  async function beleg(datum: string, net: number, extra: { von?: string; bis?: string; privateShare?: number } = {}) {
    lauf++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, lauf % 251, Math.floor(lauf / 251), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `beleg-${lauf}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Stadtwerke Beispiel GmbH",
        supplierUstId: "",
        invoiceNumber: `E-${lauf}`,
        documentDate: datum,
        dueDate: null,
        serviceFrom: extra.von ?? null,
        serviceTo: extra.bis ?? null,
        category: "edv",
        payment: "bank",
        note: "",
        privateShare: extra.privateShare ?? 0,
        erstattetBezahltes: net < 0 && (extra.privateShare ?? 0) < 100,
        amounts: [{ taxRate: 1900, net, tax: (net * 19) / 100 }],
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Bankumsatz (Cent, negativ = Ausgang) */
  async function bankumsatz(betrag: number, datum: string) {
    const euro = (Math.abs(betrag) / 100).toFixed(2).replace(".", ",");
    const [jahr, monat, tag] = datum.split("-");
    const csv =
      `"Girokonto";"DE89 3704 0044 0532 0130 00"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${tag}.${monat}.${jahr!.slice(2)}";"${tag}.${monat}.${jahr!.slice(2)}";"Gebucht";"Stadtwerke Beispiel GmbH";"Testfirma";"Vorgang ${++lauf}";"${betrag < 0 ? "Ausgang" : "Eingang"}";"DE02100100100006820101";"${betrag < 0 ? "-" : ""}${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `umsatz-${lauf}.csv` }, null);
    const [umsatz] = await sql`select id from bank_transactions order by created_at desc limit 1`;
    return umsatz!.id as string;
  }

  /** Bankumsatz und Zuordnung auf den Beleg */
  async function zuordnen(documentId: string, betrag: number, datum: string) {
    const umsatz = await bankumsatz(betrag, datum);
    await bank.allocate(actor, { kind: "document", transactionId: umsatz, documentId, amount: betrag });
    const [z] = await sql`select id from allocations where transaction_id = ${umsatz} and reverses_id is null`;
    return z!.id as string;
  }

  /** Kz 66 je Monat von Dezember `jahr` an (Journal und Vorsteuer-Liste) und der Saldo des Zwischenkontos */
  async function stand(jahr: number, monate = 3) {
    const journal: number[] = [];
    const liste: number[] = [];
    for (let i = 0; i < monate; i++) {
      const f = await figures.computeVatFigures(i === 0 ? { year: jahr, month: 12 } : { year: jahr + 1, month: i });
      journal.push(f.kz66);
      liste.push(f.inputTax.reduce((s, a) => s + a.tax, 0));
    }
    const [z] = await sql`select coalesce(sum(debit - credit), 0)::int as saldo from journal_lines where account in ('1548', '1434')`;
    return { journal, liste, zw: z!.saldo as number };
  }

  /** Journal und Liste zeigen dieselben Monate */
  const gleich = (kz66: number[], zw: number) => ({ journal: kz66, liste: kz66, zw });

  type Variante = { kontenrahmen: "SKR03" | "SKR04"; versteuerung: "ist" | "soll" };

  for (const p of [
    { kontenrahmen: "SKR03", versteuerung: "ist" },
    { kontenrahmen: "SKR04", versteuerung: "soll" },
  ] satisfies Variante[]) {
    const n = `${p.kontenrahmen}/${p.versteuerung}`;

    /** Gutschrift über 119,00 € (19,00 € Steuer), am 05.12. erstattet, im Januar aufgehoben */
    async function erstattetUndAufgehoben(journalAb = 2026) {
      await firma(p, journalAb);
      const id = await beleg("2026-12-01", -10_000);
      const z = await zuordnen(id, 11_900, "2026-12-05");
      await bank.reverseAllocation(actor, z, "2027-01-15");
      return id;
    }

    // Journal (journal_ab 2026) und Nebenbücher (journal_ab 2030) je für sich
    for (const journalAb of [2026, 2030]) {
      it(`${n}, Journal ab ${journalAb}: Erstattung aufgehoben und vom Dezember erneut zugeordnet: nur Dezember`, async () => {
        const id = await erstattetUndAufgehoben(journalAb);
        await zuordnen(id, 11_900, "2026-12-10");
        expect(await stand(2026)).toEqual(gleich([-1_900, 0, 0], 0));
      });

      it(`${n}, Journal ab ${journalAb}: nur die Hälfte erneut: im Januar die andere Hälfte zurück`, async () => {
        const id = await erstattetUndAufgehoben(journalAb);
        await zuordnen(id, 5_950, "2026-12-10");
        expect(await stand(2026)).toEqual(gleich([-1_900, 950, 0], -950));
      });

      it(`${n}, Journal ab ${journalAb}: die neue Zuordnung im Februar wieder aufgehoben`, async () => {
        const id = await erstattetUndAufgehoben(journalAb);
        const neu = await zuordnen(id, 11_900, "2026-12-10");
        await bank.reverseAllocation(actor, neu, "2027-02-10");
        expect(await stand(2026)).toEqual(gleich([-1_900, 0, 1_900], -1_900));
      });

      // Der Storno nimmt die neue Zuordnung zurück; vom Nachtrag bleibt nichts stehen
      it(`${n}, Journal ab ${journalAb}: Gutschrift danach storniert: Erstattung im Dezember, Aufhebung im Januar`, async () => {
        const id = await erstattetUndAufgehoben(journalAb);
        const neu = await zuordnen(id, 11_900, "2026-12-10");
        await cancellation.cancelDocument(actor, id, { reason: "Falsch erfasst", allocationIds: [neu] }, "2027-02-10");
        expect(await stand(2026)).toEqual(gleich([-1_900, 1_900, 0], 0));
      });

      // Aufgehoben, bevor die erste Aufhebung wirkt: Dann steht ab dem 15.01. nichts mehr
      it(`${n}, Journal ab ${journalAb}: die neue Zuordnung noch im Dezember wieder aufgehoben`, async () => {
        const id = await erstattetUndAufgehoben(journalAb);
        const neu = await zuordnen(id, 11_900, "2026-12-10");
        await bank.reverseAllocation(actor, neu, "2026-12-20");
        expect(await stand(2026)).toEqual(gleich([-1_900, 1_900, 0], -1_900));
      });
    }

    it(`${n} zweimal aufgehoben und erneut zugeordnet: die Erstattung steht einmal im Dezember`, async () => {
      const id = await erstattetUndAufgehoben();
      const zweite = await zuordnen(id, 11_900, "2026-12-10");
      await bank.reverseAllocation(actor, zweite, "2027-02-10");
      await zuordnen(id, 11_900, "2026-12-15");
      expect(await stand(2026)).toEqual(gleich([-1_900, 0, 0], 0));
    });

    it(`${n} Verrechnung aufgehoben und erneut verrechnet: nur Dezember`, async () => {
      await firma(p, 2025);
      const gutschrift = await beleg("2025-12-01", -10_000);
      const verrechnen = async (date: string) => {
        // Ganz privat: Die Rechnung selbst bringt keine Vorsteuer, in Kz 66 steht nur die Gutschrift
        const rechnung = await beleg("2025-12-02", 10_000, { privateShare: 100 });
        return await verrechnung.settleDocuments(actor, { documentId: rechnung, counterDocumentId: gutschrift, amount: 11_900, date, note: "Verrechnet" });
      };
      const { ids } = await verrechnen("2025-12-05");
      await verrechnung.reverseSettlement(actor, ids[0]!, "2026-01-08");
      await verrechnen("2025-12-10");
      expect(await stand(2025)).toEqual(gleich([-1_900, 0, 0], 0));
    });

    // Leistung im Juni 2025, das Jahr ist beim Buchen schon abgeschlossen: keine Freigabe, die Vorsteuer kommt mit der
    // Zahlung. Die Nebenbücher führen sie nach dem Leistungsdatum, deshalb hier nur das Journal
    async function leistungsjahrGeschlossen() {
      await firma(p, 2024);
      await sql`insert into year_closings (year) values (2025)`;
      const id = await beleg("2024-12-01", 10_000, { von: "2025-06-01", bis: "2025-06-30" });
      const z = await zuordnen(id, -11_900, "2026-12-05");
      await bank.reverseAllocation(actor, z, "2027-01-15");
      return id;
    }

    it(`${n} Leistungsjahr abgeschlossen: aufgehoben und vom Dezember erneut bezahlt: nur Dezember`, async () => {
      const id = await leistungsjahrGeschlossen();
      await zuordnen(id, -11_900, "2026-12-10");
      const { journal, zw } = await stand(2026);
      expect({ journal, zw }).toEqual({ journal: [1_900, 0, 0], zw: 0 });
    });

    it(`${n} Leistungsjahr abgeschlossen: nach der neuen Zahlung eine Teilzahlung und deren Aufhebung`, async () => {
      const id = await leistungsjahrGeschlossen();
      const neu = await zuordnen(id, -5_950, "2026-12-10");
      await zuordnen(id, -5_950, "2027-02-05");
      await bank.reverseAllocation(actor, neu, "2027-03-10");
      const { journal, zw } = await stand(2026, 4);
      expect({ journal, zw }).toEqual({ journal: [1_900, -950, 950, -950], zw: 950 });
    });
  }
});
