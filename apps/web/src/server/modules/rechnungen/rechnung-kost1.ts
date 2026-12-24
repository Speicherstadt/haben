// KOST1 der Folgebuchungen auf eine Rechnung (#484): Gewichte aus den Erlöszeilen ihrer eigenen Buchung im Journal

import {
  folgeKost1,
  invoiceRevenueShares,
  type Erloeswaehrung,
  type InvoiceRevenuePosition,
  type InvoiceTotals,
  istAnlagenabgangKonto,
  istRechnungsErloesKonto,
  type BasisPoints,
  type Kontenrahmen,
  type Kost1Betrag,
  type Kost1JeSatz,
  kost1Summe,
  nachKost1,
  paidTaxShares,
  type TaxShare,
} from "@haben/core";
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/index.ts";
import { invoicePaymentGroup } from "./advance-payment-group.ts";
import { family } from "./advance-vat-kette.ts";
import { invoiceTotalsById } from "./invoice-taxes.ts";
import { gebuchteAusbuchungen, gebuchteZahlungen, nichtFaelligJeKost1, satzZumErloesSchluessel } from "./kost1-gebucht.ts";
import { hatKorrektur, offeneKorrekturen } from "./offene-korrekturen.ts";
import { verrechnetJeGegenrechnung, verrechnungsZeilen } from "./verrechnung-steuermix.ts";

type Gewichte = Map<BasisPoints, Kost1Betrag[]>;

/** Erlöse und Umsatzsteuer eines Belegs je Satz und KOST1 */
export interface Kost1Gewichte {
  entgelt: Gewichte;
  steuer: Gewichte;
}

/**
 * Die Erlöse der Rechnung je Satz und KOST1, wie ihre eigene Buchung sie trägt: Zeilen auf Erlös- und Anlagenabgangskonten
 * mit Steuerschlüssel, mit dem Vorzeichen von Haben minus Soll. Eine Ersatzrechnung bucht nur die Gegenbuchung des
 * Papierstornos (restorePaperCancellation); deren Zeilen sind ihre Erlöse und zählen mit. Die Abgrenzung bei Bilanz und die
 * Zeilen der Anzahlung fallen weg: Sie tragen keinen Steuerschlüssel an den Erlösen.
 */
async function buchungsErloese(q: Db | Tx, invoiceId: string): Promise<Map<BasisPoints, Kost1Betrag[]>> {
  const rows = await q.execute<{ kontenrahmen: string; account: string; tax_code: string; kost1: string | null; betrag: number }>(sql`
    select e.kontenrahmen, l.account, l.tax_code, l.kost1, sum(l.credit - l.debit)::bigint as betrag
      from journal_lines l
      join journal_entries e on e.id = l.entry_id
     where e.source_type = 'invoice' and e.source_id = ${invoiceId} and l.tax_code is not null
     group by e.kontenrahmen, l.account, l.tax_code, l.kost1`);
  const gewichte = new Map<BasisPoints, Kost1Betrag[]>();
  for (const r of rows) {
    const kr = r.kontenrahmen as Kontenrahmen;
    const betrag = Number(r.betrag);
    if (betrag === 0 || !(istRechnungsErloesKonto(kr, r.account) || istAnlagenabgangKonto(kr, r.account))) continue;
    const rate = satzZumErloesSchluessel(r.tax_code);
    gewichte.set(rate, [...(gewichte.get(rate) ?? []), { kost1: r.kost1, betrag }]);
  }
  return gewichte;
}

/** Die Umsatzsteuer je Satz nach den Erlösen geteilt, wie die Buchung des Belegs sie trägt (invoicePosting) */
export const steuerNachErloesen = (taxes: readonly TaxShare[], erloese: ReadonlyMap<BasisPoints, readonly Kost1Betrag[]>): Gewichte =>
  new Map(taxes.map(({ rate, tax }) => [rate, nachKost1(tax, erloese.get(rate) ?? [])]));

/**
 * Erlöse und Umsatzsteuer der Rechnung je Satz und KOST1 nach ihren Verrechnungen, wie der Steuermix (mixeNachVerrechnungen,
 * #877): Eine Verrechnung nimmt den Anteil der Gegenrechnung weg, geteilt nach deren Erlösen, eine Aufhebung gibt ihn zurück.
 * Ohne diesen Schritt teilte die Zahlung den Rest einer Rechnung nach Erlösen, die die Korrektur schon zurückgenommen hat.
 * Mit `samtOffenen` gelten auch die offenen Korrekturen als verrechnet, für eine Ausbuchung: Sie bucht nur aus, was danach
 * bleibt (ausbuchbarerRest).
 */
