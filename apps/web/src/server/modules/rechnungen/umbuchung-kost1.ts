// KOST1 der Steuerumbuchungen einer korrigierten Rechnung (#3909)

import { type BasisPoints, folgeKost1, type Kost1Betrag, type Kost1JeSatz, kost1Negiert, kost1Summe, paidTaxShares, type TaxShare } from "@haben/core";
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/index.ts";
import { advancePayments } from "./advance-payments.ts";
import type { Kette } from "./advance-vat-kette.ts";
import type { ManagedAdvancePlan } from "./advance-vat-plan.ts";
import { gebuchteAusbuchungen, gebuchteUmbuchungen } from "./kost1-gebucht.ts";
import { alsGewichte, anteileAus, ausbuchungKost1, geteilt, gewichteNachVerrechnungen, steuerNachErloesen } from "./rechnung-kost1.ts";
import { nettoErloesPositionen } from "./rechnungs-kostenstellen.ts";
import { paidByTarget } from "./zahlungsstand.ts";

type Teilung = (stand: readonly TaxShare[], shares: readonly TaxShare[]) => Kost1JeSatz | undefined;

const minus = (stand: Kost1JeSatz) => kost1Negiert(stand)!;

/** Erlöse und Steuer eines Belegs aus seinen Positionen: Seine eigene Buchung folgt beim Festschreiben erst nach der Umbuchung */
async function eigeneErloese(q: Db | Tx, { totals, neu }: Kette, beleg: Kette["original"]): Promise<Kost1JeSatz> {
  const summen = totals.get(beleg.id)!;
  const positionen = await nettoErloesPositionen(q, beleg, summen, neu?.invoice.id === beleg.id ? neu.lines : undefined);
  const erloese = new Map<BasisPoints, Kost1Betrag[]>();
  for (const { taxRate, net, kost1 } of positionen ?? []) erloese.set(taxRate, [...(erloese.get(taxRate) ?? []), { kost1: kost1 ?? null, betrag: net }]);
  return geteilt(summen.taxes, { entgelt: erloese, steuer: steuerNachErloesen(summen.taxes, erloese) });
}

/** Skonto und Forderungsausfall der Kette je KOST1, samt der Ausbuchung, deren eigene Buchung nach der Umbuchung folgt */
async function ausbuchungen(q: Db | Tx, ids: readonly string[]): Promise<Kost1JeSatz> {
  const offen = await q.execute<{ invoice_id: string; tax_shares: TaxShare[] | null; reverses_id: string | null }>(sql`
    select w.invoice_id, w.tax_shares, w.reverses_id from write_offs w
     where w.invoice_id in ${ids} and w.kind <> 'kursdifferenz'
       and not exists (select 1 from journal_entries e where e.source_type = 'ausbuchung' and e.source_id = w.id)`);
  const staende = [await gebuchteAusbuchungen(q, sql`invoice_id in ${ids}`)];
  for (const { invoice_id, tax_shares, reverses_id } of offen) {
    const teile = reverses_id
      ? minus(await gebuchteAusbuchungen(q, sql`id = ${reverses_id}`))
      : await ausbuchungKost1(q, invoice_id, [], tax_shares ?? [], false);
    if (teile) staende.push(teile);
  }
  return kost1Summe(...staende);
}

/** Zahlungen samt Ausbuchungen je KOST1, je Beleg nach dessen Erlösen; was ein Storno erstattet, kommt von der stornierten Rechnung */
async function vereinnahmt(q: Db | Tx, { original, invoices }: Kette, zahlungen: Awaited<ReturnType<typeof advancePayments>>): Promise<Kost1JeSatz> {
  const belege = new Map(invoices.map((i) => [i.id, i]));
  // Ein Ersatz führt die Zahlungen der ersetzten Rechnung weiter (invoicePaymentGroups), und verrechnet wird mit ihm
  const ersetzt = new Set(invoices.map((i) => i.replacesInvoiceId));
  const rechnung = invoices.find((i) => i.kind === "rechnung" && !ersetzt.has(i.id)) ?? original;
  const empfaenger = (id: string) => (belege.get(id)?.kind === "rechnung" ? rechnung.id : id);
  const jeBeleg = new Map<string, Kost1JeSatz>();
  for (const beleg of [...invoices.filter((i) => i.kind !== "storno"), ...invoices.filter((i) => i.kind === "storno")]) {
    const shares = zahlungen.filter((z) => z.kind !== "settlement" && empfaenger(z.invoiceId) === beleg.id).flatMap((z) => z.shares);
    if (shares.length === 0) continue;
    const storniert = beleg.kind === "storno" && beleg.correctsId ? jeBeleg.get(empfaenger(beleg.correctsId)) : undefined;
    const gewichte = storniert ? alsGewichte(storniert) : await gewichteNachVerrechnungen(q, beleg.id);
    jeBeleg.set(beleg.id, geteilt(anteileAus(kost1Summe(...shares.map(ohneKost1))), gewichte));
  }
  return kost1Summe(...jeBeleg.values());
}

