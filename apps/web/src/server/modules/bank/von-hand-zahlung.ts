import { type Cents, isValidIban, abweichenderEmpfaenger } from "@haben/core";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db/index.ts";
import { today } from "../../today.ts";
import { listInvoices } from "../rechnungen/index.ts";
import { BankError } from "./bank-error.ts";
import { transferCandidates } from "./sepa-transfers.ts";

/*
 * „Zahlung von Hand eintragen“ an Rechnung und Beleg (#1867): Vorbelegung des Dialogs aus dem offenen Posten und das Ziel,
 * dem der neue Umsatz beim Eintragen gleich zugeordnet wird (wie die Barzahlung in der Kasse). Nur Posten in Euro, die über
 * das Konto offen sind: eine festgeschriebene, nicht stornierte Rechnung mit offenem Betrag oder ein gebuchter Beleg „Über
 * das Geschäftskonto“ mit offenem Betrag. Skonto, Aufteilen und Erstattungen bleiben beim Bankabgleich.
 */

export const zahlungsZielSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("invoice"), invoiceId: z.uuid() }),
  z.object({ kind: z.literal("document"), documentId: z.uuid() }),
]);

export type ZahlungsZiel = z.infer<typeof zahlungsZielSchema>;

export interface VonHandVorlage {
  ziel: ZahlungsZiel;
  /** Für den Titel des Dialogs, etwa „Rechnung 2026-001“ */
  titel: string;
  /** Offener Betrag mit dem Vorzeichen auf dem Konto: Eingang positiv, Ausgang negativ */
  amount: Cents;
  counterpartyName: string;
  counterpartyIban: string;
  purpose: string;
}

/** Kontakt und E-Rechnung prüfen die IBAN nur nach der Form; vorbelegt wird sie nur, wenn sie sich auch eintragen lässt */
function nurGueltig(iban: string | null | undefined): string {
  return iban && isValidIban(iban) ? iban : "";
}

async function rechnungVorlage(invoiceId: string): Promise<VonHandVorlage | null> {
  const [row] = await listInvoices(today(), invoiceId);
  if (row?.status !== "final" || row.kind === "storno" || row.listStatus === "storniert" || row.open <= 0) return null;
  const [rechnung] = await db
    .select({ currency: schema.invoices.currency, iban: schema.contacts.iban })
    .from(schema.invoices)
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.invoices.contactId))
    .where(eq(schema.invoices.id, invoiceId));
  if (rechnung?.currency !== "EUR") return null;
  return {
    ziel: { kind: "invoice", invoiceId },
    titel: `Rechnung ${row.number}`,
    amount: row.open,
    counterpartyName: abweichenderEmpfaenger(row.buyerName || row.contactName || "", row.recipientName) ?? (row.buyerName || row.contactName || ""),
    counterpartyIban: nurGueltig(rechnung.iban),
    purpose: row.number ?? "",
  };
}

async function belegVorlage(documentId: string): Promise<VonHandVorlage | null> {
  // Dieselben offenen Belege wie bei der Überweisung (gebucht, über die Bank, nicht storniert, offen), dazu nur Euro
  const [c] = await transferCandidates([documentId]);
  if (!c) return null;
  const [beleg] = await db.select({ currency: schema.documents.currency }).from(schema.documents).where(eq(schema.documents.id, documentId));
  if (beleg?.currency !== "EUR") return null;
  return {
    ziel: { kind: "document", documentId },
    titel: c.invoiceNumber ? `Beleg ${c.invoiceNumber}` : "Beleg",
    amount: -c.open,
    counterpartyName: c.supplierName,
    counterpartyIban: nurGueltig(c.iban),
    purpose: c.invoiceNumber,
  };
}

/** Vorbelegung für „Zahlung von Hand eintragen“; null, wenn der Posten nicht über das Konto offen ist */
export function vonHandVorlage(ziel: ZahlungsZiel): Promise<VonHandVorlage | null> {
  return ziel.kind === "invoice" ? rechnungVorlage(ziel.invoiceId) : belegVorlage(ziel.documentId);
}

/**
 * Prüft vor dem Eintragen, ob sich der Umsatz dem Ziel zuordnen lässt: Posten offen, Richtung passend. Den offenen Betrag
 * prüft die Zuordnung danach in derselben Transaktion noch einmal, unter Sperre.
 */
export async function zielPruefen(ziel: ZahlungsZiel, amount: Cents): Promise<void> {
  const vorlage = await vonHandVorlage(ziel);
  if (!vorlage) {
    throw new BankError(ziel.kind === "invoice" ? "Die Rechnung ist nicht über das Konto offen." : "Der Beleg ist nicht über das Geschäftskonto offen.");
  }
  if (Math.sign(amount) !== Math.sign(vorlage.amount)) {
    throw new BankError(ziel.kind === "invoice" ? "Eine Zahlung auf die Rechnung ist ein Eingang." : "Die Zahlung eines Belegs ist ein Ausgang.");
  }
}