export async function gewichteNachVerrechnungen(q: Db | Tx, invoiceId: string, samtOffenen = false): Promise<Kost1Gewichte> {
  const weg = verrechnetJeGegenrechnung(await verrechnungsZeilen(await invoicePaymentGroup(invoiceId, q), q));
  if (samtOffenen) for (const { id, open } of await offeneKorrekturen(invoiceId, q)) weg.set(id, (weg.get(id) ?? 0) - open);
  const totals = await invoiceTotalsById([invoiceId, ...weg.keys()], q);
  const entgelt = await buchungsErloese(q, invoiceId);
  const steuer = steuerNachErloesen(totals.get(invoiceId)!.taxes, entgelt);
  const minus = (gewichte: Gewichte, rate: BasisPoints, betrag: number, erloese: Kost1Betrag[]) =>
    gewichte.set(rate, [...(gewichte.get(rate) ?? []), ...nachKost1(-betrag, erloese)]);
  for (const [id, betrag] of weg) {
    const gegen = totals.get(id);
    if (!gegen?.gross) continue;
    const erloese = await buchungsErloese(q, id);
    // Auch ein Satz, den erst die Korrektur einführt (#3862): Seine Erlöse stehen nur in ihrer Buchung
    for (const { rate, base, tax } of paidTaxShares(gegen, betrag)) {
      const eigene = erloese.get(rate);
      if (!eigene) continue;
      minus(entgelt, rate, base, eigene);
      minus(steuer, rate, tax, eigene);
    }
  }
  return { entgelt, steuer };
}

const traegtKost1 = (gewichte: Gewichte) => [...gewichte.values()].some((g) => g.some(({ kost1 }) => kost1));

/**
 * Die Gewichte der Folgebuchungen auf die Rechnung: ihre Erlöse je Satz und KOST1 nach ihren Verrechnungen (gewichteNachVerrechnungen).
 * Trägt keine Zeile eine KOST1, ist das Ergebnis leer, und alle Folgebuchungen buchen wie bisher (D8).
 * Mit `ohneVerrechnung` sind es die Erlöse der Rechnung selbst: für ihren Umsatz im Monat der Leistung, den eine spätere
 * Verrechnung nicht ändert. Mit `auchOhneKost1` bleiben auch Erlöse ganz ohne KOST1 als Gewicht bei `null`, statt eine leere Map
 * zu ergeben: für Belege, die neben anderen mit KOST1 gewogen werden.
 */
export async function rechnungKost1Gewichte(
  q: Db | Tx,
  invoiceId: string,
  { ohneVerrechnung = false, auchOhneKost1 = false }: { ohneVerrechnung?: boolean; auchOhneKost1?: boolean } = {},
): Promise<Gewichte> {
  const gewichte = ohneVerrechnung ? await buchungsErloese(q, invoiceId) : (await gewichteNachVerrechnungen(q, invoiceId)).entgelt;
  return auchOhneKost1 || traegtKost1(gewichte) ? gewichte : new Map();
}

/** Der gebuchte Stand als Gewicht, etwa für die Erstattung nach einem Storno */
export function alsGewichte(stand: Kost1JeSatz): Kost1Gewichte {
  const feld = (name: "base" | "tax"): Gewichte => new Map([...stand].map(([rate, teile]) => [rate, teile.map((t) => ({ kost1: t.kost1, betrag: t[name] }))]));
  return { entgelt: feld("base"), steuer: feld("tax") };
}

/**
 * Die KOST1-Teile einer Zahlung auf die Rechnung: `anteile` sind ihre Anteile je Satz, `vorher` die bis dahin erfassten
 * (invoiceTaxSharesWithRecorded). Ohne KOST1 an den Erlösen `undefined`, die Buchung bleibt dann wie bisher.
 * Nach einer Korrektur rechnet die Zahlung gegen das, was frühere Zahlungen und Ausbuchungen je KOST1 gebucht haben (#3909): Mit
 * ihr steht bei jeder Kostenstelle die Steuer auf das Entgelt, das ihr nach der Verrechnung bleibt.
 * `stornierte`: Die Erstattung auf ein Storno nimmt zurück, was die Zahlungen auf diese Rechnung gebucht haben (zuErstatten).
 */
export async function rechnungKost1(
  q: Db | Tx,
  invoiceId: string,
  vorher: readonly TaxShare[],
  anteile: readonly TaxShare[],
  stornierte?: string,
): Promise<Kost1JeSatz | undefined> {
  if (stornierte) {
    const { entgelt, steuer } = alsGewichte(await gebuchteZahlungen(q, await invoicePaymentGroup(stornierte, q)));
    return entgelt.size === 0 ? undefined : folgeKost1(entgelt, vorher, anteile, { steuerGewichte: steuer });
  }
  const { entgelt, steuer } = await gewichteNachVerrechnungen(q, invoiceId);
  if (!traegtKost1(entgelt)) return undefined;
  const gruppe = await invoicePaymentGroup(invoiceId, q);
  if (!(await hatKorrektur(gruppe, q))) return folgeKost1(entgelt, vorher, anteile);
  const gebucht = kost1Summe(await gebuchteZahlungen(q, gruppe), await gebuchteAusbuchungen(q, sql`invoice_id in ${gruppe}`));
  return folgeKost1(entgelt, vorher, anteile, { steuerGewichte: steuer, gebucht });
}

