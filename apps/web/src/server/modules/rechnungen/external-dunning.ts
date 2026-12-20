import { addDays, type DunningLevel } from "@haben/core";
import { and, eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { reportInternalError, userMessage } from "../../errors.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { loadMailSettings } from "../mail/index.ts";
import { checkedInput, dunningsFor, finalInvoice, insertDunning, mahnTexte, nextLevel, type Dunning, type DunningInput } from "./dunning.ts";
import type { Versand } from "./external-finalize.ts";
import { abgelehnt, rechnungDerQuelle, type Ablehnung } from "./external-source.ts";
import { dunningMailDraft, sendDunningMail } from "./invoice-mail.ts";
import { customerEmail } from "./mail-empfaenger.ts";
import { importedDunnings } from "./mahnung-altbestand.ts";

/*
 * Mahnung über die REST-API (#3562) für überfällige Rechnungen der Quelle des Tokens: die gewählte Stufe mit Frist,
 * Gebühr und Texten aus den Einstellungen, wie sie das Formular unter Mahnwesen vorschlägt, auf Wunsch per E-Mail mit der
 * Vorlage der Stufe. Jede Stufe entsteht höchstens einmal; ein wiederholter Aufruf liefert die vorhandene Mahnung.
 */

export interface ExternalDunningInput {
  source: string;
  today: string;
  level: DunningLevel;
  senden: boolean;
  flatFee: boolean;
  interest: "geschaeftskunde" | "verbraucher" | null;
}

/** Neueste Mahnung dieser Stufe; undefined, solange Haben in dieser Stufe nicht gemahnt hat */
async function dunningOfLevel(q: Db | Tx, invoiceId: string, level: DunningLevel): Promise<Dunning | undefined> {
  return (await dunningsFor([invoiceId], q)).find((d) => d.level === level);
}

/** Mahnung der Stufe, unter der Sperre der Rechnung höchstens einmal, auch bei einem gleichzeitigen Aufruf */
async function createOnce(actor: string, input: DunningInput, today: string): Promise<{ dunning: Dunning; created: boolean }> {
  const checked = await checkedInput(input, today);
  return withActor(actor, async (tx) => {
    await tx.select({ id: schema.invoices.id }).from(schema.invoices).where(eq(schema.invoices.id, input.invoiceId)).for("update");
    const now = await dunningOfLevel(tx, input.invoiceId, input.level);
    return now ? { dunning: now, created: false } : { dunning: await insertDunning(tx, input, today, checked), created: true };
  });
}

/** Eingabe wie das Formular sie vorschlägt: Frist, Gebühr der Stufe, Einleitung und Schluss aus den Einstellungen */
async function vorgaben(invoiceId: string, { today, level, flatFee, interest }: ExternalDunningInput): Promise<DunningInput> {
  const [{ dunning }, texts] = await Promise.all([loadCompany(), mahnTexte()]);
  const fee = dunning.fees[String(level) as "1" | "2" | "3"] ?? 0;
  return { invoiceId, level, dueDate: addDays(today, dunning.deadlineDays), fee, flatFee, interest, ...texts[level] };
}

async function mailProblem(invoice: { buyer: unknown; contactId: string | null }): Promise<string | null> {
  if (!(await loadMailSettings())) return "Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).";
  if (!(await customerEmail(invoice, "mahnung"))) return "Der Kunde hat keine E-Mail-Adresse.";
  return null;
}

async function schonGesendet(dunningId: string): Promise<boolean> {
  const [sent] = await db
    .select({ id: schema.mailLog.id })
    .from(schema.mailLog)
    .where(and(eq(schema.mailLog.dunningId, dunningId), eq(schema.mailLog.ok, true)))
    .limit(1);
  return Boolean(sent);
}

/**
 * Jede Transaktion der Sperre hält eine Verbindung und braucht für den Versand weitere aus demselben Pool (10). Mehr
 * gleichzeitige Sperren als Verbindungen blockierten sich gegenseitig, darum warten weitere Aufrufe hier ohne Verbindung.
 */
const sperrPlaetze = { frei: 4, wartend: [] as (() => void)[] };

async function mitSperrPlatz<T>(work: () => Promise<T>): Promise<T> {
  if (sperrPlaetze.frei > 0) sperrPlaetze.frei--;
  else await new Promise<void>((resolve) => sperrPlaetze.wartend.push(resolve));
  try {
    return await work();
  } finally {
    // Der Platz geht direkt an den nächsten Wartenden
    const naechster = sperrPlaetze.wartend.shift();
    if (naechster) naechster();
    else sperrPlaetze.frei++;
  }
}

/**
 * Mail mit der Vorlage der Stufe, nur solange zu dieser Mahnung noch keine erfolgreich gegangen ist. Unter einer Sperre je
 * Mahnung wie underSendLock (elster-gateway.ts): Ein gleichzeitiger Aufruf wartet, bis die erste Mail protokolliert ist.
 * Die Transaktion hält nur die Sperre; Versand und Protokoll laufen auf anderen Verbindungen.
 */
const sendOnce = (actor: string, dunningId: string): Promise<Versand> => mitSperrPlatz(() => sendLocked(actor, dunningId));

async function sendLocked(actor: string, dunningId: string): Promise<Versand> {
  // let: Der Versand beginnt in der Transaktion; scheitert sie danach, zählt sein Ergebnis im catch (wie underSendLock)
  let arbeit: Promise<Versand> | undefined;
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`haben.mahnung-versand.${dunningId}`}))`);
      arbeit = sendUnlocked(actor, dunningId);
      return arbeit;
    });
  } catch (error) {
    // Ist die Mail schon unterwegs, zählt ihr Ergebnis, auch wenn die Transaktion der Sperre scheitert
    if (arbeit) return arbeit;
    throw error;
  }
}

async function sendUnlocked(actor: string, dunningId: string): Promise<Versand> {
  if (await schonGesendet(dunningId)) return { status: "schon_gesendet" };
  try {
    const draft = await dunningMailDraft(dunningId);
    const result = await sendDunningMail(actor, dunningId, {
      to: draft.to,
      subject: draft.subject,
      body: draft.body,
      copyToMe: false,
      ansprechpartnerCopy: false,
    });
    return result.ok ? { status: "gesendet" } : { status: "fehlgeschlagen", fehler: result.error ?? "unbekannter Fehler" };
  } catch (error) {
    return { status: "fehlgeschlagen", fehler: userMessage(error) ?? reportInternalError("Versand einer Mahnung über die API", error) };
  }
}

/** Mahnt in der gewählten Stufe und versendet auf Wunsch; gibt es die Stufe schon, kommt sie zurück und geht höchstens einmal per Mail */
export async function dunExternalInvoice(
  actor: string,
  id: string,
  input: ExternalDunningInput,
): Promise<{ ok: true; dunning: Dunning; created: boolean; versand: Versand } | Ablehnung> {
  const checked = await rechnungDerQuelle(id, input.source, "mahnen");
  if (!checked.ok) return checked;
  const versenden = async (dunning: Dunning) => (input.senden ? await sendOnce(actor, dunning.id) : { status: "nicht_verlangt" as const });
  const before = await dunningOfLevel(db, id, input.level);
  if (before) {
    // Eine vorhandene Mahnung geht nur noch per Mail, solange etwas offen ist, nicht nach Zahlung oder Storno
    const offen = async () => ((await finalInvoice(id, input.today))?.open ?? 0) > 0;
    if (input.senden && !(await schonGesendet(before.id)) && !(await offen())) {
      return abgelehnt("unprocessable", "Für diese Rechnung ist nichts offen. Keine Mahnung gesendet.");
    }
    return { ok: true, dunning: before, created: false, versand: await versenden(before) };
  }
  const problem = input.senden ? await mailProblem(checked.invoice) : null;
  if (problem) return abgelehnt("unprocessable", `${problem} Keine Mahnung erstellt.`);
  const { dunning, created } = await createOnce(actor, await vorgaben(id, input), input.today);
  return { ok: true, dunning, created, versand: await versenden(dunning) };
}

/** Mahnstand einer festgeschriebenen Rechnung wie unter Mahnwesen; null, wenn es keine gibt */
export async function dunningStatus(id: string, today: string) {
  const invoice = await finalInvoice(id, today);
  if (!invoice) return null;
  const [dunnings, imported] = await Promise.all([dunningsFor([id]), importedDunnings([id])]);
  const [last] = dunnings;
  const before = imported.get(id);
  const overdue = invoice.kind === "rechnung" && invoice.listStatus === "ueberfaellig" && invoice.open > 0;
  return {
    invoice,
    dunnings,
    overdue,
    nextLevel: overdue ? nextLevel(last, before) : null,
    waiting: Boolean(last ? last.dueDate >= today : before?.dueDate && before.dueDate >= today),
  };
}
