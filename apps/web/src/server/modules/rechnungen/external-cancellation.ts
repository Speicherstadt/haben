import { and, eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { isUniqueViolation } from "../../errors.ts";
import { prepareCostCenterCodes } from "../kostenstellen/index.ts";
import { abgelehnt, rechnungDerQuelle, type Ablehnung } from "./external-source.ts";
import { cancelInvoice, finalOriginal, insertCorrectionDraft, type CorrectionChange } from "./invoice-cancellation.ts";
import { InvoiceError } from "./invoice-error.ts";
import { finalizeDraft } from "./invoice-finalize.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";
import { circleContact, circleFor, countsPerCustomer, lockNumbering } from "./number-counter.ts";
import { lockQuotes, quotesTouching } from "./quote-billing.ts";
import type { UmsatzStand } from "./umsatzgrenze.ts";

/*
 * Storno und Rechnungskorrektur über die REST-API (#3562) für Rechnungen der Quelle des Tokens. Derselbe Weg wie von Hand:
 * cancelInvoice für das Storno, für die Korrektur der Entwurf wie unter „Korrigieren“ und finalizeDraft, beides mit
 * Nummer, PDF, Buchung und Webhook. Wiederholbar: Das Storno gibt es je Rechnung nur einmal, die Korrektur trägt die
 * Kennung des Dienstes als externe Referenz (invoices_external_ref).
 */

type Ergebnis = { ok: true; invoice: Invoice; created: boolean } | Ablehnung;

async function festgeschriebenesStorno(id: string): Promise<Invoice | undefined> {
  const [storno] = await db
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.correctsId, id), eq(schema.invoices.kind, "storno"), eq(schema.invoices.status, "final")));
  return storno;
}

/** Storniert die Rechnung wie von Hand; war sie schon storniert, kommt das vorhandene Storno zurück */
export async function cancelExternalInvoice(actor: string, id: string, { source, today }: { source: string; today: string }): Promise<Ergebnis> {
  const checked = await rechnungDerQuelle(id, source, "stornieren");
  if (!checked.ok) return checked;
  const before = await festgeschriebenesStorno(id);
  if (before) return { ok: true, invoice: before, created: false };
  try {
    return { ok: true, invoice: await cancelInvoice(actor, id, today), created: true };
  } catch (error) {
    // Ein gleichzeitiger Aufruf hat gewonnen: Unter der Sperre des Originals sieht dieser dessen Storno
    const after = await festgeschriebenesStorno(id);
    if (after) return { ok: true, invoice: after, created: false };
    throw error;
  }
}

export interface ExternalCorrectionInput {
  source: string;
  today: string;
  externalId: string;
  /** Positionen des Originals (ohne Angabe alle), je auf Wunsch mit kleinerer Menge oder kleinerem Einzelpreis */
  lines?: ({ position: number } & CorrectionChange)[];
  note?: string;
  umsatzStand: UmsatzStand;
}

/** Was unter der Kennung schon steht: diese Korrektur der Rechnung, oder ein anderer Beleg (Konflikt) */
async function vorhandeneKorrektur(q: Db | Tx, id: string, reference: { externalSource: string; externalId: string }): Promise<Ergebnis | null> {
  const [existing] = await q
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.externalSource, reference.externalSource), eq(schema.invoices.externalId, reference.externalId)));
  if (!existing) return null;
  if (existing.kind === "korrektur" && existing.correctsId === id && existing.status === "final") return { ok: true, invoice: existing, created: false };
  const beleg = existing.number ? `der Beleg ${existing.number}` : "ein Entwurf";
  return abgelehnt("conflict", `Die Kennung „${reference.externalId}“ der Quelle „${reference.externalSource}“ trägt schon ${beleg}.`);
}

/** Auswahl und Abweichungen aus den Positionsnummern des Originals; eine Abweichung neben einem festen Rabatt geht nur in Haben */
function auswahl(invoice: Invoice, lines: InvoiceLine[], wanted: ExternalCorrectionInput["lines"]) {
  if (!wanted) return { selection: undefined, changes: new Map<string, CorrectionChange>() };
  const services = lines.filter((line) => !line.deductionOf);
  const changes = new Map<string, CorrectionChange>();
  const lineIds = wanted.map(({ position, ...change }) => {
    const line = services.find((l) => l.position === position);
    if (!line) throw new InvoiceError(`Position ${position} gibt es in dieser Rechnung nicht.`);
    if (change.quantity === undefined && change.unitPrice === undefined) return line.id;
    if (invoice.discountAmount !== null || line.discountAmount !== null) {
      throw new InvoiceError(`Position ${position} hat einen festen Rabatt; eine geänderte Menge oder einen anderen Preis korrigierst du in Haben.`);
    }
    changes.set(line.id, change);
    return line.id;
  });
  return { selection: { kind: "positionen" as const, lineIds }, changes };
}

/**
 * Korrekturentwurf und Festschreiben in einer Transaktion: Spricht etwas dagegen, bleibt nichts zurück. Sperren wie beim
 * Storno (cancelInvoice): Angebote, Original, Nummernkreis und Kostenstellen vor dem ersten Audit-Eintrag.
 */
async function korrekturFestschreiben(tx: Tx, id: string, input: ExternalCorrectionInput): Promise<Ergebnis> {
  const reference = { externalSource: input.source, externalId: input.externalId };
  await lockQuotes(tx, await quotesTouching(tx, [id]));
  const original = await finalOriginal(tx, id);
  const known = await vorhandeneKorrektur(tx, id, reference);
  if (known) return known;
  const circle = await circleFor(tx, "rechnung", input.today);
  await lockNumbering(tx, "rechnung", circle, circleContact(await countsPerCustomer(tx, "rechnung"), original.invoice.contactId!));
  await prepareCostCenterCodes(tx, original.lines);
  const { selection, changes } = auswahl(original.invoice, original.lines, input.lines);
  const draft = await insertCorrectionDraft(tx, original, input.today, selection, { reference, note: input.note, changes });
  return { ok: true, invoice: await finalizeDraft(tx, draft.id, input.umsatzStand), created: true };
}

/** Schreibt eine Rechnungskorrektur fest; dieselbe Kennung noch einmal liefert die vorhandene Korrektur */
export async function correctExternalInvoice(actor: string, id: string, input: ExternalCorrectionInput): Promise<Ergebnis> {
  const checked = await rechnungDerQuelle(id, input.source, "korrigieren");
  if (!checked.ok) return checked;
  const reference = { externalSource: input.source, externalId: input.externalId };
  const known = await vorhandeneKorrektur(db, id, reference);
  if (known) return known;
  try {
    return await withActor(actor, (tx) => korrekturFestschreiben(tx, id, input));
  } catch (error) {
    // Gleichzeitig mit derselben Kennung angelegt: die andere Anfrage hat gewonnen
    if (!isUniqueViolation(error, "invoices_external_ref")) throw error;
    const winner = await vorhandeneKorrektur(db, id, reference);
    if (!winner) throw error;
    return winner;
  }
}
