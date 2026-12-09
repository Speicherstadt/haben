import {
  ACCOUNTS,
  addDays,
  anteil13b,
  ausfuehrungstag13b,
  einmalplan13b,
  entstanden13b,
  monatsendeVon,
  teilleistungenJeMonat,
  teilleistungsplan13b,
  type Plan13b,
  type Steuer13b,
} from "@haben/core";
import { eq, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { fuehrtFreigabe, steuerlichAusgeglichen, ZWISCHENKONTEN } from "./vorsteuer-anteile.ts";

/*
 * Wie viel der geparkten Steuer nach § 13b eines Belegs gerade entsteht (#2181): Die EU-Leistung wird in einem Monat nach
 * dem Belegmonat ausgeführt; die Belegbuchung hat die Steuer auf SKR03 1725 / SKR04 3865 und die Vorsteuer daraus mit VSt13b
 * auf das Zwischenkonto gelegt. Eine Zahlung (Verrechnung, Kursdifferenz nach der Ausführung) vor der Ausführung bringt
 * ihren Anteil in ihren Monat (§ 13b Abs. 4 Satz 2 UStG), der Rest entsteht mit Ablauf des Monats der Leistung
 * (steuer13b-freigabe.ts). Mit Teilleistungen je Monat (#2182) entsteht er je Teilleistung zum Monatsende, nach einem Plan
 * (plan13b). Verglichen wird je Voranmeldungsmonat: Bis zum Ende des Monats einer Zahlung zählt, was gezahlt oder ausgeführt
 * ist, je nachdem, was mehr ist (entstanden13b); fortgeschrieben wie bei der Vorsteuer aus #693 (vorsteuer-anteile.ts):
 * Ziel kumuliert minus dem, was die Umbuchungen im Journal bis dahin schon gebracht haben.
 */

const UST_RC: readonly string[] = [ACCOUNTS.SKR03.ustRc, ACCOUNTS.SKR04.ustRc];
const VORSTEUER_RC: readonly string[] = [ACCOUNTS.SKR03.vorsteuerRc, ACCOUNTS.SKR04.vorsteuerRc];
const UST_PARK: readonly string[] = [ACCOUNTS.SKR03.ustRcNochNichtEntstanden, ACCOUNTS.SKR04.ustRcNochNichtEntstanden];

const NULL13B: Steuer13b = { base: 0, tax: 0, abziehbar: 0 };

export const ohne13b = (s: Steuer13b) => s.base === 0 && s.tax === 0 && s.abziehbar === 0;

export const minus13b = (a: Steuer13b, b: Steuer13b): Steuer13b => ({ base: a.base - b.base, tax: a.tax - b.tax, abziehbar: a.abziehbar - b.abziehbar });

/** Gleich in Bemessungsgrundlage, Steuer und abziehbarem Teil */
export const gleich13b = (a: Steuer13b, b: Steuer13b) => ohne13b(minus13b(a, b));

/** Beleg, wie Plan und Freigaben ihn brauchen */
export interface Beleg13b {
  id: string;
  documentDate: string | null;
  serviceFrom: string | null;
  serviceTo: string | null;
  invoiceNumber: string | null;
  supplierName: string | null;
  reverseCharge: string | null;
  teilleistungen13b: boolean;
  gross: number;
}

/**
 * Was die Belegbuchung geparkt hat: Steuer im Haben der geparkten Umsatzsteuer, abziehbar im Soll des Zwischenkontos mit
 * VSt13b. Die Bemessungsgrundlage ist das ganze Netto des Belegs (Kz 46 voll, auch der private Teil, #542); Privatanteil
 * und Teilabzug stecken schon im abziehbaren Teil der Buchung.
 */
export async function gesamt13b(tx: Tx, documentId: string): Promise<Steuer13b> {
  const [row] = await tx.execute<{ tax: number; abziehbar: number; base: number }>(sql`
    select coalesce(sum(l.credit - l.debit) filter (where l.account in (${UST_PARK[0]!}, ${UST_PARK[1]!})), 0)::bigint as tax,
           coalesce(sum(l.debit - l.credit) filter (where l.account in (${ZWISCHENKONTEN[0]!}, ${ZWISCHENKONTEN[1]!}) and l.tax_code = 'VSt13b'), 0)::bigint as abziehbar,
           (select coalesce(sum(net), 0) from document_amounts where document_id = ${documentId})::bigint as base
      from journal_lines l
      join journal_entries e on e.id = l.entry_id
     where e.source_type = 'document' and e.source_id = ${documentId} and e.reverses_id is null`);
  return row ? { base: Number(row.base), tax: Number(row.tax), abziehbar: Number(row.abziehbar) } : NULL13B;
}

/**
 * Was die Umbuchungen zu diesem Beleg schon in die Voranmeldung gebracht haben: Steuer und Bemessungsgrundlage an der
 * Umsatzsteuer § 13b, die Vorsteuer § 13b, mit Gegenbuchungen netto. Gelesen werden Zuordnungen, Verrechnungen,
 * Ausbuchungen und Freigaben des Belegs; mit `bis` nur die Umbuchungen bis zu diesem Tag (spätere Freigaben stehen schon
 * ab dem Buchen im Journal, datiert auf Tage, die noch kommen können; eine spätere Zahlung, die zuerst zugeordnet wurde,
 * gehört zu ihrem eigenen Monat).
 */
export async function bisher13b(tx: Tx, documentId: string, bis: string | null = null): Promise<Steuer13b> {
  const [row] = await tx.execute<{ tax: number; base: number; abziehbar: number }>(sql`
    select coalesce(sum(l.credit - l.debit) filter (where l.account in (${UST_RC[0]!}, ${UST_RC[1]!})), 0)::bigint as tax,
           coalesce(sum(coalesce(l.basis, 0)) filter (where l.account in (${UST_RC[0]!}, ${UST_RC[1]!})), 0)::bigint as base,
           coalesce(sum(l.debit - l.credit) filter (where l.account in (${VORSTEUER_RC[0]!}, ${VORSTEUER_RC[1]!})), 0)::bigint as abziehbar
      from journal_lines l
      join journal_entries e on e.id = l.entry_id
     where ((e.source_type = 'allocation' and e.source_id in (select id from allocations where document_id = ${documentId}))
         or (e.source_type = 'verrechnung' and e.source_id in (select id from document_settlements where document_id = ${documentId}))
         or (e.source_type = 'ausbuchung' and e.source_id in (select id from write_offs where document_id = ${documentId}))
         or (e.source_type = 'freigabe' and e.source_id = ${documentId}))
       and (${bis}::date is null or e.date <= ${bis}::date)`);
  return row ? { base: Number(row.base), tax: Number(row.tax), abziehbar: Number(row.abziehbar) } : NULL13B;
}

/**
 * Erledigter Betrag des Belegs, positiv: gezahlt, verrechnet, auch eine Kursdifferenz (siehe steuer13bAnteil); mit `bis`
 * nur, was bis zu diesem Tag wirkt. Eine spätere Zahlung ist für einen früheren Monat keine Vorauszahlung, auch wenn sie
 * zuerst zugeordnet wurde.
 */
export const erledigt13b = async (tx: Tx, documentId: string, bis: string | null = null) =>
  -(await steuerlichAusgeglichen(tx, documentId, null, bis === null ? null : addDays(bis, 1)));

/** Tag der Belegbuchung im Journal; vor ihm gibt keine Freigabe etwas frei */
async function belegbuchungstag(tx: Tx, documentId: string): Promise<string | null> {
  const [row] = await tx.execute<{ date: string }>(sql`
    select date::text as date from journal_entries
     where source_type = 'document' and source_id = ${documentId} and reverses_id is null
     order by created_at limit 1`);
  return row?.date ?? null;
}

/**
 * Plan, nach dem die geparkte Steuer ohne Zahlung entsteht: mit Teilleistungen je Monat (#2182) je Teilleistung zum
 * Monatsende, gleichmäßig je Satz verteilt, frühestens am Tag der Belegbuchung; sonst die ganze Steuer mit Ablauf des
 * Monats der Leistung (#2181).
 */
export async function plan13b(tx: Tx, doc: Beleg13b & { documentDate: string }, gesamt: Steuer13b): Promise<Plan13b> {
  const angabe = {
    belegdatum: doc.documentDate,
    leistungVon: doc.serviceFrom,
    leistungBis: doc.serviceTo,
    reverseCharge: doc.reverseCharge,
    teilleistungen13b: doc.teilleistungen13b,
  };
  if (!teilleistungenJeMonat(angabe)) return einmalplan13b(gesamt, ausfuehrungstag13b(angabe));
  const saetze = await tx
    .select({ base: schema.documentAmounts.net, tax: schema.documentAmounts.tax })
    .from(schema.documentAmounts)
    .where(eq(schema.documentAmounts.documentId, doc.id));
  const fruehestens = (await belegbuchungstag(tx, doc.id)) ?? undefined;
  return teilleistungsplan13b(saetze, gesamt.abziehbar, doc.serviceFrom!, doc.serviceTo!, fruehestens);
}

/**
 * Anteil eines Ausgleichs auf diesen Beleg, der jetzt entsteht. `amount` mit dem Vorzeichen des Ausgleichs wie in
 * `settledOn` (Zahlung auf eine Rechnung negativ), `datum` der Tag seiner Buchung. Ziel ist, was bis zum Ende seines
 * Monats entstanden ist (entstanden13b), abzüglich dessen, was Zuordnungen und Freigaben bis dahin schon gebracht haben;
 * nach der Ausführung ist das null. Anders als bei der Vorsteuer aus #693 auch vor dem Rechnungsdatum: Die Steuer nach
 * § 13b entsteht mit der Zahlung, eine Rechnung braucht es dafür nicht. Und anders als dort zählt eine Kursdifferenz als
 * bezahlt (Entscheidung des Maintainers): Ist die Rechnung in ihrer Währung ganz bezahlt und der Rest in Euro ausgebucht,
 * ist das Entgelt voll vereinnahmt; „insoweit“ in § 13b Abs. 4 Satz 2 UStG bezieht sich auf das Entgelt, nicht auf den
 * Euro-Betrag der Zahlung. Ohne Freigabe (Jahr der Ausführung abgeschlossen) zählt nur die Zahlung.
 */
export async function steuer13bAnteil(tx: Tx, doc: { id: string; gross: number | null }, amount: number, datum: string): Promise<Steuer13b | null> {
  // Ein Beleg nach § 13b ist nie negativ (Gutschriften parken nicht); erledigt ist, was gezahlt ist, positiv
  const gesamt = await gesamt13b(tx, doc.id);
  const gross = doc.gross ?? 0;
  if (!(await fuehrtFreigabe(tx, doc.id))) {
    return minus13b(anteil13b(gesamt, gross, (await erledigt13b(tx, doc.id)) - amount), await bisher13b(tx, doc.id));
  }
  const [beleg] = await tx.select().from(schema.documents).where(eq(schema.documents.id, doc.id));
  if (!beleg?.documentDate) return null;
  const monat = monatsendeVon(datum);
  const erledigt = (await erledigt13b(tx, doc.id, monat)) - amount;
  const ziel = entstanden13b(await plan13b(tx, { ...beleg, documentDate: beleg.documentDate }, gesamt), gesamt, gross, erledigt, monat);
  return minus13b(ziel, await bisher13b(tx, doc.id, monat));
}
