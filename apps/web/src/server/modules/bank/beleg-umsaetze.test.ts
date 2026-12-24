import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import type { BelegEingaben } from "./beleg-umsaetze.ts";

/* Bankumsätze am ungebuchten Beleg (#3876), das Beispiel aus dem Issue. Daten erfunden. */
describe.skipIf(!testDatabaseUrl)("Bankumsätze am ungebuchten Beleg (Postgres, #3876)", () => {
  let bank: typeof import("./index.ts");
  let documents: typeof import("../belege/index.ts");
  let sql: postgres.Sql;
  let giro: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    documents = await import("../belege/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_settlements, document_cancellations, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_amounts, documents, contacts, vat_returns, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'ist', 'SKR03')`;
    giro = await konto("Girokonto", "DE02120300000000202051");
  });

  async function konto(name: string, iban: string | null, purpose = "geschaeft", provider: string | null = null) {
    const [row] = await sql`insert into bank_accounts (name, iban, purpose, provider) values (${name}, ${iban}, ${purpose}, ${provider}) returning id`;
    return String(row!.id);
  }

  type Umsatz = { am?: string; betrag?: number; name?: string; zweck?: string; iban?: string | null; auf?: string; referenz?: string };
  async function umsatz({ am = "2026-12-05", betrag = -8560, name = "Kartenzahlung Marktplatz", zweck = "", iban = null, auf = giro, referenz }: Umsatz = {}) {
    const schluessel = crypto.randomUUID();
    const [quelle] = await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${auf}, 'a.csv', ${schluessel.replaceAll("-", "").repeat(2)}, 'swan', 1, 0) returning id`;
    const [row] =
      await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, counterparty_iban, purpose, dedup_hash, end_to_end_id)
      values (${auf}, ${quelle!.id}, ${am}, ${betrag}, ${name}, ${iban}, ${zweck}, ${schluessel}, ${referenz ?? null}) returning id`;
    return String(row!.id);
  }

  /** Beleg über 85,60 €, auf Wunsch gebucht */
  async function beleg({ nummer = "F-2001", datum = "2026-12-03", buchen = false } = {}) {
    const bytes = new TextEncoder().encode(`\u00ff${nummer}`);
    bytes.set([0xff, 0xd8, 0xff]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `${nummer}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Fachbuch Musterstadt",
        supplierUstId: "",
        invoiceNumber: nummer,
        documentDate: datum,
        dueDate: null,
        category: "literatur",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 700, net: 8000, tax: 560 }],
      }),
    );
    if (buchen) await documents.bookDocument(actor, id);
    return id;
  }

  const frage = async (id: string, rest: Partial<BelegEingaben> = {}) =>
    bank.umsaetzeZumBeleg({
      id,
      supplierName: "Fachbuch Musterstadt",
      supplierContactId: null,
      invoiceNumber: "F-2001",
      documentDate: "2026-12-03",
      dueDate: null,
      gross: 8560,
      payment: "bank",
      ...rest,
    });
  const gefunden = async (id: string, rest: Partial<BelegEingaben> = {}) => (await frage(id, rest)).treffer.map((t) => t.umsatz.id);

  it("zeigt im Beispiel den Umsatz mit Konto und fragt nach dem Jahr", async () => {
    const id = await beleg();
    const zahlung = await umsatz();
    expect(await frage(id, { documentDate: "2023-12-03" })).toEqual({
      belegdatum: "2026-12-03",
      treffer: [
        {
          umsatz: { id: zahlung, bookingDate: "2026-12-05", amount: -8560, counterpartyName: "Kartenzahlung Marktplatz", kontoId: giro, konto: "Girokonto" },
          gruende: ["Betrag stimmt exakt"],
          nurBetrag: true,
          tage: 1098,
        },
      ],
    });
  });

  it("folgt den Eingaben, nicht dem gespeicherten Beleg: Betrag, Kontakt und Bezahlung", async () => {
    const id = await beleg();
    const [kontakt] = await sql`insert into contacts (name, iban) values ('Fachbuch Musterstadt', 'DE12500105170648489890') returning id`;
    const andere = await umsatz({ betrag: -4000, iban: "DE12500105170648489890" });
    expect(await gefunden(id)).toEqual([]);
    expect(await gefunden(id, { gross: 4000 })).toEqual([andere]);
    expect(await gefunden(id, { gross: 4000, payment: "privat" })).toEqual([]);
    expect(await gefunden(id, { gross: 4000, payment: "privat", supplierContactId: String(kontakt!.id) })).toEqual([andere]);
  });

  it("zeigt an einer Gutschrift den Eingang", async () => {
    const id = await beleg();
    await umsatz();
    const eingang = await umsatz({ betrag: 8560 });
    expect(await gefunden(id, { gross: -8560 })).toEqual([eingang]);
  });

  it("lässt weg, was der Bankabgleich einem gebuchten Beleg vorschlägt", async () => {
    const id = await beleg();
    await beleg({ nummer: "F-1999", buchen: true });
    await umsatz({ zweck: "Rechnung F-1999" });
    const frei = await umsatz({ am: "2026-12-06" });
    expect(await gefunden(id)).toEqual([frei]);
  });

  it("lässt zugeordnete Umsätze und Geldtransit weg", async () => {
    const id = await beleg();
    const gebucht = await beleg({ nummer: "F-1999", buchen: true });
    const zugeordnet = await umsatz();
    await bank.allocate(actor, { kind: "document", transactionId: zugeordnet, documentId: gebucht, amount: -8560 });
    const tagesgeld = "DE44500105175407324931";
    await konto("Tagesgeld", tagesgeld);
    await umsatz({ name: "Testfirma", iban: tagesgeld });
    expect(await gefunden(id)).toEqual([]);
  });

  it("lässt einen teilweise zugeordneten Umsatz weg, auch wenn sein Rest genau passt", async () => {
    const id = await beleg();
    const gebucht = await beleg({ nummer: "F-1999", buchen: true });
    const teilweise = await umsatz({ betrag: -17120 });
    await bank.allocate(actor, { kind: "document", transactionId: teilweise, documentId: gebucht, amount: -8560 });
    expect(await gefunden(id)).toEqual([]);
  });

  it("lässt eine mögliche und eine bestätigte Dublette weg", async () => {
    const id = await beleg();
    const original = await umsatz();
    const doppelt = await umsatz();
    const [verdacht] = await sql`insert into bank_duplicate_reviews (transaction_id, original_transaction_id) values (${doppelt}, ${original}) returning id`;
    expect(await gefunden(id)).toEqual([original]);
    await bank.decideDuplicate(actor, { id: String(verdacht!.id), decision: "duplicate", requestId: crypto.randomUUID() });
    expect(await gefunden(id)).toEqual([original]);
  });

  it("zeigt den Einkauf mit PayPal, solange es keine Gegenbuchung gibt, wie der Bankabgleich", async () => {
    const id = await beleg();
    const paypal = await konto("PayPal", null, "zahlungsdienstleister", "paypal");
    const einkauf = await umsatz({ name: "PayPal Europe S.a.r.l. et Cie S.C.A" });
    expect(await gefunden(id)).toEqual([einkauf]);
    await umsatz({ betrag: 8560, name: "Bankgutschrift", auf: paypal });
    expect(await gefunden(id)).toEqual([]);
  });

  it("lässt Geldtransit über die gemeinsame Referenz weg (#1949)", async () => {
    const id = await beleg();
    const paypal = await konto("PayPal", null, "zahlungsdienstleister", "paypal");
    const referenz = "1049876543210";
    await umsatz({ name: "PayPal Europe S.a.r.l. et Cie S.C.A", referenz });
    await umsatz({ betrag: 8560, name: "Bankgutschrift", auf: paypal, referenz });
    expect(await gefunden(id, { gross: -8560 })).toEqual([]);
  });

  it("nimmt für die Steuerberatung nur den gespeicherten Beleg", async () => {
    const id = await beleg({ datum: "2023-12-03" });
    const zahlung = await umsatz();
    expect(await bank.umsaetzeZumGespeichertenBeleg(id)).toMatchObject({ belegdatum: "2026-12-03", treffer: [{ umsatz: { id: zahlung } }] });
    await sql`update documents set currency = 'USD', exchange_rate = '1.1' where id = ${id}`;
    expect((await bank.umsaetzeZumGespeichertenBeleg(id)).treffer).toEqual([]);
    expect((await bank.umsaetzeZumGespeichertenBeleg(crypto.randomUUID())).treffer).toEqual([]);
  });

  it("zeigt bei privat bezahlten Belegen keinen Umsatz des privaten Kontos", async () => {
    const id = await beleg();
    const privat = await konto("Privatkonto", "DE44500105175407324931", "privat");
    await umsatz({ name: "Fachbuch Musterstadt", auf: privat });
    expect(await gefunden(id, { payment: "privat" })).toEqual([]);
  });

  it("zeigt am gebuchten Beleg und ohne Betrag nichts", async () => {
    await umsatz();
    expect(await gefunden(await beleg({ nummer: "F-2002" }), { gross: 0 })).toEqual([]);
    expect(await gefunden(await beleg({ buchen: true }))).toEqual([]);
  });
});
