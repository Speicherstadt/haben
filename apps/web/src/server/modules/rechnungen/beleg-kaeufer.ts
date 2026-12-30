import { effectiveCustomerNumber, usesCustomerNumber } from "@haben/core";
import { type Buyer, type Empfaenger, kaeuferAusEmpfaenger } from "@haben/dokumente";
import { and, eq } from "drizzle-orm";
import { land } from "../../../lib/land.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { ansprechpartnerSnapshot, type Company, type Contact, contactPersonProblem, getContact } from "../stammdaten/index.ts";
import { buyerFrom } from "./invoice-document.ts";
import type { Invoice } from "./invoices.ts";
import { empfaengerAusXml, istUebernommen } from "./sammelkontakt-empfaenger.ts";
import { nachfolgeFormat } from "./fremdrechnung-original.ts";
import { normalReplacementId } from "./invoice-replacement.ts";

/*
 * Käufer eines Rechnungsbelegs, gemeinsam für Vorschau, Entwurf als PDF, Prüfung und Festschreiben (#4048): Storno und
 * Korrektur gehen an den festgeschriebenen Käufer des Originals samt Ansprechpartner und Anrede, sonst gilt der Kontakt
 * von heute. Am Sammelkontakt kommt der Empfänger des Vorgängers dazu (#4486).
 */

/** Was vom Vorgänger zählt: der Rechnung, die der Beleg storniert, korrigiert oder ersetzt */
type Vorgaenger = Pick<Invoice, "id" | "buyer">;

interface Kaeuferangaben {
  /** Rechnung, die der Beleg storniert oder korrigiert */
  original: Vorgaenger | null | undefined;
  /** Rechnung, die eine Ersatzrechnung ersetzt; von ihr zählt nur der Empfänger */
  ersetzt?: Vorgaenger | null | undefined;
  contact: Contact;
  contactPersonId: string | null;
}

/**
 * {KUNDENNR} im gemeinsamen Kreis nimmt die Kundennummer des Originals, solange sie taugt, sonst die heutige des Kontakts;
 * im Kundenkreis gehört die Nummer zum Kreis und trägt immer die heutige des Kontakts (#1426).
 */
export async function belegKaeufer(
  q: Db | Tx,
  { invoiceNumberFormat, invoiceCounterPerCustomer }: Pick<Company, "invoiceNumberFormat" | "invoiceCounterPerCustomer">,
  { original, ersetzt, contact, contactPersonId }: Kaeuferangaben,
): Promise<Buyer> {
  const stand = original?.buyer ?? buyerFrom(contact, await ansprechpartnerSnapshot(q, contactPersonId));
  const vorgaenger = original ?? ersetzt;
  const empfaenger = vorgaenger ? await empfaengerDesVorgaengers(q, vorgaenger, contact) : undefined;
  const buyer = empfaenger ? { ...stand, empfaenger } : stand;
  if (!usesCustomerNumber(invoiceNumberFormat)) return buyer;
  const kundennummer = invoiceCounterPerCustomer ? contact.kundennummer : effectiveCustomerNumber(original?.buyer, contact);
  return kundennummer && kundennummer !== buyer.kundennummer ? { ...buyer, kundennummer } : buyer;
}

/** Der Vorgänger und was er selbst korrigiert oder ersetzt, bis zur ersten Rechnung */
async function vorgaengerKette(q: Db | Tx, id: string): Promise<Invoice[]> {
  const [beleg] = await q.select().from(schema.invoices).where(eq(schema.invoices.id, id));
  if (!beleg) return [];
  const davor = beleg.correctsId ?? beleg.replacesInvoiceId;
  return [beleg, ...(davor ? await vorgaengerKette(q, davor) : [])];
}

/** Empfänger aus dem Käuferstand, vor #4484 aus der gespeicherten E-Rechnung; die festgeschriebene Zeile bleibt, wie sie ist */
function gespeicherterEmpfaenger(beleg: Invoice): Empfaenger | undefined {
  return beleg.buyer?.empfaenger ?? (istUebernommen(beleg) && beleg.xml ? empfaengerAusXml(beleg.xml) : undefined);
}

/** Empfänger des Vorgängers; ohne eigenen führt eine Korrektur oder Ersatzrechnung zu ihrer Rechnung zurück */
async function empfaengerDesVorgaengers(q: Db | Tx, { id, buyer }: Vorgaenger, contact: Contact): Promise<Empfaenger | undefined> {
  if (buyer?.empfaenger) return buyer.empfaenger;
  if (!contact.isSammelkontakt) return undefined;
  return (await vorgaengerKette(q, id)).map(gespeicherterEmpfaenger).find(Boolean);
}

