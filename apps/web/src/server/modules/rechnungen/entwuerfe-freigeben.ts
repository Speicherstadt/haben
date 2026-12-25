import { issueDateBeforeLastFinalized } from "@haben/core";
import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db, schema, type Tx } from "../../db/index.ts";
import { reportInternalError, userMessage } from "../../errors.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { cancelledIds } from "./cancelled-invoices.ts";
import { withDraftVersion } from "./draft-version.ts";
import { finalizeChecked, mailProblem, sendOnce, type Versand } from "./external-finalize.ts";
import { InvoiceError } from "./invoice-error.ts";
import { finalizeIssues } from "./invoice-finalize.ts";
import { invoiceTotalsById } from "./invoice-taxes.ts";
import { getInvoice, type Invoice } from "./invoices.ts";
import { lastFinalizedByCircle } from "./number-counter.ts";
import { pruefeNullsatz } from "./nullsatz.ts";
import { pruefeUmsatzgrenze, type UmsatzStand } from "./umsatzgrenze.ts";

/*
 * Entwürfe einer Quelle gemeinsam prüfen, festschreiben und versenden (#2638). Ein Lauf sind die Rechnungsentwürfe, die ein
 * Fremdsystem über die REST-API mit derselben Quelle (externalSource) und demselben Rechnungsdatum angelegt hat, etwa die
 * Abos eines Monats. Festgeschrieben, gebucht und versendet wird über dieselben Funktionen wie einzeln (finalizeInvoice,
 * sendOnce); hier steht nur, was in den Lauf gehört und was von Hand bleibt.
 *
 * Prüfen schreibt nichts und liefert zu jedem Entwurf den Stand (draft-version.ts). Freigegeben wird genau dieser Stand:
 * Hat jemand den Entwurf danach geändert, bleibt er Entwurf. Jeder Entwurf hat seine eigene Transaktion; scheitert einer,
 * gehen die übrigen weiter. Wer dieselben Entwürfe noch einmal schickt, etwa nach einer abgerissenen Verbindung, bekommt
 * die schon festgeschriebenen mit ihrer Nummer zurück, ohne zweite Nummer und ohne zweite Mail.
 */

export type Lauf = { quelle: string; datum: string };

const NICHT_IM_LAUF = "Gehört nicht mehr zu diesem Lauf.";
const GEAENDERT = "Der Entwurf wurde seit der Prüfung geändert. Prüfe den Lauf noch einmal.";

const { invoices, contacts, mailLog } = schema;

/** Rechnungen aus der REST-API; mit FREMDSYSTEM stehen dort festgeschriebene und versendete, für die hier nichts zu tun ist */
const ausQuelle = and(eq(invoices.kind, "rechnung"), isNotNull(invoices.externalSource), ne(invoices.externalSource, schema.FREMDSYSTEM));
const imLauf = ({ quelle, datum }: Lauf) => and(ausQuelle, eq(invoices.externalSource, quelle), eq(invoices.issueDate, datum));

const mailVersuch = (ok: boolean) =>
  sql`exists (select 1 from ${mailLog} where ${mailLog.invoiceId} = ${invoices.id} and ${mailLog.kind} = 'rechnung' and ${mailLog.ok} = ${ok})`;
const ohneMail = sql`${invoices.status} = 'final' and not ${mailVersuch(true)} and ${invoices.id} not in (${cancelledIds})`;

/** Läufe mit offenen Entwürfen oder gescheiterten E-Mails, der jüngste zuerst */
export async function freigabeLaeufe(): Promise<(Lauf & { entwuerfe: number; fehlgeschlagen: number })[]> {
  const entwuerfe = sql<number>`(count(*) filter (where ${invoices.status} = 'draft'))::int`;
  const fehlgeschlagen = sql<number>`(count(*) filter (where ${ohneMail} and ${mailVersuch(false)}))::int`;
  return db
    .select({ quelle: sql<string>`${invoices.externalSource}`, datum: invoices.issueDate, entwuerfe, fehlgeschlagen })
    .from(invoices)
    .where(ausQuelle)
    .groupBy(invoices.externalSource, invoices.issueDate)
    .having(sql`${entwuerfe} > 0 or ${fehlgeschlagen} > 0`)
    .orderBy(desc(invoices.issueDate), asc(invoices.externalSource));
}

