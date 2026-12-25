import { andererMix, kalenderjahr, recordedTaxShares, type InvoiceTotals } from "@haben/core";
import { inArray, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { restNachOffenen } from "../bank/index.ts";
import { gebuchteSteueranteile, invoiceTaxReader, invoiceTotalsById } from "../rechnungen/index.ts";
import { ausgleicheZu, fehlerJe, imJahr, ohneNeuenSatz, rechnungenMitStaenden, spaeterAusgeglichen, standDer, type Ausgleich } from "./abgleich-neuer-satz.ts";
import { nachgebuchtHinweis, type VerrechnungsZeile } from "./abgleich-steuerumbuchung.ts";

/*
 * Vorgang gegen Buchung: Skonto und Forderungsausfall von vor #3906. Stand beim Ausbuchen eine Korrektur offen, mindern sie nur
 * ihren Anteil an den Entgelten nach der Korrektur (§ 17 Abs. 1 und Abs. 2 Nr. 1 UStG). Bis #3906 trugen sie zusätzlich den
 * Unterschied früherer Zahlungen zu diesem Rest. Haben ändert diese Buchungen nicht von selbst, der Abgleich nennt sie.
 *
 * Nachgerechnet wird jede Ausbuchung bei offener Korrektur aus dem Stand, der beim Buchen galt (`fehlerJe`). Eine spätere
 * Ausbuchung rechnet gegen die früheren, wie sie gebucht sind, und gleicht ihren Fehler damit aus.
 *
 * Bei Ist meldet die Ausbuchung nichts, sondern die Zahlung danach, und zwar falsch. Genannt wird trotzdem die Ausbuchung: Sie
 * ist die Ursache, und vor der Zahlung lässt sie sich noch ohne Folgen berichtigen.
 *
 * Bei Soll mit Leistungsdatum bucht der Anzahlungsplan die Steuer. Nahm die Korrektur einen Satz ganz zurück, fehlte dem Anteil
 * die Zeile dazu, und der Plan verteilt ihn bis zur Verrechnung über die volle Rechnung (recordedTaxShares). Hier zählt deshalb,
 * was der Plan liest.
 *
 * Nicht geprüft sind Ausbuchungen ohne gespeicherten Anteil und solche neben einer offenen Korrektur mit einem neuen Satz; diese
 * weist Haben beim Ausbuchen ab.
 */

type OffeneKorrektur = { id: string; open: number; verrechnet: number };

/** Je Skonto und Forderungsausfall die Korrekturen der Rechnung, die beim Buchen festgeschrieben und noch offen waren */
async function offeneBeimAusbuchen(q: Db | Tx): Promise<Map<string, { rechnung: string; korrekturen: OffeneKorrektur[] }>> {
  const rows = await q.execute<{ ausbuchung: string; rechnung: string; id: string; offen: string; verrechnet: string }>(sql`
    select w.id as ausbuchung, w.invoice_id as rechnung, k.id, k.gross - e.erledigt as offen, e.verrechnet
    from write_offs w
    join invoices k on k.corrects_id = w.invoice_id and k.kind = 'korrektur' and k.status = 'final' and k.locked_at < w.created_at
    cross join lateral (
      select coalesce(sum(x.amount), 0) as erledigt, coalesce(-sum(x.amount) filter (where x.gegen = w.invoice_id), 0) as verrechnet
      from (
        select amount, created_at, null::uuid as gegen from allocations where invoice_id = k.id
        union all select amount, created_at, null from cash_entries where invoice_id = k.id
        union all select amount, created_at, null from write_offs where invoice_id = k.id
        union all select amount, created_at, counter_invoice_id from invoice_settlements where invoice_id = k.id
      ) x where x.created_at < w.created_at
    ) e
    where w.kind in ('skonto', 'forderungsausfall') and w.reverses_id is null and w.tax_shares is not null and k.gross - e.erledigt < 0`);
  const offene = new Map<string, { rechnung: string; korrekturen: OffeneKorrektur[] }>();
  for (const { ausbuchung, rechnung, id, offen, verrechnet } of rows) {
    const bisher = offene.get(ausbuchung)?.korrekturen ?? [];
    offene.set(ausbuchung, { rechnung, korrekturen: [...bisher, { id, open: Number(offen), verrechnet: Number(verrechnet) }] });
  }
  return offene;
}

type MitStaenden = Awaited<ReturnType<typeof rechnungenMitStaenden>>[number];

/** Was beim Buchen eines Ausgleichs galt, mit den damals offenen Korrekturen */
function standBeimBuchen(
  { totals, mixe }: MitStaenden,
  offene: Awaited<ReturnType<typeof offeneBeimAusbuchen>>,
  korrekturen: ReadonlyMap<string, InvoiceTotals>,
  mitPlan: boolean,
) {
  const heute = mixe(Number.POSITIVE_INFINITY);
  return (a: Ausgleich) => {
    const offen = offene.get(a.id);
    const nachOffenen = offen ? restNachOffenen(totals, offen.korrekturen, korrekturen) : null;
    const staende = mixe(a.verrechnungenDavor);
    const rest = nachOffenen ? mixe(a.verrechnungenDavor, nachOffenen)[0]! : staende[0]!;
    return {
      rest,
      geaendert: [rest, ...staende].some((mix) => andererMix(totals, mix)),
      nachrechnen: nachOffenen !== null && a.anteile !== null,
      gebucht:
        mitPlan && !a.zahlung ? recordedTaxShares(totals, a.betrag, a.anteile, heute) : (a.anteile ?? recordedTaxShares(totals, a.betrag, null, staende)),
    };
  };
}

/** Je Rechnung und Satz das Entgelt, das ihre Ausbuchungen mindern, gegen das, was sie bei offener Korrektur mindern durften */
export async function ausbuchungenBeiOffenerKorrektur(year: number, q: Db | Tx): Promise<VerrechnungsZeile[]> {
  const offene = await offeneBeimAusbuchen(q);
  if (offene.size === 0) return [];
  const taxes = invoiceTaxReader(q);
  const korrekturen = await invoiceTotalsById([...new Set([...offene.values()].flatMap((o) => o.korrekturen.map((k) => k.id)))], q);
  const rechnungen = await rechnungenMitStaenden(inArray(schema.invoices.id, [...new Set([...offene.values()].map((o) => o.rechnung))]), q);
  const result: VerrechnungsZeile[] = [];
  for (const rechnung of rechnungen) {
    const { invoice, gruppe, totals, mixe } = rechnung;
    const ist = await taxes.paymentsReportVat(invoice);
    const alle = await ausgleicheZu(gruppe, q);
    // Diese Rechnung nennt schon zahlungenOhneNeuenSatz
    if (!ist && alle.some((a) => !a.zahlung && ohneNeuenSatz(a, totals, mixe(a.verrechnungenDavor)[0]!))) continue;
    const mitPlan = !ist && (await gebuchteSteueranteile(invoice, q)).length > 0;
    const geprueft = fehlerJe(alle, standBeimBuchen(rechnung, offene, korrekturen, mitPlan), ist).filter((g) => !g.ausgleich.zahlung);
    // Bei Ist hat die Ausbuchung nichts gemeldet: Wer sie später aufhebt, berichtigt auch das alte Jahr
    const stand = standDer(ist ? geprueft : imJahr(geprueft, year), geprueft);
    if (!stand || kalenderjahr(stand.letzte) !== year) continue;
    const ausgeglichen = spaeterAusgeglichen(geprueft, year, stand.abweichend);
    for (const { satz, gebucht, fehler } of stand.abweichend)
      result.push({
        zeitraum: stand.letzte.slice(0, 7),
        posten: `Rechnung ${invoice.number ?? "ohne Nummer"} (Ausbuchung bei offener Korrektur): Entgelt zu ${satz / 100} %`,
        schluessel: `rechnung:${invoice.id}:offene-korrektur:${satz}`,
        journal: gebucht,
        vorgang: gebucht - fehler,
        ...(ausgeglichen ? { hinweis: nachgebuchtHinweis(invoice.number, year) } : {}),
      });
  }
  return result;
}
