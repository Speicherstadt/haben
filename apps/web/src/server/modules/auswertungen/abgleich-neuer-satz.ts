import {
  andererMix,
  erfasstVorAusbuchung,
  kalenderjahr,
  recordedTaxShares,
  roundHalfAwayFromZero,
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
 * Nach einem Storno nimmt die Erstattung zurück, was die Zahlungen erfasst haben, anteilig auch ihren Fehler (erstattungsfehler).
 *
 * Jedes Jahr zählt für sich, die Steuer gehört ins Jahr der Zahlung (§ 16 Abs. 1 UStG): Gleicht erst ein anderes Jahr aus
 * (Zahlung, Erstattung, Aufhebung), bleibt das falsche genannt, die Nachbuchung nicht, wie in abgleich-steuerumbuchung.ts.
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
  /** Ob der neue Satz hier selbst fehlt; sonst ist der Fehler nur von einer anderen Buchung aufgenommen */
  falsch: boolean;
}

/** Je Ausgleich sein Fehler: der eigene, wenn der neue Satz fehlt, abzüglich dessen, was er von den Buchungen davor aufnimmt */
function fehlerJe(alle: readonly Ausgleich[], totals: InvoiceTotals, mixe: (anzahl: number) => InvoiceTotals[], ist: boolean): Geprueft[] {
  const bisher: Geprueft[] = [];
  for (const ausgleich of alle) {
    const damals = mixe(ausgleich.verrechnungenDavor);
    const rest = damals[0]!;
    const erledigt = bisher.reduce((summe, b) => summe + b.ausgleich.betrag, 0);
    const gebucht = ausgleich.anteile ?? recordedTaxShares(totals, ausgleich.betrag, null, damals);
    // Wie beim Buchen (rechnungAusbuchen): Nur bei Ist gleicht die Ausbuchung des ganzen Rests auch Zahlungen davor aus, und
    // nur, wenn sie damit aufgeht, die Zahlungen also ihren ganzen Betrag erfasst haben
    const erfasstGanz = bisher.flatMap((b) => b.gebucht).reduce((summe, s) => summe + s.base + s.tax, 0) === erledigt;
    const raeumtRest = ist && erfasstGanz && ausgleich.betrag === rest.gross - erledigt;
    const nurEigenerAnteil = !ausgleich.zahlung && !raeumtRest && damals.some((mix) => andererMix(totals, mix));
    const original = bisher.find((b) => b.ausgleich.id === ausgleich.hebtAuf);
    const falsch = !original && ohneNeuenSatz(ausgleich, totals, rest);
    const fehler = () => {
      if (original) return negiert(original.fehler);
      const aufgenommen = negiert(bisher.filter((b) => !nurEigenerAnteil || !b.ausgleich.zahlung).flatMap((b) => b.fehler));
      if (!falsch) return aufgenommen;
      const erfasst = bisher.map((b) => ({ zahlung: b.ausgleich.zahlung, amount: b.ausgleich.betrag, shares: b.gebucht }));
      const davor = nurEigenerAnteil ? erfasstVorAusbuchung(rest, erfasst) : erfasst.flatMap((e) => e.shares);
      return [...gebucht, ...negiert(settlementTaxShares(rest, erledigt, davor, ausgleich.betrag)), ...aufgenommen];
    };
    bisher.push({ ausgleich, gebucht, fehler: fehler(), falsch });
  }
  return bisher;
}

const netto = (anteile: readonly TaxShare[], satz: BasisPoints) => anteile.filter((s) => s.rate === satz).reduce((summe, s) => summe + s.base, 0);

/** Die Erstattungen nach einem Storno: Sie teilen sich auf wie die Zahlungen (zuErstatten), jede trägt ihren Teil des Fehlers zurück */
function erstattungsfehler(zahlungen: readonly Geprueft[], erstattungen: readonly Ausgleich[], totals: InvoiceTotals): Geprueft[] {
  const bezahlt = zahlungen.reduce((summe, z) => summe + z.ausgleich.betrag, 0);
  if (bezahlt === 0) return [];
  const fehler = zahlungen.flatMap((z) => z.fehler);
  /** Fehler zu einem Teil des Bezahlten; über alle Erstattungen aufsummiert gerundet, damit am Ende genau null bleibt */
  const anteil = (betrag: number) =>
    fehler.map((s) => ({ rate: s.rate, base: roundHalfAwayFromZero((s.base * betrag) / bezahlt), tax: roundHalfAwayFromZero((s.tax * betrag) / bezahlt) }));
  return erstattungen.map((ausgleich, i) => {
    const davor = erstattungen.slice(0, i).reduce((summe, e) => summe + e.betrag, 0);
    const gebucht = ausgleich.anteile ?? recordedTaxShares(totals, ausgleich.betrag, null);
    return { ausgleich, gebucht, fehler: [...anteil(davor + ausgleich.betrag), ...negiert(anteil(davor))], falsch: false };
  });
}

