import {
  andererMix,
  erfasstVorAusbuchung,
  kalenderjahr,
  recordedTaxShares,
  settlementTaxShares,
  type BasisPoints,
  type InvoiceTotals,
  type TaxShare,
} from "@haben/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoicePaymentGroups, invoiceTaxReader, invoiceTotalsById, mixeNachVerrechnungen, verrechnungsZeilen } from "../rechnungen/index.ts";
import { nachgebuchtHinweis, type VerrechnungsZeile } from "./abgleich-steuerumbuchung.ts";

/*
 * Vorgang gegen Buchung: Zahlungen von vor #3862. Berichtigt eine verrechnete Korrektur einen Steuersatz (19 % auf 7 %), trägt
 * die Zahlung danach auch den neuen Satz. Bis #3862 fehlte er: Bei Ist buchten Zahlungen und Bareinnahmen die Steuer nur zu
 * den Sätzen der Rechnung, bei Soll Skonto und Forderungsausfall ihre Berichtigung. Haben ändert diese Buchungen nicht von
 * selbst, der Abgleich nennt sie.
 *
 * Nachgerechnet wird nur eine Buchung ohne den neuen Satz (`fehlerJe`). Alle anderen gelten als richtig gebucht und nehmen
 * höchstens den Fehler davor auf, weil sie gegen das bis dahin Erfasste rechnen (settlementTaxShares): Eine weitere Zahlung
 * gleicht ihn aus, dann ist nichts mehr zu nennen. Eine Ausbuchung des ganzen Rests verschiebt ihn bei Ist nur, denn sie meldet
 * nichts.
 *
 * Mit Leistungsdatum bucht der Anzahlungsplan die Steuer, aus denselben gespeicherten Anteilen. Fehlt dort der neue Satz, passt
 * seine Buchung zum Plan, aber nicht zur Korrektur; auch das steht hier.
 *
 * Eine stornierte Rechnung, deren Zahlungen ganz erstattet sind, steht hier nicht: Die Erstattung nimmt zurück, was sie erfasst
 * haben, auch den Fehler.
 *
 * Es zählt der Stand am Ende des Jahres: Gleicht erst ein späteres Jahr aus (Zahlung, Erstattung, Aufhebung), bleibt das alte
 * genannt, wie in abgleich-steuerumbuchung.ts. Die Steuer gehört ins Jahr der Zahlung (§ 16 Abs. 1 UStG).
 *
 * Grenze: Stand bei einer alten Ausbuchung noch eine zweite Korrektur offen, verteilte sie sich über den Rest danach
 * (restNachKorrekturen). Der Abgleich nennt sie, rechnet das erwartete Entgelt aber ohne diese Korrektur; aufgehoben und neu
 * gebucht stimmt es.
 */

interface Ausgleich {
  zahlung: boolean;
  id: string;
  datum: string;
  betrag: number;
  hebtAuf: string | null;
  /** Gespeicherter Anteil, falls er zu dieser Rechnung gerechnet ist */
  anteile: TaxShare[] | null;
  /** Zahl der Verrechnungszeilen, die es beim Buchen schon gab */
  verrechnungenDavor: number;
}

/** Zahlungen und Ausbuchungen einer Rechnung samt der ersetzten (invoicePaymentGroup), in der Reihenfolge der Buchung */
async function ausgleicheZu(gruppe: string[], q: Db | Tx): Promise<Ausgleich[]> {
  const rows = await q.execute<{
    zahlung: boolean;
    id: string;
    datum: string;
    amount: string;
    reverses_id: string | null;
    anteile: TaxShare[] | null;
    davor: number;
  }>(sql`
    select x.zahlung, x.id, x.datum::text, x.amount, x.reverses_id,
      case when x.tax_shares_invoice_id = x.invoice_id then x.tax_shares end as anteile,
      (select count(*)::int from invoice_settlements s where s.invoice_id in ${gruppe} and s.created_at < x.created_at) as davor
    from (
      select a.invoice_id, true as zahlung, a.id, coalesce(a.date, b.booking_date) as datum, a.amount, a.reverses_id, a.tax_shares, a.tax_shares_invoice_id, a.created_at
        from allocations a join bank_transactions b on b.id = a.transaction_id where a.invoice_id in ${gruppe}
      union all select invoice_id, true, id, date, amount, reverses_id, tax_shares, tax_shares_invoice_id, created_at from cash_entries where invoice_id in ${gruppe}
      union all select invoice_id, false, id, date, amount, reverses_id, tax_shares, tax_shares_invoice_id, created_at from write_offs where invoice_id in ${gruppe}
    ) x
    -- Zahlung und Skonto in einem Schritt haben dasselbe created_at, die Zahlung ist zuerst gebucht (allocateWithRest)
    order by x.created_at, x.zahlung desc, x.id`);
  return [...rows].map((r) => ({
    zahlung: r.zahlung,
    id: r.id,
    datum: r.datum,
    betrag: Number(r.amount),
    hebtAuf: r.reverses_id,
    anteile: r.anteile,
    verrechnungenDavor: r.davor,
  }));
}

