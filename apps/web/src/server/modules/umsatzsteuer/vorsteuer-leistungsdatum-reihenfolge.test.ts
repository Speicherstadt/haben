import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { nachts } from "../../test-kombinationen.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Reihenfolge der Zuordnungen bei einem Leistungsdatum nach dem Belegdatum (#693, #2202): Vor der Ausführung ist die
 * Vorsteuer nur abziehbar, soweit gezahlt (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG; UStAE 15.3 Abs. 1 Satz 2); eine Zahlung
 * nach der Ausführung zählt dafür nicht, auch wenn sie zuerst zugeordnet wird. Eine Aufhebung wirkt an ihrem Tag (#782).
 * Je Kontenrahmen und Versteuerung; Journal und Nebenbücher müssen je Monat gleich sein.
 */
describe.skipIf(!testDatabaseUrl)("Vorsteuer nach Leistungsdatum: Reihenfolge der Zuordnungen (#2202)", () => {
  let figures: typeof import("./vat-figures.ts");
  let bank: typeof import("../bank/index.ts");
  let documents: typeof import("../belege/documents.ts");
  let sql: postgres.Sql;
  const actor = "leistungsdatum-reihenfolge";
  let lauf = 0;
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 93]);

  beforeAll(async () => {
    sql = await setupTestDb();
    figures = await import("./vat-figures.ts");
    bank = await import("../bank/index.ts");
    documents = await import("../belege/documents.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Firma mit Journal ab `journalAb`: dann kommt Kz 66 aus dem Journal, die Nebenbücher sind die Gegenprobe */
  async function firma(optionen: { kleinunternehmer?: boolean; journalAb?: number; kontenrahmen?: "SKR03" | "SKR04"; versteuerung?: "ist" | "soll" } = {}) {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, vat_return_submissions, year_closings,
      write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_amounts, document_splits, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban,
        versteuerung, kontenrahmen, rechtsform, kleinunternehmer, payment_term_days, journal_ab)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${optionen.versteuerung ?? "ist"}, ${optionen.kontenrahmen ?? "SKR03"}, 'einzelunternehmen',
              ${optionen.kleinunternehmer ?? false}, 14, ${optionen.journalAb ?? 2030})`;
  }

  type Betrag = { taxRate: 700 | 1900; net: number; tax: number };

  /** Gebuchter Eingangsbeleg; Leistungszeitraum nur, wenn angegeben */
  async function beleg(input: {
    datum: string;
    amounts: (Betrag & { originalNet?: number; originalTax?: number })[];
    von?: string | null;
    bis?: string | null;
    privateShare?: number;
    payment?: "bank" | "kasse" | "privat";
    erstattetBezahltes?: boolean;
    extra?: Record<string, unknown>;
  }) {
    lauf++;
    const bytes = new Uint8Array([...JPEG, lauf % 251, Math.floor(lauf / 251)]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `beleg-${lauf}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Stadtwerke Beispiel GmbH",
        supplierUstId: "",
        invoiceNumber: `B-${lauf}`,
        documentDate: input.datum,
        dueDate: null,
        serviceFrom: input.von ?? null,
        serviceTo: input.bis ?? null,
        category: "edv",
        payment: input.payment ?? "bank",
        note: "",
        privateShare: input.privateShare ?? 0,
        amounts: input.amounts,
        ...(input.extra ?? {}),
        ...(input.erstattetBezahltes === undefined ? {} : { erstattetBezahltes: input.erstattetBezahltes }),
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Echter Bankumsatz mit einem Betrag (Cent, negativ = Ausgang); gibt die Umsatz-Id zurück */
  async function bankumsatz(betrag: number, datum: string) {
    const euro = (Math.abs(betrag) / 100).toFixed(2).replace(".", ",");
    const [jahr, monat, tag] = datum.split("-");
    const csv =
      `"Girokonto";"DE89 3704 0044 0532 0130 00"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${tag}.${monat}.${jahr!.slice(2)}";"${tag}.${monat}.${jahr!.slice(2)}";"Gebucht";"Stadtwerke Beispiel GmbH";"Testfirma";"Abschlag";"${betrag < 0 ? "Ausgang" : "Eingang"}";"DE02100100100006820101";"${betrag < 0 ? "-" : ""}${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `zahlung-${++lauf}.csv` }, null);
    const [umsatz] = await sql`select id from bank_transactions order by created_at desc limit 1`;
    return umsatz!.id as string;
  }

  /** Bankumsatz und Zuordnung auf den Beleg */
  async function zahlung(documentId: string, betrag: number, datum: string) {
    const umsatz = await bankumsatz(betrag, datum);
    await bank.allocate(actor, { kind: "document", transactionId: umsatz, documentId, amount: betrag });
    const [zuordnung] = await sql`select id from allocations where transaction_id = ${umsatz} and reverses_id is null`;
    return zuordnung!.id as string;
  }

  /** Kz 66 je Monat aus dem Journal und die Summe der Vorsteuer-Erläuterung aus den Belegen */
  async function beideQuellen(monate: { year: number; month: number }[]) {
    const journal: number[] = [];
    const nebenbuecher: (number | undefined)[] = [];
    for (const m of monate) {
      const f = await figures.computeVatFigures(m);
      journal.push(f.kz66);
      nebenbuecher.push(f.inputTax.reduce((s, a) => s + a.tax, 0));
    }
    return { journal, nebenbuecher };
  }
  /** Saldo des Zwischenkontos (SKR03 1548, SKR04 1434) über alle Buchungen */
  async function zw() {
    const [z] = await sql`select coalesce(sum(debit - credit), 0)::int as saldo from journal_lines where account in ('1548', '1434')`;
    return z!.saldo as number;
  }
  /** n Monate ab `von` (Jahr, Monat) */
  const M = (von: [number, number], n: number) =>
    Array.from({ length: n }, (_, i) => {
      const m = von[1] - 1 + i;
      return { year: von[0] + Math.floor(m / 12), month: (m % 12) + 1 };
    });

  for (const p of [
    { kontenrahmen: "SKR03" as const, versteuerung: "ist" as const },
    { kontenrahmen: "SKR04" as const, versteuerung: "soll" as const },
  ]) {
    const n = `${p.kontenrahmen}/${p.versteuerung}`;

    // Zahlung (Hälfte oder ganz) am 20.11. zugeordnet, am 15.01. (nach der Leistung am 01.12.) aufgehoben, danach am 22.11.
    // nachgereicht. Bis zur Aufhebung war vor der Leistung gezahlt (#782: die Aufhebung wirkt an ihrem Tag), Kz 66 im
    // November ist also die ganze Vorsteuer, nicht mehr: gezahlt zählt höchstens der Bruttobetrag des Belegs. Was die
    // Aufhebung im Januar auf das Zwischenkonto zurücklegt, wird am selben Tag wieder frei; die nachgereichte Zahlung darf
    // diese Freigabe nicht in den Dezember schieben (sonst Dezember +308/+616, Januar −308/−616, die Nebenbücher 0 und 0)
    for (const betrag of [-1_928, -3_856]) {
      it(`${n} Zahlung von ${-betrag} nach der Leistung aufgehoben, dann vor der Leistung nachgereicht: nur November`, async () => {
        await firma({ journalAb: 2026, ...p });
        const id = await beleg({ datum: "2026-11-02", von: "2026-12-01", bis: "2026-12-31", amounts: [{ taxRate: 1900, net: 3_240, tax: 616 }] });
        const z = await zahlung(id, betrag, "2026-11-20");
        await bank.reverseAllocation(actor, z, "2027-01-15");
        await zahlung(id, betrag, "2026-11-22");
        const q = await beideQuellen(M([2026, 11], 3));
        expect({ ...q, zw: await zw() }).toEqual({ journal: [616, 0, 0], nebenbuecher: [616, 0, 0], zw: 0 });
      });
    }

    // Vorkasse vor dem Rechnungsdatum, nachdem die Zahlung vom Januar schon zugeordnet ist: Freigabe zum Rechnungsdatum
    // nur mit ihrem Anteil
    nachts(`${n} Januar zuerst, dann Vorkasse vom 30.10.: Hälfte im November, Hälfte im Dezember`, async () => {
      await firma({ journalAb: 2026, ...p });
      const id = await beleg({ datum: "2026-11-02", von: "2026-12-01", bis: "2026-12-31", amounts: [{ taxRate: 1900, net: 3_240, tax: 616 }] });
      await zahlung(id, -1_928, "2027-01-10");
      await zahlung(id, -1_928, "2026-10-30");
      const q = await beideQuellen(M([2026, 10], 4));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [0, 308, 308, 0], nebenbuecher: [0, 308, 308, 0], zw: 0 });
    });

    // Privatanteil 50 %: Januar zuerst, dann November
    it(`${n} Privatanteil 50 %, Januar zuerst, dann November`, async () => {
      await firma({ journalAb: 2026, ...p });
      const id = await beleg({
        datum: "2026-11-02",
        von: "2026-12-01",
        bis: "2026-12-31",
        privateShare: 50,
        amounts: [{ taxRate: 1900, net: 3_240, tax: 616 }],
      });
      await zahlung(id, -1_928, "2027-01-10");
      await zahlung(id, -1_928, "2026-11-20");
      const q = await beideQuellen(M([2026, 11], 3));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [154, 154, 0], nebenbuecher: [154, 154, 0], zw: 0 });
    });

    // Januar zuerst, dann November, dann November aufgehoben am 25.11. (vor der Leistung)
    it(`${n} Januar zuerst, November danach, November am 25.11. aufgehoben`, async () => {
      await firma({ journalAb: 2026, ...p });
      const id = await beleg({ datum: "2026-11-02", von: "2026-12-01", bis: "2026-12-31", amounts: [{ taxRate: 1900, net: 3_240, tax: 616 }] });
      await zahlung(id, -1_928, "2027-01-10");
      const z = await zahlung(id, -1_928, "2026-11-20");
      await bank.reverseAllocation(actor, z, "2026-11-25");
      const q = await beideQuellen(M([2026, 11], 3));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [0, 616, 0], nebenbuecher: [0, 616, 0], zw: 0 });
    });

    // Januar zuerst, dann 20.11. mit Skonto als Rest: Skonto mindert, Rest mit der Leistung
    it(`${n} Januar zuerst, dann November mit Skonto`, async () => {
      await firma({ journalAb: 2026, ...p });
      const id = await beleg({ datum: "2026-11-02", von: "2026-12-01", bis: "2026-12-31", amounts: [{ taxRate: 1900, net: 3_240, tax: 616 }] });
      await zahlung(id, -1_928, "2027-01-10");
      const umsatz = await bankumsatz(-1_890, "2026-11-20");
      await bank.allocateWithRest(actor, { transactionId: umsatz, target: { kind: "document", documentId: id }, rest: "skontoErhalten" });
      const q = await beideQuellen(M([2026, 11], 3));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [302, 308, 0], nebenbuecher: [302, 308, 0], zw: 0 });
    });
    // Januar zuerst, dann November; November am 25.11. aufgehoben und wieder zugeordnet
    it(`${n} Januar zuerst, November aufgehoben und wieder zugeordnet: je die Hälfte im November und Dezember`, async () => {
      await firma({ journalAb: 2026, ...p });
      const id = await beleg({ datum: "2026-11-02", von: "2026-12-01", bis: "2026-12-31", amounts: [{ taxRate: 1900, net: 3_240, tax: 616 }] });
      await zahlung(id, -1_928, "2027-01-10");
      const umsatz = await bankumsatz(-1_928, "2026-11-20");
      await bank.allocate(actor, { kind: "document", transactionId: umsatz, documentId: id, amount: -1_928 });
      const [z] = await sql`select id from allocations where transaction_id = ${umsatz} and reverses_id is null`;
      await bank.reverseAllocation(actor, z!.id as string, "2026-11-25");
      await bank.allocate(actor, { kind: "document", transactionId: umsatz, documentId: id, amount: -1_928, reassignsId: z!.id as string });
      const q = await beideQuellen(M([2026, 11], 3));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [308, 308, 0], nebenbuecher: [308, 308, 0], zw: 0 });
    });

    // Falsch zugeordnete Zahlung vom 05.12. im Januar aufgehoben, danach die richtige vom 10.12. zugeordnet, Leistung im Juni:
    // Bis zur Aufhebung gilt die falsche (#782), danach die richtige. Kz 66 steht im Dezember einmal und bleibt danach null
    const wiederholt = async (
      vorher: number,
      nachher: number,
      tage: { zuerst: string; aufgehoben: string; danach: string },
      optionen: { rechnung?: string } = {},
    ) => {
      await firma({ journalAb: 2025, ...p });
      const id = await beleg({
        datum: optionen.rechnung ?? "2025-12-01",
        von: "2026-06-01",
        bis: "2026-06-30",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
      });
      const z = await zahlung(id, vorher, tage.zuerst);
      await bank.reverseAllocation(actor, z, tage.aufgehoben);
      const neu = await zahlung(id, nachher, tage.danach);
      return { id, neu };
    };
    const imDezember = { zuerst: "2025-12-05", aufgehoben: "2026-01-08", danach: "2025-12-10" };

    nachts(`${n} falsche Zahlung im Januar aufgehoben, richtige vom Dezember nachgereicht: nur Dezember`, async () => {
      await wiederholt(-11_900, -11_900, imDezember);
      const q = await beideQuellen(M([2025, 12], 7));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [1_900, 0, 0, 0, 0, 0, 0], nebenbuecher: [1_900, 0, 0, 0, 0, 0, 0], zw: 0 });
    });

    // Der umgekehrte Fall: Bis zur Aufhebung im Februar sind beide zugeordnet, die richtige vom Dezember reicht schon allein
    nachts(`${n} falsche Zahlung vom Januar aufgehoben, richtige vom Dezember nachgereicht: nur Dezember`, async () => {
      await wiederholt(-11_900, -11_900, { zuerst: "2026-01-05", aufgehoben: "2026-02-08", danach: "2025-12-10" });
      const q = await beideQuellen(M([2025, 12], 7));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [1_900, 0, 0, 0, 0, 0, 0], nebenbuecher: [1_900, 0, 0, 0, 0, 0, 0], zw: 0 });
    });

    // 100 € und 19 € Steuer; je Monat zählt der Unterschied dessen, was zu seinem Ende zugeordnet ist, höchstens 119 €
    const teile = async (vorgaenge: ({ zahlung: number; am: string } | { aufheben: number; am: string })[]) => {
      await firma({ journalAb: 2025, ...p });
      const id = await beleg({ datum: "2025-12-01", von: "2026-06-01", bis: "2026-06-30", amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }] });
      const zuordnungen: string[] = [];
      for (const v of vorgaenge) {
        if ("zahlung" in v) zuordnungen.push(await zahlung(id, v.zahlung, v.am));
        else await bank.reverseAllocation(actor, zuordnungen[v.aufheben]!, v.am);
      }
      return { journal: (await beideQuellen(M([2025, 12], 7))).journal, zw: await zw() };
    };

    nachts(`${n} Hälfte im Dezember, falsche Hälfte im Januar, richtige vom Dezember nachgereicht: nur Dezember`, async () => {
      const q = await teile([
        { zahlung: -5_950, am: "2025-12-05" },
        { zahlung: -5_950, am: "2026-01-05" },
        { aufheben: 1, am: "2026-02-08" },
        { zahlung: -5_950, am: "2025-12-10" },
      ]);
      expect(q).toEqual({ journal: [1_900, 0, 0, 0, 0, 0, 0], zw: 0 });
    });

    it(`${n} drei Teile, der erste aufgehoben und ersetzt: Februar mindert, März holt nach`, async () => {
      const q = await teile([
        { zahlung: -5_950, am: "2025-12-05" },
        { zahlung: -2_975, am: "2026-01-20" },
        { aufheben: 0, am: "2026-02-08" },
        { zahlung: -5_950, am: "2025-12-10" },
        { zahlung: -2_975, am: "2026-03-10" },
      ]);
      // Zugeordnet: Dezember 119,00 €, bis 08.02. gedeckelt auf 119,00 €, danach 89,25 € (14,25 €), im März wieder 119,00 €
      expect(q).toEqual({ journal: [1_900, 0, -475, 475, 0, 0, 0], zw: 0 });
    });

    // 2025 ist schon abgeschlossen und behält seine 19 €: Die Minderung kommt am nächsten offenen Tag, dem der Aufhebung
    nachts(`${n} falsche Zahlung im abgeschlossenen Jahr: die Minderung steht im Monat der Aufhebung`, async () => {
      await firma({ journalAb: 2024, ...p });
      const id = await beleg({ datum: "2024-12-01", von: "2026-06-01", bis: "2026-06-30", amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }] });
      const z = await zahlung(id, -11_900, "2025-12-05");
      await bank.reverseAllocation(actor, z, "2026-02-08");
      await sql`insert into year_closings (year) values (2025)`;
      await zahlung(id, -11_900, "2024-12-10");
      const { journal } = await beideQuellen([...M([2024, 12], 1), ...M([2025, 12], 7)]);
      expect({ journal, zw: await zw() }).toEqual({ journal: [1_900, 1_900, 0, -1_900, 0, 0, 0, 0], zw: 0 });
    });

    nachts(`${n} ebenso mit Teilzahlungen: der Unterschied im Januar, der Rest mit der Leistung`, async () => {
      await wiederholt(-5_950, -2_975, imDezember);
      const q = await beideQuellen(M([2025, 12], 7));
      // Ab dem 10.12. sind 89,25 € zugeordnet (14,25 € Steuer), ab dem 08.01. noch 29,75 € (4,75 €)
      expect({ ...q, zw: await zw() }).toEqual({ journal: [1_425, -950, 0, 0, 0, 0, 1_425], nebenbuecher: [1_425, -950, 0, 0, 0, 0, 1_425], zw: 0 });
    });

    it(`${n} ebenso, die richtige danach auch aufgehoben: Minderung an diesem Tag, frei mit der Leistung`, async () => {
      const { neu } = await wiederholt(-11_900, -11_900, imDezember);
      await bank.reverseAllocation(actor, neu, "2026-02-10");
      const q = await beideQuellen(M([2025, 12], 7));
      expect({ ...q, zw: await zw() }).toEqual({
        journal: [1_900, 0, -1_900, 0, 0, 0, 1_900],
        nebenbuecher: [1_900, 0, -1_900, 0, 0, 0, 1_900],
        zw: 0,
      });
    });

    nachts(`${n} ebenso als Vorkasse: nur im Monat der Rechnung`, async () => {
      await wiederholt(-11_900, -11_900, { zuerst: "2025-11-05", aufgehoben: "2026-01-08", danach: "2025-11-10" });
      const q = await beideQuellen(M([2025, 11], 8));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [0, 1_900, 0, 0, 0, 0, 0, 0], nebenbuecher: [0, 1_900, 0, 0, 0, 0, 0, 0], zw: 0 });
    });

    it(`${n} ebenso mit Skonto als Rest: im Januar nur die Steuer des Skontos zurück`, async () => {
      await firma({ journalAb: 2025, ...p });
      const id = await beleg({ datum: "2025-12-01", von: "2026-06-01", bis: "2026-06-30", amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }] });
      const z = await zahlung(id, -11_900, "2025-12-05");
      await bank.reverseAllocation(actor, z, "2026-01-08");
      const umsatz = await bankumsatz(-11_662, "2025-12-10");
      await bank.allocateWithRest(actor, { transactionId: umsatz, target: { kind: "document", documentId: id }, rest: "skontoErhalten" });
      // Nur das Journal, aus dem gemeldet wird: Die Belegliste zu Kz 66 zeigt die Minderung durch das Skonto hier nicht
      const { journal } = await beideQuellen(M([2025, 12], 7));
      expect({ journal, zw: await zw() }).toEqual({ journal: [1_900, -38, 0, 0, 0, 0, 0], zw: 0 });
    });

    it(`${n} ebenso bei einer Verrechnung mit der falschen Gutschrift: nur Dezember`, async () => {
      await firma({ journalAb: 2025, ...p });
      const verrechnung = await import("../bank/verrechnung.ts");
      const id = await beleg({ datum: "2025-12-01", von: "2026-06-01", bis: "2026-06-30", amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }] });
      const mitGutschrift = async (date: string) => {
        // Ganz privat: Die Gutschrift selbst mindert nichts, in Kz 66 steht nur die Rechnung
        const gs = await beleg({ datum: "2025-12-02", privateShare: 100, amounts: [{ taxRate: 1900, net: -10_000, tax: -1_900 }] });
        return await verrechnung.settleDocuments(actor, { documentId: id, counterDocumentId: gs, amount: 11_900, date, note: "Gutschrift" });
      };
      const { ids } = await mitGutschrift("2025-12-05");
      await verrechnung.reverseSettlement(actor, ids[0]!, "2026-01-08");
      await mitGutschrift("2025-12-10");
      const q = await beideQuellen(M([2025, 12], 7));
      expect({ ...q, zw: await zw() }).toEqual({ journal: [1_900, 0, 0, 0, 0, 0, 0], nebenbuecher: [1_900, 0, 0, 0, 0, 0, 0], zw: 0 });
    });
  }
});
