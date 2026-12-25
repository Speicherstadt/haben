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
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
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
 * gebucht stimmt es. Ohne neuen Satz prüft sie abgleich-ausbuchung-korrektur.ts.
 */

export interface Ausgleich {
  zahlung: boolean;
  kursdifferenz: boolean;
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
export async function ausgleicheZu(gruppe: string[], q: Db | Tx): Promise<Ausgleich[]> {
  const rows = await q.execute<{
    zahlung: boolean;
    kursdifferenz: boolean;
    id: string;
    datum: string;
    amount: string;
    reverses_id: string | null;
    anteile: TaxShare[] | null;
    davor: number;
  }>(sql`
    select x.zahlung, x.kursdifferenz, x.id, x.datum::text, x.amount, x.reverses_id,
      case when x.tax_shares_invoice_id = x.invoice_id then x.tax_shares end as anteile,
      (select count(*)::int from invoice_settlements s where s.invoice_id in ${gruppe} and s.created_at < x.created_at) as davor
    from (
      select a.invoice_id, true as zahlung, false as kursdifferenz, case when a.split_id is null then 0 else 2 end as folge, a.id, coalesce(a.date, b.booking_date) as datum, a.amount, a.reverses_id, a.tax_shares, a.tax_shares_invoice_id, a.created_at
        from allocations a join bank_transactions b on b.id = a.transaction_id where a.invoice_id in ${gruppe}
      union all select invoice_id, true, false, 0, id, date, amount, reverses_id, tax_shares, tax_shares_invoice_id, created_at from cash_entries where invoice_id in ${gruppe}
      union all select invoice_id, false, kind = 'kursdifferenz', 1, id, date, amount, reverses_id, tax_shares, tax_shares_invoice_id, created_at from write_offs where invoice_id in ${gruppe}
    ) x
    -- In einem Schritt gebucht haben sie dasselbe created_at: erst Zahlung, dann Skonto (allocateWithRest); zieht der Kunde
    -- Korrekturen und Skonto ab, erst das Skonto, dann die Aufteilung (allocateWithCorrectionsAndSkonto)
    order by x.created_at, x.folge, x.id`);
  return [...rows].map((r) => ({
    zahlung: r.zahlung,
    kursdifferenz: r.kursdifferenz,
    id: r.id,
    datum: r.datum,
    betrag: Number(r.amount),
    hebtAuf: r.reverses_id,
    anteile: r.anteile,
    verrechnungenDavor: r.davor,
  }));
}

/** Festgeschriebene Rechnungen mit dem, was die Prüfungen hier und in abgleich-ausbuchung-korrektur.ts brauchen */
export async function rechnungenMitStaenden(auswahl: SQL, q: Db | Tx) {
  const i = schema.invoices;
  const rechnungen = await q
    .select()
    .from(i)
    .where(and(eq(i.status, "final"), auswahl));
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
  return rechnungen.map((invoice) => {
    const gruppe = gruppen.get(invoice.id)!;
    const storno = stornos.find((s) => s.rechnung === invoice.id)?.id;
    const eigene = zeilen.filter((z) => gruppe.includes(z.invoiceId));
    const saetze = totals.get(invoice.id)!.taxes.map((t) => t.rate);
    /** Ob eine Gegenrechnung einen Satz einführt, den die Rechnung nicht hat */
    const neuerSatz = eigene.some((z) => gegen.get(z.counterInvoiceId)?.taxes.some((t) => !saetze.includes(t.rate)));
    /** Stände des Mix nach den ersten `anzahl` Verrechnungszeilen, vorn der letzte; `von` statt der Rechnung ihr Rest nach offenen Korrekturen */
    const mixe = (anzahl: number, von = totals.get(invoice.id)!) => mixeNachVerrechnungen(von, eigene.slice(0, anzahl), gegen);
    return { invoice, gruppe, storno, neuerSatz, totals: totals.get(invoice.id)!, mixe };
  });
}

/** Ob der Mix beim Buchen einen Satz hatte, den die Rechnung nicht hat und der im gespeicherten Anteil fehlt */
export const ohneNeuenSatz = (a: Ausgleich, totals: InvoiceTotals, damals: InvoiceTotals) =>
  a.anteile !== null &&
  damals.taxes.some((t) => !totals.taxes.some((eigener) => eigener.rate === t.rate) && !a.anteile!.some((gebucht) => gebucht.rate === t.rate));

const negiert = (anteile: readonly TaxShare[]): TaxShare[] => anteile.map((s) => ({ rate: s.rate, base: -s.base, tax: -s.tax }));
const netto = (anteile: readonly TaxShare[], satz: BasisPoints) => anteile.filter((s) => s.rate === satz).reduce((summe, s) => summe + s.base, 0);

export interface Geprueft {
  ausgleich: Ausgleich;
  gebucht: TaxShare[];
  /** Was zu viel (positiv) oder zu wenig gebucht ist, als Zeilen je Satz */
  fehler: TaxShare[];
  /** Ob er selbst falsch gebucht ist; sonst ist der Fehler nur von einer anderen Buchung aufgenommen */
  falsch: boolean;
}

/** Was beim Buchen eines Ausgleichs galt */
export interface Damals {
  /** Entgelte je Satz, über die er sich verteilt */
  rest: InvoiceTotals;
  /** Ob eine Korrektur den Mix geändert hat (andererMix) */
  geaendert: boolean;
  /** Ob er nachzurechnen ist; sonst gilt er als richtig gebucht */
  nachrechnen: boolean;
  gebucht: TaxShare[];
}

/** Je Ausgleich sein Fehler: der eigene, wenn er nachzurechnen ist, abzüglich dessen, was er von den Buchungen davor aufnimmt */
export function fehlerJe(alle: readonly Ausgleich[], damals: (ausgleich: Ausgleich) => Damals, ist: boolean): Geprueft[] {
  const bisher: Geprueft[] = [];
  for (const ausgleich of alle) {
    const { rest, geaendert, nachrechnen, gebucht } = damals(ausgleich);
    const erledigt = bisher.reduce((summe, b) => summe + b.ausgleich.betrag, 0);
    // Wie beim Buchen (rechnungAusbuchen): Nur bei Ist gleicht die Ausbuchung des ganzen Rests auch Zahlungen davor aus, und
    // nur, wenn sie damit aufgeht, die Zahlungen also ihren ganzen Betrag erfasst haben
    const erfasstGanz = bisher.flatMap((b) => b.gebucht).reduce((summe, s) => summe + s.base + s.tax, 0) === erledigt;
    const raeumtRest = ist && erfasstGanz && ausgleich.betrag === rest.gross - erledigt;
    const nurEigenerAnteil = !ausgleich.zahlung && !raeumtRest && geaendert;
    const original = bisher.find((b) => b.ausgleich.id === ausgleich.hebtAuf);
    const eigener = () => {
      if (original || !nachrechnen) return [];
      const erfasst = bisher.map((b) => ({ zahlung: b.ausgleich.zahlung, amount: b.ausgleich.betrag, shares: b.gebucht }));
      const davor = nurEigenerAnteil ? erfasstVorAusbuchung(rest, erfasst) : erfasst.flatMap((e) => e.shares);
      return [...gebucht, ...negiert(settlementTaxShares(rest, erledigt, davor, ausgleich.betrag))];
    };
    const aufgenommen = () => bisher.filter((b) => !nurEigenerAnteil || !b.ausgleich.zahlung).flatMap((b) => b.fehler);
    const selbst = eigener();
    bisher.push({
      ausgleich,
      gebucht,
      fehler: original ? negiert(original.fehler) : [...selbst, ...negiert(aufgenommen())],
      falsch: selbst.some((s) => netto(selbst, s.rate) !== 0),
    });
  }
  return bisher;
}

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
 * Was die `gewaehlten` Buchungen (ein Jahr) je Satz tragen und wie weit sie abweichen, ohne unter ihnen Aufgehobenes. Falsch
 * sind sie nur, wenn sie in dieselbe Richtung abweichen wie ihre falschen, ohne eigene wie alle zusammen; sonst gleichen sie
 * andere aus, dann null. Das Vorzeichen allein genügt nicht, eine zweite Korrektur kann es drehen.
 *
 * `gegenlaeufig`: Die gewählten Zahlungen tragen den Fehler falscher Ausbuchungen, also in die andere Richtung.
 */
export function standDer(
  gewaehlt: readonly Geprueft[],
  geprueft: readonly Geprueft[],
  { zaehlt = () => true, gegenlaeufig = false }: { zaehlt?: (satz: BasisPoints) => boolean; gegenlaeufig?: boolean } = {},
) {
  const ids = new Set(gewaehlt.map((g) => g.ausgleich.id));
  const aufgehoben = new Set(gewaehlt.flatMap(({ ausgleich: a }) => (a.hebtAuf && ids.has(a.hebtAuf) ? [a.id, a.hebtAuf] : [])));
  const gelten = gewaehlt.filter((g) => !aufgehoben.has(g.ausgleich.id));
  const falsche = gelten.some((g) => g.falsch) ? gelten : geprueft;
  const falscheFehler = falsche.filter((g) => g.falsch).flatMap((g) => g.fehler);
  const richtung = gegenlaeufig ? negiert(falscheFehler) : falscheFehler;
  const saetzeDer = (anteile: readonly TaxShare[]) => [...new Set(anteile.map((s) => s.rate))];
  const gleicheRichtung = (fehler: readonly TaxShare[]) => saetzeDer(richtung).some((satz) => zaehlt(satz) && netto(fehler, satz) * netto(richtung, satz) > 0);
  const gebucht = gelten.flatMap((g) => g.gebucht);
  const fehler = gelten.flatMap((g) => g.fehler);
  if (!gleicheRichtung(fehler)) return null;
  return {
    /** Tag der letzten Buchung, die so abweicht; eine gibt es, sonst wiche die Summe nicht ab */
    letzte: gelten
      .filter((g) => gleicheRichtung(g.fehler))
      .map((g) => g.ausgleich.datum)
      .sort()
      .at(-1)!,
    abweichend: saetzeDer(fehler)
      .sort((a, b) => b - a)
      .map((satz) => ({ satz, gebucht: netto(gebucht, satz), fehler: netto(fehler, satz) }))
      .filter((zeile) => zeile.fehler !== 0),
  };
}

export const imJahr = (geprueft: readonly Geprueft[], year: number) => geprueft.filter((g) => kalenderjahr(g.ausgleich.datum) === year);

/** Ob spätere Jahre ausgleichen, was in `year` falsch gebucht ist, und am Ende nichts übrig bleibt */
export function spaeterAusgeglichen(geprueft: readonly Geprueft[], year: number, abweichend: readonly { satz: BasisPoints; fehler: number }[]): boolean {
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
  const verrechnet = inArray(schema.invoices.id, q.select({ id: schema.invoiceSettlements.invoiceId }).from(schema.invoiceSettlements));
  for (const { invoice, gruppe, storno, neuerSatz, totals, mixe } of await rechnungenMitStaenden(verrechnet, q)) {
    if (!neuerSatz) continue;
    const ist = await taxes.paymentsReportVat(invoice);
    const meldet = (a: Ausgleich) => a.zahlung === ist;
    const damals = (a: Ausgleich): Damals => {
      const staende = mixe(a.verrechnungenDavor);
      return {
        rest: staende[0]!,
        geaendert: staende.some((mix) => andererMix(totals, mix)),
        nachrechnen: ohneNeuenSatz(a, totals, staende[0]!),
        gebucht: a.anteile ?? recordedTaxShares(totals, a.betrag, null, staende),
      };
    };
    const gebucht = fehlerJe(await ausgleicheZu(gruppe, q), damals, ist).filter((g) => meldet(g.ausgleich));
    const erstattungen = storno ? (await ausgleicheZu([storno], q)).filter(meldet) : [];
    const geprueft = [...gebucht, ...erstattungsfehler(gebucht, erstattungen, totals)];
    const stand = standDer(imJahr(geprueft, year), geprueft, { zaehlt: (satz) => !totals.taxes.some((t) => t.rate === satz) });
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