/** Schon festgeschriebene Rechnung mit späterem Datum im selben Nummernkreis, für die Rückfrage wie im Editor (#713) */
async function spaeterFestgeschrieben(datum: string, kunden: readonly (string | null)[]) {
  const [company, letzte] = await Promise.all([loadCompany(db), lastFinalizedByCircle()]);
  const kreise = company.invoiceCounterPerCustomer ? kunden : [null];
  return kreise.map((kunde) => issueDateBeforeLastFinalized(letzte, company.invoiceCounterRunning, datum, kunde)).find((r) => r !== null) ?? null;
}

/** Die Entwürfe eines Laufs und die festgeschriebenen Rechnungen, die noch nicht per E-Mail gegangen sind */
export async function freigabeLauf(lauf: Lauf) {
  const kunde = sql<string>`coalesce(${invoices.buyer} ->> 'name', ${contacts.name}, '')`;
  const kennung = sql<string>`${invoices.externalId}`;
  // Kennungen wie 9 und 10 der Reihe nach, sonst nach dem Alphabet
  const reihenfolge = [asc(kunde), sql`length(${invoices.externalId})`, asc(invoices.externalId), asc(invoices.id)];
  const [entwuerfe, offen] = await Promise.all([
    db
      .select({
        id: invoices.id,
        contactId: invoices.contactId,
        kunde,
        kennung,
        net: invoices.net,
        tax: invoices.tax,
        gross: invoices.gross,
        zahlungsart: invoices.paymentMethod,
      })
      .from(invoices)
      .leftJoin(contacts, eq(contacts.id, invoices.contactId))
      .where(and(imLauf(lauf), eq(invoices.status, "draft")))
      .orderBy(...reihenfolge),
    db
      .select({
        id: invoices.id,
        kunde,
        nummer: sql<string>`${invoices.number}`,
        fehler: sql<string | null>`(select ${mailLog.error} from ${mailLog} where ${mailLog.invoiceId} = ${invoices.id} and ${mailLog.kind} = 'rechnung'
          and not ${mailLog.ok} order by ${mailLog.createdAt} desc limit 1)`,
      })
      .from(invoices)
      .leftJoin(contacts, eq(contacts.id, invoices.contactId))
      .where(and(imLauf(lauf), ohneMail))
      .orderBy(asc(invoices.number)),
  ]);
  const spaeter = await spaeterFestgeschrieben(
    lauf.datum,
    entwuerfe.map((e) => e.contactId),
  );
  return { entwuerfe: entwuerfe.map(({ contactId: _, ...entwurf }) => entwurf), ohneMail: offen, spaeter };
}

const gehoertDazu = (invoice: Invoice, { quelle, datum }: Lauf) =>
  invoice.kind === "rechnung" && invoice.externalSource === quelle && quelle !== schema.FREMDSYSTEM && invoice.issueDate === datum;

/** Was beim Festschreiben von Hand noch etwas fragt oder verrechnet und deshalb nicht gemeinsam geht */
function nurEinzeln(invoice: Invoice): string | null {
  if (invoice.variant) return "Abschlags- und Schlussrechnungen schreibst du einzeln fest.";
  if (invoice.taxTreatment === "reverse_charge" || invoice.taxTreatment === "ig_lieferung") {
    return "Die USt-IdNr. des Kunden wird beim Festschreiben bestätigt. Schreibe diese Rechnung einzeln fest.";
  }
  return null;
}

/** Hinweise und Rückfragen des Festschreibens, ohne zu schreiben; null, wenn es ohne Rückfrage geht */
async function hinweise(tx: Tx, invoice: Invoice, umsatzStand: UmsatzStand): Promise<string | null> {
  const issues = await finalizeIssues(invoice.id, tx);
  if (issues.length > 0) return issues.join(", ");
  const totals = (await invoiceTotalsById([invoice.id], tx)).get(invoice.id)!;
  try {
    await pruefeNullsatz(tx, invoice, totals.taxes, undefined);
    await pruefeUmsatzgrenze(tx, invoice, totals.net, await loadCompany(tx), umsatzStand);
    return null;
  } catch (error) {
    if (error instanceof InvoiceError) return error.message;
    throw error;
  }
}

/** Ein geprüfter Entwurf: `grund` steht dem Festschreiben entgegen, `mailGrund` nur dem Versand */
export type Pruefung = { id: string; version: string; grund: string | null; mailGrund: string | null };