const ohneKost1 = ({ rate, base, tax }: TaxShare): Kost1JeSatz => new Map([[rate, [{ kost1: null, base, tax }]]]);

/**
 * Bis zur Rückzahlung gehaltene Steuer (advanceVatSchedule) je KOST1: Sie steht dort, wo die gekennzeichneten Korrekturen das
 * Entgelt mindern, je Korrektur nach dem Teil, der noch nicht erstattet oder verrechnet ist.
 */
async function gehalten(q: Db | Tx, kette: Kette, shares: readonly TaxShare[]): Promise<Kost1JeSatz> {
  const gekennzeichnet = kette.korrekturen.filter((k) => k.reductionRule === "rueckgewaehr");
  const bezahlt = await paidByTarget(
    "invoice_id",
    gekennzeichnet.map((k) => k.id),
    q,
  );
  const offen: Kost1JeSatz[] = [];
  for (const korrektur of gekennzeichnet) {
    const totals = kette.totals.get(korrektur.id)!;
    const rest = paidTaxShares(totals, totals.gross - (bezahlt.get(korrektur.id) ?? 0));
    offen.push(geteilt(rest, alsGewichte(await eigeneErloese(q, kette, korrektur))));
  }
  return geteilt(shares, alsGewichte(kost1Summe(...offen)));
}

/**
 * Was die Umbuchungen je KOST1 zusammen gemeldet haben sollen: vor der Leistung und bei Ist die Zahlungen, danach die Erlöse der
 * Rechnung samt Korrekturen, beides nach den Ausbuchungen, dazu die bis zur Rückzahlung gehaltene Steuer (advanceVatSchedule).
 * Sonderumsätze mit eigener Rechnung im Plan (ManagedAdvancePlan.postingChanges) sind Anzahlungen und tragen keine KOST1.
 */
async function ziel(q: Db | Tx, plan: ManagedAdvancePlan, kette: Kette): Promise<Kost1JeSatz> {
  const geplant = kost1Summe(...plan.postingChanges.flatMap(({ shares }) => shares.map(ohneKost1)));
  if (plan.kind === "refund") return gehalten(q, kette, anteileAus(geplant));
  const ids = kette.invoices.map((i) => i.id);
  const zahlungen = await advancePayments(ids, q, "plan");
  if (!kette.ausgefuehrt) return kost1Summe(await vereinnahmt(q, kette, zahlungen), minus(await ausbuchungen(q, ids)));
  const belege = [kette.original, ...kette.korrekturen];
  const entgelt = kost1Summe(...(await Promise.all(belege.map((beleg) => eigeneErloese(q, kette, beleg)))));
  const ausgebucht = zahlungen.filter((z) => z.kind === "skonto" || z.kind === "forderungsausfall").flatMap((z) => z.shares);
  const mehr = kost1Summe(geplant, ...belege.flatMap((b) => kette.totals.get(b.id)!.taxes).map((t) => minus(ohneKost1(t))), ...ausgebucht.map(ohneKost1));
  return kost1Summe(entgelt, minus(await ausbuchungen(q, ids)), await gehalten(q, kette, anteileAus(mehr)));
}

/**
 * Wie sich die Umbuchungen auf KOST1 verteilen: ohne Korrektur nach den Erlösen der Rechnung (folgeKost1). Mit Korrektur stimmen
 * deren Anteile nicht mehr mit den früheren Umbuchungen überein; die letzte Umbuchung je Satz trägt darum je KOST1, was zum Ziel
 * fehlt. Geht die Summe nicht auf (Umbuchungen vor einer Berichtigung des Plans, Ausbuchungen zu 0 %), bleibt es bei den Erlösen.
 */
export async function umbuchungKost1(q: Db | Tx, plan: ManagedAdvancePlan, gewichte: ReadonlyMap<BasisPoints, readonly Kost1Betrag[]>): Promise<Teilung> {
  if (gewichte.size === 0) return () => undefined;
  const { kette, original } = plan;
  if (!kette?.korrekturen.some((k) => k.kind === "korrektur")) return (stand, shares) => folgeKost1(gewichte, stand, shares);
  const fertig = await ziel(q, plan, kette);
  const gebucht = [await gebuchteUmbuchungen(q, original.id)];
  return (stand, shares) => {
    const fehlt = kost1Summe(fertig, ...gebucht.map(minus));
    const teile = new Map(folgeKost1(gewichte, stand, shares));
    for (const share of shares) {
      const rest = fehlt.get(share.rate) ?? [];
      const [summe] = anteileAus(new Map([[share.rate, rest]]));
      const alleMitKost1 = rest.every((t) => t.kost1) || gewichte.get(share.rate)?.some((g) => !g.kost1);
      if (alleMitKost1 && summe!.base === share.base && summe!.tax === share.tax) teile.set(share.rate, [...rest]);
    }
    gebucht.push(teile);
    return teile;
  };
}