/**
 * Die KOST1-Teile eines Skontos oder Forderungsausfalls, sonst wie rechnungKost1. Nach einer Korrektur, verrechnet oder offen,
 * trägt eine Ausbuchung nur ihren Anteil an dem, was danach bleibt; Zahlungen gleicht sie nicht aus, frühere Ausbuchungen
 * schon, wie bei den Sätzen (erfasstVorAusbuchung). `ganzerRest`: Bei Ist räumt sie „Umsatzsteuer nicht fällig“ je KOST1 ganz.
 * Steht dort nicht genau ihre Steuer (die Schlussrechnung hat sie schon fällig gemacht), bleibt es bei ihrem Anteil.
 */
export async function ausbuchungKost1(
  q: Db | Tx,
  invoiceId: string,
  vorher: readonly TaxShare[],
  anteile: readonly TaxShare[],
  ganzerRest: boolean,
): Promise<Kost1JeSatz | undefined> {
  const gruppe = await invoicePaymentGroup(invoiceId, q);
  if (!(await hatKorrektur(gruppe, q))) return rechnungKost1(q, invoiceId, vorher, anteile);
  const { entgelt, steuer } = await gewichteNachVerrechnungen(q, invoiceId, true);
  if (!traegtKost1(entgelt)) return undefined;
  const gebucht = await gebuchteAusbuchungen(q, sql`invoice_id in ${gruppe}`);
  const eigene = folgeKost1(entgelt, anteileAus(gebucht), anteile, { steuerGewichte: steuer, gebucht });
  return ganzerRest ? new Map([...eigene, ...(await restNichtFaellig(q, gruppe, anteile))]) : eigene;
}

/** Die Anteile geteilt wie „Umsatzsteuer nicht fällig“ der Rechnungen samt Korrekturen, je Satz nur, wenn dort genau ihre Steuer steht */
async function restNichtFaellig(q: Db | Tx, gruppe: readonly string[], anteile: readonly TaxShare[]): Promise<Kost1JeSatz> {
  const belege = (await Promise.all(gruppe.map((id) => family(id, q)))).flat();
  const offen = await nichtFaelligJeKost1(
    q,
    belege.map((beleg) => beleg.id),
  );
  const summen = new Map(anteileAus(offen).map(({ rate, tax }) => [rate, tax]));
  const { steuer } = alsGewichte(offen);
  return geteilt(
    anteile.filter(({ rate, tax }) => tax !== 0 && summen.get(rate) === tax),
    { entgelt: steuer, steuer },
  );
}

/** Anteile je Satz nach Entgelt und Steuer je KOST1 geteilt */
export const geteilt = (anteile: readonly TaxShare[], { entgelt, steuer }: Kost1Gewichte): Kost1JeSatz =>
  kost1Summe(
    ...anteile.map(
      ({ rate, base, tax }) =>
        new Map([
          [
            rate,
            [
              ...nachKost1(base, entgelt.get(rate) ?? []).map((t) => ({ kost1: t.kost1, base: t.betrag, tax: 0 })),
              ...nachKost1(tax, steuer.get(rate) ?? []).map((t) => ({ kost1: t.kost1, base: 0, tax: t.betrag })),
            ],
          ],
        ]),
    ),
  );

/** Anteile je Satz ohne ihre Teilung nach KOST1 */
export const anteileAus = (stand: Kost1JeSatz): TaxShare[] =>
  [...stand].map(([rate, teile]) => ({ rate, base: teile.reduce((s, t) => s + t.base, 0), tax: teile.reduce((s, t) => s + t.tax, 0) }));

/**
 * Die Erlöse je Satz und KOST1 aus den Positionen, wie die Buchung der Rechnung sie trägt: für die Zeit, bevor sie im
 * Journal steht (beim Festschreiben bucht die Anzahlungs-Umbuchung vor der Rechnung). Ohne KOST1 an den Positionen undefined.
 */
export function erloeseJeKost1(
  positionen: readonly InvoiceRevenuePosition[] | undefined,
  taxes: InvoiceTotals["taxes"],
  waehrung?: Erloeswaehrung,
): Map<BasisPoints, Kost1Betrag[]> | undefined {
  if (!positionen?.some(({ kost1 }) => kost1)) return undefined;
  return new Map(
    [...invoiceRevenueShares(positionen, taxes, waehrung)].map(([rate, teile]) => [rate, teile.map((t) => ({ kost1: t.kost1 ?? null, betrag: t.betrag }))]),
  );
}