/**
 * Was Storno, Korrektur oder Ersatzrechnung zu `beleg` als Käufer nennen: bei einem Entwurf für ihn selbst, bei einer
 * festgeschriebenen Rechnung für ihr Storno. `kaeufer` steht, wenn der Beleg den Empfänger nennt; `fehlt`, wenn er
 * stattdessen den Sammelkontakt nennt. Eine neue Rechnung hat keinen Vorgänger.
 */
export async function nachfolgeKaeufer(beleg: Invoice, q: Db | Tx = db): Promise<{ kaeufer: Buyer | null; fehlt: boolean }> {
  const ohne = { kaeufer: null, fehlt: false };
  const vorgaengerId = beleg.status === "final" ? beleg.id : (beleg.correctsId ?? normalReplacementId(beleg));
  if (!vorgaengerId || !beleg.contactId) return ohne;
  const [vorgaenger] = await q.select().from(schema.invoices).where(eq(schema.invoices.id, vorgaengerId));
  const [contact] = await q.select().from(schema.contacts).where(eq(schema.contacts.id, beleg.contactId));
  if (!vorgaenger || !contact) return ohne;
  const empfaenger = await empfaengerDesVorgaengers(q, vorgaenger, contact);
  // Ohne Empfänger zählt nur, was auf einer Übernahme beruht: Eine Rechnung aus Haben meint den Sammelkontakt selbst
  if (!empfaenger) return { kaeufer: null, fehlt: contact.isSammelkontakt && (await vorgaengerKette(q, vorgaenger.id)).some(istUebernommen) };
  const format = beleg.status === "final" ? await nachfolgeFormat(q, beleg) : beleg.format;
  const stand = { ...(vorgaenger.buyer ?? buyerFrom(contact)), empfaenger };
  const kaeufer = kaeuferAusEmpfaenger(stand, { ...beleg, format }, land.inland);
  return { kaeufer, fehlt: !kaeufer };
}

/** Ob vor dem Stornieren oder Festschreiben der Hinweis fällig ist, dass der Beleg den Sammelkontakt statt des Empfängers nennt */
export async function empfaengerFehlt(beleg: Invoice, q: Db | Tx = db): Promise<boolean> {
  return (await nachfolgeKaeufer(beleg, q)).fehlt;
}

/**
 * Käufer für die Vorschau aus dem Formular. Den Käufer des Originals gibt es nur über den gespeicherten Entwurf der
 * Korrektur, den auch „vertrieb“ (#607) öffnen darf, nie über die Kennung einer festgeschriebenen Rechnung.
 */
export async function vorschauKaeufer(
  company: Company,
  { contactId, contactPersonId, draftId }: { contactId: string | null; contactPersonId: string | null; draftId?: string | undefined },
  nurKunden: boolean,
): Promise<Buyer> {
  const contact = contactId ? (await getContact(contactId))?.contact : undefined;
  // „vertrieb“ (#607) sieht von den Kontakten nur Kunden
  if (!contact || (nurKunden && !contact.isCustomer)) return { name: "[Kunde wählen]", strasse: "", plz: "", ort: "", land: land.inland };
  // Ansprechpartner wie im späteren PDF: nur eine Person dieses Kunden, sonst keine Zeile
  const person = (await contactPersonProblem(db, contact.id, contactPersonId, contactPersonId)) === null ? contactPersonId : null;
  const vorgaenger = draftId ? await vorgaengerZumEntwurf(draftId) : {};
  return belegKaeufer(db, company, { original: vorgaenger.original, ersetzt: vorgaenger.ersetzt, contact, contactPersonId: person });
}

async function vorgaengerZumEntwurf(draftId: string): Promise<{ original?: Vorgaenger; ersetzt?: Vorgaenger }> {
  const { invoices } = schema;
  const [entwurf] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, draftId), eq(invoices.status, "draft")));
  if (!entwurf) return {};
  const ids = [entwurf.correctsId, normalReplacementId(entwurf)];
  const [original, ersetzt] = await Promise.all(ids.map(async (id) => (id ? (await db.select().from(invoices).where(eq(invoices.id, id)))[0] : undefined)));
  return { ...(original ? { original } : {}), ...(ersetzt ? { ersetzt } : {}) };
}
