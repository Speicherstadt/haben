import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { loadFile, sniff } from "../../storage.ts";
import { gutschriftUebernommen } from "./ablegen.ts";
import { DocumentError } from "./document-error.ts";
import type { Document } from "./documents.ts";
import { aktualisiereAusBeleg, einliefernAusBeleg, wiederOeffnen, type OutgoingRow } from "./inbox-ausgang.ts";
import { supplierSuggestion, type SupplierSuggestion } from "./lieferantenvorschlag.ts";
import { contactIdByName } from "./own-invoice.ts";

/*
 * Erhaltene Gutschrift aus einem Beleg übernehmen (#2584): Die Datei liegt schon in Haben; sie wird als wartende
 * Ausgangsrechnung eingeliefert, ohne zweiten Upload, und das Formular „Zu übernehmen“ füllt sich aus der Auslesung.
 * Gebucht wird erst dort nach der Prüfung; danach gilt der Beleg als abgelegt (ablegen.ts, gutschriftUebernommen).
 */

const RATES = new Set([0, 700, 1900]);

/** Der wartende Eintrag, den das Formular öffnet, oder die Rechnung, die es dafür schon gibt */
export type GutschriftEinlieferung = { postfach: string } | { schonUebernommen: true; invoiceId: string | null };

/**
 * Die Gutschrift aus dem Beleg als wartende Ausgangsrechnung anlegen. War dieselbe Datei schon übernommen, entsteht keine
 * zweite Rechnung: Der Beleg gilt als abgelegt, die vorhandene Rechnung kommt zurück. Eine verworfene Datei wird wieder
 * angeboten, denn der Nutzer will sie jetzt übernehmen.
 */
export async function einliefernGutschrift(actor: string, documentId: string): Promise<GutschriftEinlieferung> {
  const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!doc) throw new DocumentError("Der Beleg fehlt.");
  if (doc.status !== "neu" || doc.lockedAt) throw new DocumentError("Der Beleg ist schon gebucht.");
  if (doc.abgelegtAm) throw new DocumentError("Der Beleg ist abgelegt.");
  if (!doc.extraction?.gutschrift) throw new DocumentError("Haben erkennt in diesem Beleg keine Gutschrift. Nutze „Ausgangsrechnung hochladen“.");
  const bytes = new Uint8Array(await loadFile(doc.sha256));
  if (sniff(bytes)?.kind !== "pdf") throw new DocumentError("Eine Gutschrift übernimmt Haben nur als PDF.");
  const amounts = await db
    .select({ taxRate: schema.documentAmounts.taxRate, net: schema.documentAmounts.net, tax: schema.documentAmounts.tax })
    .from(schema.documentAmounts)
    .where(eq(schema.documentAmounts.documentId, documentId));
  const vorschlag = await supplierSuggestion(documentId);
  const angaben = angabenAusBeleg(doc, amounts, await contactIdByName(doc.supplierName), vorschlag.contact);
  const sender = doc.supplierName || doc.filename;
  const { row } = await einliefernAusBeleg(actor, { bytes, filename: doc.filename }, { sender, angaben });
  if (row.status === "uebernommen") {
    await withActor(actor, (tx) => gutschriftUebernommen(tx, doc.sha256));
    return { schonUebernommen: true, invoiceId: row.invoiceId };
  }
  if (row.status === "verworfen") await wiederOeffnen(actor, row.id);
  // Wartet die Datei schon, gilt der jetzige Stand: Die Auslesung oder die Zuordnung zum Kunden kann sich geändert haben
  if (row.status === "offen" || row.status === "verworfen") await aktualisiereAusBeleg(actor, row.id, { sender, angaben });
  return { postfach: row.id };
}

/**
 * Nach dem Übernehmen einer eingelieferten Beleg-Gutschrift: Der Beleg wird abgelegt. Nur für Dateien, die aus einem Beleg
 * kamen (`herkunft: "beleg"`); eine Rechnung aus Postfach oder API lässt gleichnamige Belege unberührt.
 */
export async function alsGutschriftUebernommen(tx: Tx, outgoingId: string): Promise<void> {
  const [row] = await tx
    .select({ sha256: schema.inboxOutgoing.sha256, herkunft: schema.inboxOutgoing.herkunft })
    .from(schema.inboxOutgoing)
    .where(eq(schema.inboxOutgoing.id, outgoingId));
  if (row?.herkunft === "beleg") await gutschriftUebernommen(tx, row.sha256);
}

/**
 * Die Angaben einer Beleg-Gutschrift für das Formular, auch für Einträge aus der Zeit vor der Kunden- und
 * Anschriftsvorbelegung (#2584): Fehlt der Kunde, wird er über den Absendernamen (den Aussteller) gesucht; der Name steht
 * dann am Feld, damit „Neuen Kunden anlegen“ ihn vorträgt.
 */
export async function angabenFuerAusBeleg(row: OutgoingRow): Promise<Record<string, unknown> | null> {
  if (row.herkunft !== "beleg") return row.angaben;
  const angaben = { ...(row.angaben ?? {}) };
  const name = typeof angaben.buyerName === "string" && angaben.buyerName.trim() !== "" ? angaben.buyerName : row.sender;
  if (!angaben.buyerName && name) angaben.buyerName = name;
  if (!angaben.contactId) {
    const id = await contactIdByName(name);
    if (id) angaben.contactId = id;
  }
  return angaben;
}

/**
 * Die Angaben, die das Formular vorbefüllen: Nummer, Datum, Kunde und Steuer aus der Auslesung, Beträge ohne Vorzeichen.
 * `kontaktId` ist der zum Ausstellernamen passende Kontakt (der am Beleg gewählte geht vor), `kunde` seine Anschrift aus
 * der Auslesung für den Dialog „Neuen Kunden anlegen“.
 */
function angabenAusBeleg(
  doc: Pick<Document, "invoiceNumber" | "documentDate" | "dueDate" | "supplierContactId" | "supplierName" | "serviceFrom" | "serviceTo">,
  amounts: { taxRate: number; net: number; tax: number }[],
  gefunden: string | null,
  kunde: SupplierSuggestion["contact"],
): Record<string, unknown> {
  const taxes = amounts
    .filter((a) => RATES.has(a.taxRate) && Math.abs(a.net) > 0)
    .map((a) => ({ rate: a.taxRate, net: Math.abs(a.net), tax: Math.abs(a.tax) }));
  const dueDate = doc.dueDate ?? doc.documentDate;
  const contactId = doc.supplierContactId ?? gefunden;
  const aussteller = kunde.name ?? doc.supplierName.trim();
  return {
    ...(doc.invoiceNumber.trim() ? { number: doc.invoiceNumber.trim() } : {}),
    ...(doc.documentDate ? { issueDate: doc.documentDate } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(contactId ? { contactId } : {}),
    ...(aussteller ? { buyerName: aussteller } : {}),
    ...(Object.keys(kunde).length > 0 ? { buyerContact: kunde } : {}),
    ...(doc.serviceFrom ? { serviceFrom: doc.serviceFrom } : {}),
    ...(doc.serviceTo ? { serviceTo: doc.serviceTo } : {}),
    ...(taxes.length > 0 ? { taxes } : {}),
    art: "gutschrift",
  };
}