/** Verrechnete Rechnungen mit einem neuen Steuersatz aus der Gegenrechnung, mit dem, was die Prüfung braucht */
async function mitNeuemSatz(q: Db | Tx) {
  const i = schema.invoices;
  const rechnungen = await q
    .select()
    .from(i)
    .where(and(eq(i.status, "final"), inArray(i.id, q.select({ id: schema.invoiceSettlements.invoiceId }).from(schema.invoiceSettlements))));
  if (rechnungen.length === 0) return [];
  const ids = rechnungen.map((r) => r.id);
  const gruppen = await invoicePaymentGroups(ids, q);
  const stornos = await q
    .select({ id: i.id, rechnung: i.correctsId })
    .from(i)
    .where(and(eq(i.status, "final"), eq(i.kind, "storno"), inArray(i.correctsId, ids)));
  const totals = await invoiceTotalsById(ids, q);
  const zeilen = await verrechnungsZeilen([...new Set([...gruppen.values()].flat())], q);
  const gegen = await invoiceTotalsById([...new Set(zeilen.map((z) => z.counterInvoiceId))], q);
  return rechnungen.flatMap((invoice) => {
    const gruppe = gruppen.get(invoice.id)!;
    const storno = stornos.find((s) => s.rechnung === invoice.id)?.id;
    const eigene = zeilen.filter((z) => gruppe.includes(z.invoiceId));
    const saetze = totals.get(invoice.id)!.taxes.map((t) => t.rate);
    const neu = eigene.some((z) => gegen.get(z.counterInvoiceId)?.taxes.some((t) => !saetze.includes(t.rate)));
    /** Stände des Mix nach den ersten `anzahl` Verrechnungszeilen, vorn der letzte */
    const mixe = (anzahl: number) => mixeNachVerrechnungen(totals.get(invoice.id)!, eigene.slice(0, anzahl), gegen);
    return neu ? [{ invoice, gruppe, storno, totals: totals.get(invoice.id)!, mixe }] : [];
  });
}

/** Ob der Mix beim Buchen einen Satz hatte, den die Rechnung nicht hat und der im gespeicherten Anteil fehlt */
const ohneNeuenSatz = (a: Ausgleich, totals: InvoiceTotals, damals: InvoiceTotals) =>
  a.anteile !== null &&
  damals.taxes.some((t) => !totals.taxes.some((eigener) => eigener.rate === t.rate) && !a.anteile!.some((gebucht) => gebucht.rate === t.rate));

const negiert = (anteile: readonly TaxShare[]): TaxShare[] => anteile.map((s) => ({ rate: s.rate, base: -s.base, tax: -s.tax }));

interface Geprueft {
  ausgleich: Ausgleich;
  gebucht: TaxShare[];
  /** Was zu viel (positiv) oder zu wenig gebucht ist, als Zeilen je Satz */
  fehler: TaxShare[];
}

/** Je Ausgleich sein Fehler: der eigene, wenn der neue Satz fehlt, abzüglich dessen, was er von den Buchungen davor aufnimmt */
function fehlerJe(alle: readonly Ausgleich[], totals: InvoiceTotals, mixe: (anzahl: number) => InvoiceTotals[], ist: boolean): Geprueft[] {
  const bisher: Geprueft[] = [];
  for (const ausgleich of alle) {
    const damals = mixe(ausgleich.verrechnungenDavor);
    const rest = damals[0]!;
    const erledigt = bisher.reduce((summe, b) => summe + b.ausgleich.betrag, 0);
    const gebucht = ausgleich.anteile ?? recordedTaxShares(totals, ausgleich.betrag, null, damals);
    // Wie beim Buchen (rechnungAusbuchen): Nur bei Ist gleicht die Ausbuchung des ganzen Rests auch Zahlungen davor aus
    const nurEigenerAnteil = !ausgleich.zahlung && !(ist && ausgleich.betrag === rest.gross - erledigt) && damals.some((mix) => andererMix(totals, mix));
    const fehler = () => {
      const original = bisher.find((b) => b.ausgleich.id === ausgleich.hebtAuf);
      if (original) return negiert(original.fehler);
      const aufgenommen = negiert(bisher.filter((b) => !nurEigenerAnteil || !b.ausgleich.zahlung).flatMap((b) => b.fehler));
      if (!ohneNeuenSatz(ausgleich, totals, rest)) return aufgenommen;
      const erfasst = bisher.map((b) => ({ zahlung: b.ausgleich.zahlung, amount: b.ausgleich.betrag, shares: b.gebucht }));
      const davor = nurEigenerAnteil ? erfasstVorAusbuchung(rest, erfasst) : erfasst.flatMap((e) => e.shares);
      return [...gebucht, ...negiert(settlementTaxShares(rest, erledigt, davor, ausgleich.betrag)), ...aufgenommen];
    };
    bisher.push({ ausgleich, gebucht, fehler: fehler() });
  }
  return bisher;
}