/**
 * Was in einem Jahr gebucht ist und je Satz davon abweicht, ohne im selben Jahr Aufgehobenes. Falsch ist nur ein Jahr, das in
 * dieselbe Richtung abweicht wie seine falschen Buchungen, ohne eigene wie alle zusammen; sonst gleicht es ein anderes Jahr
 * aus, dann null. Das Vorzeichen des neuen Satzes genügt nicht, eine zweite Korrektur kann es drehen.
 */
function jahresstand(geprueft: readonly Geprueft[], year: number, totals: InvoiceTotals) {
  const imJahr = geprueft.filter((g) => kalenderjahr(g.ausgleich.datum) === year);
  const ids = new Set(imJahr.map((g) => g.ausgleich.id));
  const aufgehoben = new Set(imJahr.flatMap(({ ausgleich: a }) => (a.hebtAuf && ids.has(a.hebtAuf) ? [a.id, a.hebtAuf] : [])));
  const gelten = imJahr.filter((g) => !aufgehoben.has(g.ausgleich.id));
  const falsche = gelten.some((g) => g.falsch) ? gelten : geprueft;
  const richtung = falsche.filter((g) => g.falsch).flatMap((g) => g.fehler);
  const neueSaetze = [...new Set(richtung.map((s) => s.rate))].filter((satz) => !totals.taxes.some((t) => t.rate === satz));
  const fehlt = (fehler: readonly TaxShare[]) => neueSaetze.some((satz) => netto(fehler, satz) * netto(richtung, satz) > 0);
  const gebucht = gelten.flatMap((g) => g.gebucht);
  const fehler = gelten.flatMap((g) => g.fehler);
  if (!fehlt(fehler)) return null;
  const saetze = [...new Set(fehler.map((s) => s.rate))].sort((a, b) => b - a);
  return {
    /** Tag der letzten Buchung, der der neue Satz fehlt; eine gibt es, sonst fehlte er in der Summe nicht */
    letzte: gelten
      .filter((g) => fehlt(g.fehler))
      .map((g) => g.ausgleich.datum)
      .sort()
      .at(-1)!,
    abweichend: saetze.map((satz) => ({ satz, gebucht: netto(gebucht, satz), fehler: netto(fehler, satz) })).filter((zeile) => zeile.fehler !== 0),
  };
}

/** Ob spätere Jahre ausgleichen, was in `year` falsch gebucht ist, und am Ende nichts übrig bleibt */
function spaeterAusgeglichen(geprueft: readonly Geprueft[], year: number, abweichend: readonly { satz: BasisPoints; fehler: number }[]): boolean {
  const fehler = geprueft.flatMap((g) => g.fehler);
  const spaeter = geprueft.filter((g) => kalenderjahr(g.ausgleich.datum) > year).flatMap((g) => g.fehler);
  return fehler.every((s) => netto(fehler, s.rate) === 0) && abweichend.some((a) => netto(spaeter, a.satz) * a.fehler < 0);
}

/**
 * Je Rechnung und Satz das Entgelt, das ihre Zahlungen (bei Soll ihre Ausbuchungen) im Jahr tragen, gegen das ohne den Fehler
 * der Buchungen, denen der neue Satz fehlt. Steht im Monat der letzten falschen Buchung.
 */
export async function zahlungenOhneNeuenSatz(year: number, q: Db | Tx): Promise<VerrechnungsZeile[]> {
  const taxes = invoiceTaxReader(q);
  const result: VerrechnungsZeile[] = [];
  for (const { invoice, gruppe, storno, totals, mixe } of await mitNeuemSatz(q)) {
    const ist = await taxes.paymentsReportVat(invoice);
    const meldet = (a: Ausgleich) => a.zahlung === ist;
    const gebucht = fehlerJe(await ausgleicheZu(gruppe, q), totals, mixe, ist).filter((g) => meldet(g.ausgleich));
    const erstattungen = storno ? (await ausgleicheZu([storno], q)).filter(meldet) : [];
    const geprueft = [...gebucht, ...erstattungsfehler(gebucht, erstattungen, totals)];
    const stand = jahresstand(geprueft, year, totals);
    if (!stand) continue;
    const ausgeglichen = spaeterAusgeglichen(geprueft, year, stand.abweichend);
    for (const zeile of stand.abweichend)
      result.push({
        zeitraum: stand.letzte.slice(0, 7),
        posten: `Rechnung ${invoice.number ?? "ohne Nummer"} (${ist ? "Zahlung" : "Ausbuchung"} nach der Verrechnung): Entgelt zu ${zeile.satz / 100} %`,
        schluessel: `rechnung:${invoice.id}:neuer-satz:${zeile.satz}`,
        journal: zeile.gebucht,
        vorgang: zeile.gebucht - zeile.fehler,
        ...(ausgeglichen ? { hinweis: nachgebuchtHinweis(invoice.number, year) } : {}),
      });
  }
  return result;
}
