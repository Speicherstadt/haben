import { istAusbuchung, type Kontenrahmen, type TaxShare } from "@haben/core";
import { and, eq, gt, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoiceTaxReader } from "../rechnungen/index.ts";
import { anhaengen, BLOCK, bloecke, buchungen, buchungenJe, offenerPosten, positionen, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";

/** Je Rechnung ihre Ausgleiche, je Ausgleich seinen gespeicherten Anteil an dieser Rechnung */
async function ausgleichsIds(q: Db | Tx, invoiceIds: string[]) {
  const ids = new Map<string, string[]>();
  const anteile = new Map<string, readonly TaxShare[]>();
  for (const block of bloecke(invoiceIds)) {
    const rows = await Promise.all(
      [schema.allocations, schema.writeOffs, schema.cashEntries].map((t) =>
        q.select({ id: t.id, invoiceId: t.invoiceId, anteile: t.taxShares, anteileZu: t.taxSharesInvoiceId }).from(t).where(inArray(t.invoiceId, block)),
      ),
    );
    for (const r of rows.flat()) {
      if (r.invoiceId) anhaengen(ids, r.invoiceId, r.id);
      if (r.anteile && r.anteileZu === r.invoiceId) anteile.set(r.id, r.anteile);
    }
  }
  return { ids, anteile };
}

/** Fasst Rechnungen zu Gruppen mit zusammen höchstens BLOCK Ausgleichs-IDs (eine größere Rechnung bildet eine eigene) */
function gruppen(ids: Map<string, string[]>): string[][] {
  const result: { rechnungen: string[]; anzahl: number }[] = [];
  for (const [invoiceId, quelle] of ids) {
    const gruppe = result.at(-1);
    if (!gruppe || gruppe.anzahl + quelle.length > BLOCK) {
      result.push({ rechnungen: [invoiceId], anzahl: quelle.length });
    } else {
      gruppe.rechnungen.push(invoiceId);
      gruppe.anzahl += quelle.length;
    }
  }
  return result.map(({ rechnungen }) => rechnungen);
}

/**
 * Je Rechnung alle Buchungen, die sie ausgleichen (auch aus anderen Jahren), in der Reihenfolge, in der sie entstanden
 * sind: nach der Position im Audit-Log, nicht nach Datum. Danach richtet sich der gespeicherte Anteil jeder Zahlung
 * (settlementTaxShares gegen alles bis dahin Erfasste); Zahlung und Ausbuchung einer Transaktion haben dasselbe created_at.
 * Rechnungen ohne solche Buchungen fehlen in der Map.
 */
export async function ausgleichsBuchungenJe(q: Db | Tx, invoiceIds: string[]): Promise<Map<string, Buchung[]>> {
  const { ids, anteile } = await ausgleichsIds(q, [...new Set(invoiceIds)]);
  const rechnungVon = new Map([...ids].flatMap(([invoiceId, quelle]) => quelle.map((id): [string, string] => [id, invoiceId])));
  const gefunden = new Map<string, Buchung[]>();
  const e = schema.journalEntries;
  // Alle Ausgleiche einer Rechnung in derselben Abfrage: so bleibt ihre Reihenfolge nach Datum wie mit einer Abfrage je
  // Rechnung. Mit der Herkunft, damit der Index journal_entries_source (source_type, source_id) greift.
  for (const gruppe of gruppen(ids)) {
    const quelle = gruppe.flatMap((invoiceId) => ids.get(invoiceId)!);
    for (const b of await buchungen(q, and(inArray(e.sourceType, ["allocation", "ausbuchung", "kasse"]), inArray(e.sourceId, quelle))))
      anhaengen(gefunden, rechnungVon.get(b.sourceId)!, { ...b, anteile: anteile.get(b.sourceId) });
  }
  const position = await positionen(
    q,
    [...gefunden.values()].flatMap((liste) => liste.map((b) => b.id)),
  );
  const result = new Map<string, Buchung[]>();
  for (const [invoiceId, liste] of gefunden) {
    for (const b of liste) b.position = position.get(b.id);
    if (liste.length < 2) {
      result.set(invoiceId, liste);
      continue;
    }
    // Ohne Eintrag im Audit-Log (nicht vorgesehen) bleibt die Reihenfolge nach Datum
    const index = new Map(liste.map((b, i) => [b.id, i]));
    result.set(
      invoiceId,
      [...liste].sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity) || index.get(a.id)! - index.get(b.id)!),
    );
  }
  return result;
}

/**
 * Eine Verrechnung aus Sicht der EÜR (#877): der mit dieser Rechnung verrechnete Betrag, die Zeilen der Gegenrechnung und
 * die Position der eigenen Buchung im Audit-Log.
 */
