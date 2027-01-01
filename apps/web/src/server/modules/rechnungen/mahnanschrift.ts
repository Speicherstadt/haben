import { kontaktwege, splitEmails } from "@haben/core";
import { type Buyer, type Empfaenger, isPrintable, LAENDERCODES } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { mitKontaktanschrift } from "./invoice-document.ts";
import { InvoiceError } from "./invoice-error.ts";
import type { Invoice } from "./invoices.ts";
import { adresseVomBeleg, empfaengerMitQuelle } from "./mail-empfaenger.ts";
import { gespeicherterEmpfaenger, type EmpfaengerBeleg } from "./sammelkontakt-empfaenger.ts";

/** Für einen Brief braucht auch ein Kleinbetrag eine vollständige Anschrift. */
function anschriftFehlt(e: Empfaenger | undefined, land: string): string | null {
  if (!e?.name.trim()) return "Auf der Rechnung am Sammelkontakt fehlt der Name des Empfängers. Schreib dem Kunden von Hand.";
  if (!e.strasse?.trim() || !e.plz?.trim() || !e.ort?.trim())
    return "Auf der Rechnung am Sammelkontakt fehlt die vollständige Anschrift des Empfängers. Haben braucht Straße, Postleitzahl und Ort. Erstelle das Schreiben im Shop oder von Hand.";
  if (!LAENDERCODES.has(land)) return "Der Ländercode des Empfängers ist ungültig. Schreib dem Kunden von Hand.";
  if (![e.name, e.strasse, e.adresszusatz, e.plz, e.ort].every((wert) => isPrintable(wert ?? "")))
    return "Name oder Anschrift des Empfängers enthalten Zeichen, die Haben nicht drucken kann. Schreib dem Kunden von Hand.";
  return null;
}

type Briefkontakt = Parameters<typeof kontaktwege>[0] & { isSammelkontakt: boolean };

/** Nur bei einem Sammelkontakt ins alte XML sehen. Ein versiegelter Empfänger bleibt auch nach einer Änderung am Kontakt maßgeblich. */
function hinterSammelkontakt(beleg: EmpfaengerBeleg, kontakt?: Briefkontakt, to?: string) {
  if (!kontakt?.isSammelkontakt && !beleg.buyer?.empfaenger) return null;
  const empfaenger = gespeicherterEmpfaenger(beleg);
  const postfaecher = kontaktwege(kontakt ?? {})
    .filter((weg) => weg.art === "email")
    .map((weg) => weg.wert);
  const adressen = [...postfaecher, beleg.buyer?.email, beleg.buyer?.kontaktEmail].flatMap(splitEmails).map((adresse) => adresse.toLowerCase());
  const amKontakt = (adresse: string) => adressen.includes(adresse.toLowerCase());
  if (splitEmails(to).some(amKontakt)) throw new InvoiceError("Gib die E-Mail-Adresse des Empfängers ein. An den Sammelkontakt geht das Schreiben nicht.");
  const email = empfaenger ? adresseVomBeleg({ empfaenger }) : "";
  const land = (empfaenger?.land || beleg.buyer?.land || "").toUpperCase();
  return { empfaenger, land, email: amKontakt(email) ? "" : email, problem: anschriftFehlt(empfaenger, land) };
}

/** Zahlungserinnerung, Mahnung und Ratenbrief gehen an dieselbe Person (#4485), ohne Anrede oder Ansprechpartner des Sammelkontakts. */
type BriefBeleg = EmpfaengerBeleg & Pick<Invoice, "contactId">;

async function briefziel(q: Db | Tx, beleg: BriefBeleg, to?: string): Promise<{ buyer: Buyer; problem: null } | { buyer: null; problem: string }> {
  const { buyer, contactId } = beleg;
  if (!buyer) throw new InvoiceError("Rechnung nicht gefunden.");
  const [kontakt] = contactId ? await q.select().from(schema.contacts).where(eq(schema.contacts.id, contactId)) : [];
  const ziel = hinterSammelkontakt(beleg, kontakt, to);
  if (!ziel) return { buyer: mitKontaktanschrift(buyer, kontakt), problem: null };
  if (ziel.problem) return { buyer: null, problem: ziel.problem };
  const empfaenger = ziel.empfaenger!;
  const { name, strasse, plz, ort, adresszusatz } = empfaenger;
  const { email } = ziel;
  return {
    problem: null,
    buyer: {
      name,
      strasse: strasse!,
      plz: plz!,
      ort: ort!,
      land: ziel.land,
      ...(adresszusatz ? { adresszusatz } : {}),
      ...(buyer.kundennummer ? { kundennummer: buyer.kundennummer } : {}),
      ...(email ? { email } : {}),
      empfaenger,
    },
  };
}

/** Beim Öffnen der Seite den Grund zeigen, beim Erstellen und Senden erneut prüfen. */
export async function mahnziel(invoiceId: string) {
  const { buyer, contactId, xml, externalSource, lexofficeVoucherId, id } = schema.invoices;
  const [beleg] = await db.select({ buyer, contactId, xml, externalSource, lexofficeVoucherId }).from(schema.invoices).where(eq(id, invoiceId));
  if (!beleg) throw new InvoiceError("Rechnung nicht gefunden.");
  return briefziel(db, beleg);
}

export async function mahnanschrift(q: Db | Tx, beleg: BriefBeleg, to?: string): Promise<Buyer> {
  const ziel = await briefziel(q, beleg, to);
  if (!ziel.buyer) throw new InvoiceError(ziel.problem);
  return ziel.buyer;
}

/** Der aufgelöste Käufer trägt am Sammelkontakt nur die geprüfte Adresse des Empfängers. */
export function mahnMail(beleg: { buyer: Buyer; contactId: string | null }) {
  return empfaengerMitQuelle(beleg.buyer.empfaenger ? { buyer: beleg.buyer, contactId: null } : beleg, "mahnung");
}

/** Der frühere Versand bleibt Voraussetzung der Freigabe. Am Sammelkontakt ist er nie die Quelle der Adresse. */
export function erinnerungsAdresse(beleg: EmpfaengerBeleg, kontakt: Briefkontakt, gesendetAn: string | null) {
  const ziel = hinterSammelkontakt(beleg, kontakt);
  if (!ziel) return { empfaenger: gesendetAn, empfaengerName: null, problem: null };
  const to = ziel.email;
  const problem = ziel.problem ?? (to ? null : "Die E-Mail-Adresse des Empfängers fehlt auf der Rechnung. Mahne sie von Hand.");
  return { empfaenger: gesendetAn ? to : null, empfaengerName: ziel.empfaenger?.name ?? null, problem };
}
