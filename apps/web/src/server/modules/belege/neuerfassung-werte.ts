import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import type { Document } from "./documents.ts";
import type { Belegposition } from "./positionen.ts";

/*
 * Die Felder der Neuerfassung (#237, #4121, #4525): was „Neu erfassen“ vom stornierten Beleg übernimmt. Ein eigenes
 * Modul, damit `cancellation.ts` unter der Zeilengrenze bleibt.
 */

/**
 * Was die Neuerfassung von der Auslesung übernimmt: die Daten einer E-Rechnung, denn IBAN, Skonto, Bestell- und
 * Lieferscheinnummer stehen nur dort (#4121). Die Auslesung der KI bleibt am stornierten Beleg; was davon weiter gilt, lesen
 * ki-iban-abgleich.ts und auslesung-merker.ts dort.
 */
function geleseneERechnung(d: typeof schema.documents.$inferSelect) {
  const extraction = d.extractedBy === "zugferd" || d.extractedBy === "xrechnung" ? d.extraction : null;
  return { extraction, extractionStatus: extraction ? ("fertig" as const) : ("keine" as const) };
}

type VorlagenPaar = { recurringDocumentId: string | null; recurringPeriod: string | null };

const keinPaar = (): VorlagenPaar => ({ recurringDocumentId: null, recurringPeriod: null });

/** Das Paar am ersten Vorfahren über die Ersetzt-Kette; `gesehen` hält einen Zyklus an (#4525) */
async function vorgaengerPaar(tx: Tx, id: string | null, gesehen: Set<string>): Promise<VorlagenPaar> {
  if (id === null || gesehen.has(id)) return keinPaar();
  gesehen.add(id);
  const [vorfahr] = await tx
    .select({
      recurringDocumentId: schema.documents.recurringDocumentId,
      recurringPeriod: schema.documents.recurringPeriod,
      replacesDocumentId: schema.documents.replacesDocumentId,
    })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  if (!vorfahr) return keinPaar();
  if (vorfahr.recurringDocumentId !== null) return { recurringDocumentId: vorfahr.recurringDocumentId, recurringPeriod: vorfahr.recurringPeriod };
  return vorgaengerPaar(tx, vorfahr.replacesDocumentId, gesehen);
}

/**
 * Vorlage und Periode der Neuerfassung: die des stornierten Belegs, sonst die seines ersten Vorfahren mit Paar — eine
 * Neuerfassung aus der Zeit vor dem Fix trägt das Paar nicht, es steht am Beleg, den sie ersetzt hat.
 */
export async function vorlagenPaar(tx: Tx, d: Document): Promise<VorlagenPaar> {
  if (d.recurringDocumentId !== null) return { recurringDocumentId: d.recurringDocumentId, recurringPeriod: d.recurringPeriod };
  return vorgaengerPaar(tx, d.replacesDocumentId, new Set([d.id]));
}

export function reentryValues(
  d: Document,
  id: string,
  positionen: readonly Belegposition[],
  nachBetrieb: boolean,
  vorlage: { recurringDocumentId: string | null; recurringPeriod: string | null },
) {
  return {
    sha256: d.sha256,
    filename: d.filename,
    mimeType: d.mimeType,
    size: d.size,
    extractedBy: d.extractedBy,
    ...geleseneERechnung(d),
    supplierName: d.supplierName,
    supplierUstId: d.supplierUstId,
    supplierContactId: d.supplierContactId,
    invoiceNumber: d.invoiceNumber,
    documentDate: d.documentDate,
    dueDate: d.dueDate,
    // Mit dem Leistungszeitraum bleibt auch der Monat des Kurses (#2093) und die Zuordnung der Vorsteuer (#693)
    serviceFrom: d.serviceFrom,
    serviceTo: d.serviceTo,
    payment: d.payment,
    // Dieselbe Zahlung wie am stornierten Beleg: auch ihr „Bezahlt am“ (#3625)
    paidAt: d.paidAt,
    note: d.note,
    currency: d.currency,
    exchangeRate: d.exchangeRate,
    exchangeRateSource: d.exchangeRateSource,
    exchangeRateDate: d.exchangeRateDate,
    net: d.net,
    tax: d.tax,
    gross: d.gross,
    // Dieselbe Datei, dasselbe Gesamt laut Beleg (#1975)
    statedGross: d.statedGross,
    asset: d.asset,
    furtherAssets: d.furtherAssets,
    // Belege mit festgehaltenem Anteil je Position (#484): null am Beleg heißt Anteil je Betrieb, nicht „voll“.
    // Nur der Altbestand ohne diese Angaben fällt auf seinen Boolean zurück.
    vorsteuerAnteil: nachBetrieb ? null : (d.vorsteuerAnteil ?? (positionen.some((p) => p.vorsteuerAnteil != null) ? null : d.vorsteuerAbzug ? 10_000 : 0)),
    reverseCharge: d.reverseCharge,
    // Die Neuerfassung mindert dasselbe Entgelt; die Angabe „erstattet bereits Bezahltes“ bleibt (#786)
    erstattetBezahltes: d.erstattetBezahltes,
    // Mit dem Leistungszeitraum bleiben die Teilleistungen je Monat (#2182)
    teilleistungen13b: d.teilleistungen13b,
    // Dieselben Beträge und Daten: Die Bestätigung § 24 gilt weiter (#696)
    averageTaxRateApplies: d.averageTaxRateApplies,
    // Die Neuerfassung bleibt eine Abrechnung; ohne den Merker buchte sie die Kostensumme statt der Differenz
    abrechnung: d.abrechnung,
    // Der neue Beleg tritt in die Periode der Vorlage ein (#4525): Der stornierte behält seinen Verweis, die Neuerfassung
    // trägt Vorlage und Periode weiter, damit Auswertung und Liste den Termin derselben Vorlage zuordnen
    ...vorlage,
    replacesDocumentId: id,
  };
}