export interface Verrechnung {
  /** Zeile in invoice_settlements */
  id: string;
  /** Bei einer Aufhebung die Zeile der Verrechnung, die sie aufhebt; ab ihrer Position mindert jene den Mix nicht mehr */
  hebtAuf?: string;
  /** Die Gegenrechnung */
  gegen?: string;
  kontenrahmen: Kontenrahmen;
  /** Zeilen der Gegenrechnung ohne ihren offenen Posten */
  zeilen: Zeile[];
  /** Offener Posten der Gegenrechnung (Soll − Haben, bei einer Korrektur negativ) */
  gesamt: number;
  /** Was die Gegenrechnung sonst ausgleicht, etwa ihre Erstattung */
  erstattungen?: Buchung[];
  /** Verrechneter Betrag, positiv */
  betrag: number;
  /** Tag der Verrechnung bzw. ihrer Aufhebung */
  date: string;
  position: number;
}

/**
 * Verrechnungen je Rechnung (#274, #877): je Aufrechnung mit einer Gegenrechnung der Betrag und die Zeilen der
 * Gegenrechnung, dazu je Aufhebung ein Eintrag mit `hebtAuf`: Ab ihrer Position mindert die aufgehobene Verrechnung den
 * Mix nicht mehr, eine Zahlung davor bleibt beim damaligen Rest. Dazu die Position der Buchung im Audit-Log, damit die EÜR
 * sie zwischen die Zahlungen stellt: Der Bankabgleich rechnet beim Buchen, eine Zahlung vor der Verrechnung verteilt sich
 * deshalb über die volle Rechnung, eine danach nur über den Rest (Befund 3 im Review zu #877).
 */
export async function verrechnungenJeRechnung(q: Db | Tx, invoiceIds: string[], mitKostenstellen = false): Promise<Map<string, Verrechnung[]>> {
  const result = new Map<string, Verrechnung[]>();
  if (invoiceIds.length === 0) return result;
  const s = schema.invoiceSettlements;
  const zeilen: { id: string; date: string; invoiceId: string; counterInvoiceId: string; amount: number; reversesId: string | null }[] = [];
  for (const block of bloecke([...new Set(invoiceIds)]))
    zeilen.push(
      ...(await q
        .select({ id: s.id, date: s.date, invoiceId: s.invoiceId, counterInvoiceId: s.counterInvoiceId, amount: s.amount, reversesId: s.reversesId })
        .from(s)
        .where(inArray(s.invoiceId, block))),
    );
  const offen = zeilen.filter((z) => z.amount > 0 && !z.reversesId);
  if (offen.length === 0) return result;
  // Eine Aufhebung hebt genau ihre ursprüngliche Zeile auf, und zwar ab ihrer eigenen Position
  const offenIds = new Set(offen.map((z) => z.id));
  const aufhebungen = zeilen.filter((z) => z.reversesId && offenIds.has(z.reversesId));
  const e = schema.journalEntries;
  const gebucht = await buchungen(
    q,
    and(
      eq(e.sourceType, "verrechnung"),
      inArray(
        e.sourceId,
        [...offen, ...aufhebungen].map((z) => z.id),
      ),
    ),
  );
  const position = await positionen(
    q,
    gebucht.map((b) => b.id),
  );
  const gegenIds = [...new Set(offen.map((z) => z.counterInvoiceId))];
  const gegen = await buchungenJe(q, "invoice", gegenIds, { mitKostenstellen });
  const erstattungenVon = await ausgleichsBuchungenJe(q, gegenIds);
  const wann = ({ id, date }: { id: string; date: string }) => {
    const buchung = gebucht.find((b) => b.sourceId === id);
    return { date: buchung?.date ?? date, position: (buchung && position.get(buchung.id)) ?? Number.MAX_SAFE_INTEGER };
  };
  for (const z of offen) {
    const gegenbuchungen = gegen.get(z.counterInvoiceId) ?? [];
    const kontenrahmen = gegenbuchungen[0]?.kontenrahmen;
    if (!kontenrahmen) continue;
    const alle = gegenbuchungen.flatMap((b) => b.zeilen);
    const gesamt = alle.filter((x) => offenerPosten(kontenrahmen, x)).reduce((sum, x) => sum + x.debit - x.credit, 0);
    if (gesamt === 0) continue;
    const liste = result.get(z.invoiceId) ?? [];
    const v: Verrechnung = {
      id: z.id,
      gegen: z.counterInvoiceId,
      kontenrahmen,
      zeilen: alle.filter((x) => !offenerPosten(kontenrahmen, x)),
      gesamt,
      erstattungen: erstattungenVon.get(z.counterInvoiceId) ?? [],
      betrag: z.amount,
      ...wann(z),
    };
    liste.push(v);
    for (const a of aufhebungen.filter((x) => x.reversesId === z.id)) liste.push({ ...v, id: a.id, hebtAuf: z.id, ...wann(a) });
    result.set(z.invoiceId, liste);
  }
  return result;
}

/** Je Gegenrechnung unter `ids`, meist eine Korrektur, die Rechnungen, mit denen sie verrechnet ist oder war */
export async function verrechneteRechnungen(q: Db | Tx, ids: string[]): Promise<Map<string, string[]>> {
  const s = schema.invoiceSettlements;
  const result = new Map<string, string[]>();
  for (const block of bloecke(ids))
    for (const r of await q
      .selectDistinct({ gegen: s.counterInvoiceId, rechnung: s.invoiceId })
      .from(s)
      .where(and(inArray(s.counterInvoiceId, block), gt(s.amount, 0), isNull(s.reversesId))))
      anhaengen(result, r.gegen, r.rechnung);
  return result;
}