const netto = (anteile: readonly TaxShare[], satz: BasisPoints) => anteile.filter((s) => s.rate === satz).reduce((summe, s) => summe + s.base, 0);

/** Was von den geprüften Buchungen bis zum Ende von `jahr` übrig ist, ohne die bis dahin aufgehobenen */
function standAm(geprueft: readonly Geprueft[], jahr: number) {
  const bisher = geprueft.filter((g) => kalenderjahr(g.ausgleich.datum) <= jahr);
  const aufgehoben = new Set(bisher.flatMap(({ ausgleich: a }) => (a.hebtAuf ? [a.id, a.hebtAuf] : [])));
  const gelten = bisher.filter((g) => !aufgehoben.has(g.ausgleich.id));
  const saetze = [...new Set(gelten.flatMap((g) => g.fehler.map((s) => s.rate)))].sort((a, b) => b - a);
  const summe = (satz: BasisPoints, von: "gebucht" | "fehler") => gelten.reduce((sum, g) => sum + netto(g[von], satz), 0);
  return {
    /** Tag der letzten Buchung, die abweicht */
    letzte: gelten
      .filter((g) => saetze.some((satz) => netto(g.fehler, satz) !== 0))
      .map((g) => g.ausgleich.datum)
      .sort()
      .at(-1),
    abweichend: saetze.map((satz) => ({ satz, gebucht: summe(satz, "gebucht"), fehler: summe(satz, "fehler") })).filter(({ fehler }) => fehler !== 0),
  };
}

/**
 * Je Rechnung und Satz das Entgelt, das ihre Zahlungen (bei Soll ihre Ausbuchungen) tragen, gegen das ohne den Fehler der
 * Buchungen, denen der neue Satz fehlt. Zählt im Jahr der letzten Buchung, die abweicht.
 */
export async function zahlungenOhneNeuenSatz(year: number, q: Db | Tx): Promise<VerrechnungsZeile[]> {
  const taxes = invoiceTaxReader(q);
  const result: VerrechnungsZeile[] = [];
  for (const { invoice, gruppe, storno, totals, mixe } of await mitNeuemSatz(q)) {
    const ist = await taxes.paymentsReportVat(invoice);
    const alle = await ausgleicheZu(gruppe, q);
    const erstattungen = storno ? await ausgleicheZu([storno], q) : [];
    const erstattetBis = (jahr: number) =>
      storno !== undefined && [...alle, ...erstattungen].filter((a) => kalenderjahr(a.datum) <= jahr).reduce((summe, a) => summe + a.betrag, 0) === 0;
    if (erstattetBis(year)) continue;
    const geprueft = fehlerJe(alle, totals, mixe, ist).filter((g) => g.ausgleich.zahlung === ist);
    const { letzte, abweichend } = standAm(geprueft, year);
    if (!letzte || kalenderjahr(letzte) !== year) continue;
    const ausgeglichen = erstattetBis(Number.POSITIVE_INFINITY) || standAm(geprueft, Number.POSITIVE_INFINITY).abweichend.length === 0;
    for (const { satz, gebucht, fehler } of abweichend)
      result.push({
        zeitraum: letzte.slice(0, 7),
        posten: `Rechnung ${invoice.number ?? "ohne Nummer"} (${ist ? "Zahlung" : "Ausbuchung"} nach der Verrechnung): Entgelt zu ${satz / 100} %`,
        schluessel: `rechnung:${invoice.id}:neuer-satz:${satz}`,
        journal: gebucht,
        vorgang: gebucht - fehler,
        ...(ausgeglichen ? { hinweis: nachgebuchtHinweis(invoice.number, year) } : {}),
      });
  }
  return result;
}
