import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, draftInput, firma, umgebung, umsatz, type Zeile } from "./test-korrektur-ausbuchung.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Abgleich „Rechnung gegen Buchung“ (abgleich-beleg.ts) für Positionen regulär zu 0 % (#3407). Ihr Netto steht auf
 * 8290/4290 mit dem Schlüssel USt0; ohne USt0 in ERLOES_SCHLUESSEL fiele jede solche Rechnung als abweichendes Netto auf.
 * Nach dem Storno einer bezahlten Rechnung trägt die Buchung „Umsatzsteuer bis zur Rückzahlung“ für den Anteil zu 0 % eine
 * Zeile ohne Betrag auf den Forderungen; sie bleibt trotzdem eine reine Steuerumbuchung (#3908).
 */
describe.skipIf(!testDatabaseUrl)("Abgleich Rechnung gegen Buchung zu 0 % (Postgres, #3407, #3908)", () => {
  const u = umgebung();

  async function rechnung(zeilen: Zeile[], serviceFrom: string | null = null) {
    const draft = await u.invoices.createDraft(actor, { ...draftInput(u, zeilen, {}), serviceFrom });
    return u.invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand, { nullsatz: true });
  }

  async function zahle(invoiceId: string, amount: number, datum: string) {
    await u.bank.allocate(actor, { kind: "invoice", transactionId: await umsatz(u, amount, datum), invoiceId, amount });
  }

  /** Abweichungen zwischen Rechnung und Buchung: Posten, Journal, Rechnung */
  async function genannt() {
    const { abgleichJahr, abweichungen } = await import("./abgleich.ts");
    const { zeilen } = await abgleichJahr(2026, "2026-11-15");
    return abweichungen(zeilen.filter((z) => z.bereich === "beleg")).map((z) => [z.posten, z.journal, z.quelle]);
  }

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)("%s/%s: Photovoltaik zu 0 % ohne Abweichung zwischen Rechnung und Buchung", async (kontenrahmen, versteuerung) => {
    await firma(u, { kontenrahmen, versteuerung });
    await rechnung([{ netto: 1_450_099, satz: 0 }]);
    // Gebucht ist wirklich etwas: das Netto auf „Erlöse 0 % USt“
    const [netto] = await u.sql`select sum(credit - debit)::bigint as betrag from journal_lines where tax_code = 'USt0'`;
    expect(Number(netto!.betrag)).toBe(1_450_099);
    expect(await genannt()).toEqual([]);
  });

  /** 1.000,00 € zu 19 % und 500,00 € zu 0 %, brutto 1.690,00 €, bezahlt und storniert */
  async function bezahltUndStorniert(serviceFrom: string | null = null) {
    const { id } = await rechnung(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 50_000, satz: 0 },
      ],
      serviceFrom,
    );
    await zahle(id, 169_000, "2026-10-05");
    const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-10");
    return { id, storno: storno.id };
  }

  /** Bemessungsgrundlagen der Zeilen ohne Betrag zu 0 % in den Steuerumbuchungen */
  async function meldezeilen() {
    const zeilen = await u.sql<{ basis: number }[]>`
      select l.basis::int as basis from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'invoice' and l.tax_code = 'USt0' and l.debit = 0 and l.credit = 0 order by e.date`;
    return zeilen.map((z) => z.basis);
  }

  it.each([
    // Bei Soll hält Haben die Steuer bis zur Rückzahlung, bei Ist bucht erst die Rückzahlung
    ["SKR03", "soll", null, [50_000, -50_000]],
    ["SKR04", "soll", null, [50_000, -50_000]],
    ["SKR03", "ist", null, []],
    // Mit Leistungsdatum führt der Anzahlungsplan die Rechnung (advance_accounting), der Abgleich vergleicht sie nicht
    ["SKR04", "soll", "2026-09-01", null],
  ] as const)("%s/%s, Leistungsdatum %s: Storno und Erstattung zu 19 % und 0 % ohne Abweichung", async (kontenrahmen, versteuerung, leistung, erwartet) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, storno } = await bezahltUndStorniert(leistung);
    expect(await genannt(), "storniert").toEqual([]);
    await zahle(storno, -169_000, "2026-10-12");
    expect(await genannt(), "erstattet").toEqual([]);
    const [verfahren] = await u.sql`select advance_accounting from invoices where id = ${id}`;
    expect(verfahren!.advance_accounting).toBe(leistung ? "deferred" : null);
    if (erwartet) expect(await meldezeilen()).toEqual(erwartet);
  });

  /** Ändert mit abgeschalteten Triggern, wie jemand mit vollem Datenbankzugriff */
  async function verfaelsche(change: (tx: postgres.TransactionSql) => Promise<unknown>) {
    await u.sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await change(tx);
    });
  }

  it.each(["SKR03", "SKR04"] as const)("%s: meldet verfälschte Buchungen der stornierten Rechnung weiter", async (kontenrahmen) => {
    await firma(u, { kontenrahmen, versteuerung: "soll" });
    const { id } = await bezahltUndStorniert();
    const eintrag = async (beginn: string) => {
      const [e] = await u.sql<{ id: string }[]>`
        select id from journal_entries where source_type = 'invoice' and source_id = ${id} and description like ${`${beginn}%`}`;
      return e!.id;
    };
    const [buchung, umbuchung] = [await eintrag("Rechnung"), await eintrag("Umsatzsteuer bis zur Rückzahlung")];
    const netto = "Rechnung 2026-001: Netto";
    const steuer = "Rechnung 2026-001: Umsatzsteuer";

    await verfaelsche((tx) => tx`update journal_lines set credit = credit - 10000 where entry_id = ${buchung} and tax_code = 'USt0'`);
    expect(await genannt(), "Erlös zu 0 % verringert").toEqual([[netto, 140_000, 150_000]]);

    // Nur die Steuer der Rechnung trägt noch einen Betrag: keine Umbuchung, denn den Erlösen fehlt die Bemessungsgrundlage
    await verfaelsche((tx) => tx`update journal_lines set debit = 0, credit = 0 where entry_id = ${buchung} and credit <> 19000`);
    expect(await genannt(), "Erlöse ohne Betrag").toEqual([[netto, 0, 150_000]]);

    await verfaelsche((tx) => tx`update journal_lines set debit = 0, credit = 0 where entry_id = ${buchung}`);
    const ohneBetrag = [
      [netto, 0, 150_000],
      [steuer, 0, 19_000],
    ];
    expect(await genannt(), "Buchung ganz ohne Betrag").toEqual(ohneBetrag);

    await verfaelsche((tx) => tx`delete from journal_lines where entry_id = ${buchung}`);
    expect(await genannt(), "Buchung ohne Zeilen").toEqual(ohneBetrag);

    // Eine Umbuchung, die auf den Forderungen doch einen Betrag bucht, ist keine mehr
    await verfaelsche((tx) => tx`update journal_lines set debit = 10000 where entry_id = ${umbuchung} and tax_code = 'USt0'`);
    expect(await genannt(), "Umbuchung mit Betrag auf den Forderungen").toHaveLength(4);
  });
});