/** Eine Rechnung, deren Einnahmen die EÜR nach einer Korrektur so aufteilt wie die Voranmeldung (#3907) */
export interface KorrigierteRechnung {
  /**
   * Ab dieser Position im Audit-Log gibt es eine Korrektur und einen Skonto oder Forderungsausfall, auch einen aufgehobenen; bei
   * Soll genügt eine Verrechnung. Was davor gebucht ist, rechnet wie ohne, damit es bleibt, wie es war.
   */
  ab: number;
  /** Zahlungen melden die Umsatzsteuer (Ist, Anzahlungsrechnung), sonst Rechnung, Korrektur und Ausbuchung (Soll) */
  zahlungenMelden: boolean;
}

/** Je Rechnung unter `ids` die Position ihrer ersten gebuchten Korrektur */
async function ersteKorrekturen(q: Db | Tx, ids: string[]): Promise<Map<string, number>> {
  const { invoices: i, journalEntries: e } = schema;
  const korrekturen = new Map<string, string[]>();
  for (const block of bloecke(ids))
    for (const r of await q
      .select({ rechnung: i.correctsId, buchung: e.id })
      .from(i)
      .innerJoin(e, and(eq(e.sourceType, "invoice"), eq(e.sourceId, i.id), isNull(e.reversesId)))
      .where(and(inArray(i.correctsId, block), eq(i.kind, "korrektur"))))
      anhaengen(korrekturen, r.rechnung!, r.buchung);
  const position = await positionen(q, [...korrekturen.values()].flat());
  return new Map([...korrekturen].map(([id, buchungen]) => [id, Math.min(...buchungen.map((buchung) => position.get(buchung) ?? Infinity))]));
}

/** Unter den Rechnungen mit Ausbuchung (`ausgleiche`) oder Verrechnung die, für die KorrigierteRechnung gilt */
export async function korrigierteRechnungen(
  q: Db | Tx,
  ausgleiche: ReadonlyMap<string, Buchung[]>,
  verrechnungen: ReadonlyMap<string, readonly Verrechnung[]>,
): Promise<Map<string, KorrigierteRechnung>> {
  /** Je Rechnung die Position ihrer ersten Ausbuchung */
  const ausgebucht = new Map(
    [...ausgleiche].flatMap(([id, liste]) => {
      const erste = liste.find((b) => istAusbuchung(b.kontenrahmen, b.zeilen));
      return erste ? [[id, erste.position ?? Infinity] as const] : [];
    }),
  );
  const korrigiert = await ersteKorrekturen(q, [...ausgebucht.keys()]);
  const { invoices: i } = schema;
  const taxes = invoiceTaxReader(q);
  const result = new Map<string, KorrigierteRechnung>();
  const ids = [...new Set([...korrigiert.keys(), ...verrechnungen.keys()])];
  await taxes.preload(ids);
  for (const block of bloecke(ids))
    for (const r of await q.select({ id: i.id, issueDate: i.issueDate, correctsId: i.correctsId }).from(i).where(inArray(i.id, block))) {
      const zahlungenMelden = await taxes.paymentsReportVat(r);
      const verrechnet = zahlungenMelden ? [] : (verrechnungen.get(r.id) ?? []).map((v) => v.position);
      const beides = korrigiert.has(r.id) ? [Math.max(korrigiert.get(r.id)!, ausgebucht.get(r.id)!)] : [];
      if (verrechnet.length + beides.length > 0) result.set(r.id, { ab: Math.min(...verrechnet, ...beides), zahlungenMelden });
    }
  return result;
}

/** Rechnungskorrekturen unter `ids` und die Stornos von Korrekturen */
export async function rechnungskorrekturen(q: Db | Tx, ids: string[]): Promise<Set<string>> {
  const i = schema.invoices;
  const result = new Set<string>();
  const korrekturen = q.select({ id: i.id }).from(i).where(eq(i.kind, "korrektur"));
  for (const block of bloecke(ids))
    for (const r of await q
      .select({ id: i.id })
      .from(i)
      .where(and(inArray(i.id, block), or(eq(i.kind, "korrektur"), inArray(i.correctsId, korrekturen)))))
      result.add(r.id);
  return result;
}

/** Stornos unter `ids`, zu deren Rechnung es Skonto oder Forderungsausfall gab, je Storno diese Rechnung */
export async function stornosNachAusbuchung(q: Db | Tx, ids: string[]): Promise<Map<string, string>> {
  const { invoices: i, writeOffs: w } = schema;
  const result = new Map<string, string>();
  for (const block of bloecke(ids))
    for (const r of await q
      .select({ id: i.id, rechnung: i.correctsId })
      .from(i)
      .where(and(inArray(i.id, block), eq(i.kind, "storno"), inArray(i.correctsId, q.select({ id: w.invoiceId }).from(w).where(isNotNull(w.invoiceId))))))
      result.set(r.id, r.rechnung!);
  return result;
}
