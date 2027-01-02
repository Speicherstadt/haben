import { empfaengerFuerBeleg, empfaengerStufe, joinEmails, KOMMUNIKATION_ZWECKE, kontaktwege, MAX_EMAIL_RECIPIENTS, type Versandart } from "@haben/core";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Buyer } from "@haben/dokumente";
import { db, schema } from "../../db/index.ts";
import type { Invoice } from "./invoices.ts";
import { kaeuferLautBeleg } from "./sammelkontakt-empfaenger.ts";

/** Empfänger des Versands an den Kunden (#912): Kontaktwege, Ansprechpartner und Adresse auf dem Beleg */

/** Adresse des Ansprechpartners am Beleg (#424) */
export function ansprechpartnerEmailOf(buyer: unknown): string {
  return (buyer as { ansprechpartner?: { email?: string } } | null)?.ansprechpartner?.email?.trim() ?? "";
}

/** Empfänger und woher er kommt, damit der Versanddialog die Quelle nennen kann */
export interface Empfaenger {
  /** eine oder mehrere Adressen, durch Komma getrennt; leer, wenn keine da ist */
  to: string;
  /** etwa „aus dem Kontakt (E-Rechnung)“ oder „vom Beleg“; leer, wenn keine Adresse da ist */
  quelle: string;
}

/**
 * Empfänger beim Kunden nach Versandart (#912): die erste Stufe der Kontaktwege, zu der Adressen da sind; die
 * allgemeineren bekommen dann nichts. Bei Angebot und Auftragsbestätigung geht die Mail zuerst an den Ansprechpartner am Beleg. Ohne Kontakt
 * oder ohne passende Adresse gilt die Adresse auf dem Beleg.
 */
export async function empfaengerMitQuelle(invoice: { buyer: unknown; contactId: string | null }, versand: Versandart = "rechnung"): Promise<Empfaenger> {
  const fromInvoice = (invoice.buyer as { email?: string } | null)?.email?.trim() ?? "";
  if (versand === "angebot" && ansprechpartnerEmailOf(invoice.buyer))
    return { to: ansprechpartnerEmailOf(invoice.buyer), quelle: "vom Ansprechpartner am Beleg" };
  if (!invoice.contactId) return { to: fromInvoice, quelle: fromInvoice ? "vom Beleg" : "" };
  const [contact] = await db
    .select({ kommunikation: schema.contacts.kommunikation, email: schema.contacts.email, telefon: schema.contacts.telefon })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, invoice.contactId));
  const liste = kontaktwege(contact ?? {});
  const stufe = empfaengerStufe(liste, versand);
  const { adressen } = empfaengerFuerBeleg(liste, versand, fromInvoice);
  if (adressen.length === 0) return { to: "", quelle: "" };
  const ziel = stufe ? KOMMUNIKATION_ZWECKE.email[stufe.zweck as keyof typeof KOMMUNIKATION_ZWECKE.email] : null;
  return { to: joinEmails(adressen.slice(0, MAX_EMAIL_RECIPIENTS)), quelle: ziel ? `aus dem Kontakt (${ziel})` : "vom Beleg" };
}

/** Nur die Empfängeradressen, für Aufrufe, die keine Quelle brauchen */
export async function customerEmail(invoice: { buyer: unknown; contactId: string | null }, versand: Versandart = "rechnung"): Promise<string> {
  return (await empfaengerMitQuelle(invoice, versand)).to;
}

/**
 * Die eine Adresse des Empfängers auf dem Beleg, sonst leer. BT-49 und BT-58 nennen eine Adresse; wer bestellt, darf über
 * eine Liste darin nicht weitere Postfächer anschreiben lassen.
 */
export function adresseVomBeleg(kaeufer: Pick<Buyer, "empfaenger">): string {
  const email = kaeufer.empfaenger?.email?.trim() ?? "";
  return z.email().safeParse(email).success ? email : "";
}

/**
 * Empfänger einer Rechnung. Nennt sie den Empfänger hinter einem Sammelkontakt (#4486), geht die Mail nur an dessen
 * Adresse vom Beleg, nie an die des Sammelkontakts.
 */
export async function rechnungsEmpfaenger(rechnung: Invoice): Promise<Empfaenger> {
  const kaeufer = kaeuferLautBeleg(rechnung);
  if (!kaeufer) return empfaengerMitQuelle(rechnung);
  const to = adresseVomBeleg(kaeufer);
  return { to, quelle: to ? "vom Beleg" : "" };
}