async function pruefeEntwurf(id: string, lauf: Lauf, umsatzStand: UmsatzStand): Promise<Pruefung> {
  const { version, result } = await withDraftVersion("rechnung", id, () =>
    db.transaction(
      async (tx) => {
        const invoice = (await getInvoice(id, tx))?.invoice;
        if (invoice?.status !== "draft" || !gehoertDazu(invoice, lauf)) return { invoice: null, grund: NICHT_IM_LAUF };
        return { invoice, grund: nurEinzeln(invoice) ?? (await hinweise(tx, invoice, umsatzStand)) };
      },
      { accessMode: "read only" },
    ),
  );
  return { id, version: version ?? "", grund: result.grund, mailGrund: result.invoice && (await mailProblem(result.invoice)) };
}

/** Prüft Entwürfe eines Laufs, ohne etwas zu schreiben. Der vereinnahmte Umsatz wird je Aufruf nur einmal gerechnet. */
export async function pruefeFreigabe(ids: readonly string[], lauf: Lauf, umsatzStand: UmsatzStand): Promise<Pruefung[]> {
  const stand: { wert?: ReturnType<UmsatzStand> } = {};
  const einmal: UmsatzStand = (...args) => (stand.wert ??= umsatzStand(...args));
  const ergebnis: Pruefung[] = [];
  for (const id of ids) ergebnis.push(await pruefeEntwurf(id, lauf, einmal));
  return ergebnis;
}

/** `nummer` steht, sobald die Rechnung festgeschrieben ist; `versand` nur, wenn sie per E-Mail gehen sollte */
export type Freigabe = { id: string; nummer: string | null; fehler: string | null; versand: Versand | null };

const abgelehnt = (id: string, fehler: string): Freigabe => ({ id, nummer: null, fehler, versand: null });

type FreigabeOptionen = Lauf & { senden: boolean; umsatzStand: UmsatzStand };

/** Schreibt einen Entwurf fest, wenn nichts dagegen spricht, sonst der Grund; ein schon festgeschriebener bleibt, wie er ist */
async function schreibeFest(actor: string, invoice: Invoice, version: string, { senden, umsatzStand }: FreigabeOptionen): Promise<string | null> {
  if (invoice.status !== "draft") return null;
  const grund = nurEinzeln(invoice) ?? (senden ? await mailProblem(invoice) : null);
  if (grund) return grund;
  return (await finalizeChecked(actor, invoice.id, umsatzStand, version)) === "geaendert" ? GEAENDERT : null;
}

async function gibFrei(actor: string, { id, version }: { id: string; version: string }, optionen: FreigabeOptionen): Promise<Freigabe> {
  const invoice = (await getInvoice(id))?.invoice;
  if (!invoice || !gehoertDazu(invoice, optionen)) return abgelehnt(id, NICHT_IM_LAUF);
  try {
    const grund = await schreibeFest(actor, invoice, version, optionen);
    if (grund) return abgelehnt(id, grund);
  } catch (error) {
    return abgelehnt(id, userMessage(error) ?? reportInternalError("Festschreiben bei der gemeinsamen Freigabe", error));
  }
  const nummer = (await getInvoice(id))?.invoice.number ?? null;
  return { id, nummer, fehler: null, versand: optionen.senden ? await sendOnce(actor, id) : null };
}

/** Schreibt die geprüften Entwürfe nacheinander fest und versendet sie auf Wunsch gleich danach */
export async function gibEntwuerfeFrei(actor: string, entwuerfe: readonly { id: string; version: string }[], optionen: FreigabeOptionen): Promise<Freigabe[]> {
  const ergebnis: Freigabe[] = [];
  for (const entwurf of entwuerfe) ergebnis.push(await gibFrei(actor, entwurf, optionen));
  return ergebnis;
}

/** Holt den Versand festgeschriebener Rechnungen des Laufs nach; was schon gegangen oder storniert ist, bleibt liegen */
export async function sendeFreigegebene(actor: string, ids: readonly string[], lauf: Lauf): Promise<Freigabe[]> {
  const ergebnis: Freigabe[] = [];
  for (const id of ids) {
    const invoice = (await getInvoice(id))?.invoice;
    if (!invoice || invoice.status === "draft" || !gehoertDazu(invoice, lauf)) ergebnis.push(abgelehnt(id, NICHT_IM_LAUF));
    else ergebnis.push({ id, nummer: invoice.number, fehler: null, versand: await sendOnce(actor, id) });
  }
  return ergebnis;
}
