import type { ElsterResult } from "@haben/elster";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { encrypt } from "../../crypto.ts";
import { isReadOnly, withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { laufenderAuftrag, verwaisteAbschliessen } from "./auftrag.ts";
import type { ElsterVorgang } from "./elster-gateway.ts";

/*
 * Unklare Echtübermittlungen (#2941). Endet der Server, nachdem ERiC die Daten bekommen hat, weiß niemand, ob ELSTER sie
 * hat. Abfragen lässt sich das nicht: Das Transferticket entsteht erst beim Übermitteln und ging mit der Antwort verloren
 * (ERiC-Entwicklerhandbuch 45.2.6.0, Kap. 6.2.5), eine Statusabfrage gibt es nur für ElsterBereitstellung (Kap. 9.15.1).
 *
 * - Vor der Übergabe an ERiC speichert das Gateway verschlüsselt am Auftrag, was gesendet wird: Danach steht der
 *   Entwurf vielleicht auf anderen Zahlen, und festgeschrieben werden muss, was beim Finanzamt liegt.
 * - Bis zur Klärung lehnt die Sendesperre der Abgabe jedes echte Senden und jeden Vermerk ab; Prüfen und Testen gehen.
 * - Der Nutzer fragt nach und klärt (klaerung.ts): angekommen schreibt den gespeicherten Stand fest, nicht angekommen gibt
 *   das Senden frei.
 */

/** Ein Versuch, wie ihn das Protokoll einer Abgabe festhält */
export interface Versuch<T> {
  vorgang: ElsterVorgang;
  result: ElsterResult;
  xml: string;
  daten: T;
  /** Wann gesendet wurde; bei einer geklärten Übermittlung liegt das vor der Klärung */
  am: Date;
}

/**
 * Eine Art von Abgabe und wie ihr Versuch protokolliert und bei Erfolg festgeschrieben wird. `daten` trägt alles, was das
 * Protokoll braucht, als JSON: Nach einem Neustart kommt es aus dem Auftrag, auch aus einer älteren Version. Wer `daten`
 * ändert, liest den alten Aufbau weiter.
 */
export interface Abgabeart<T, A extends AbgabeName = AbgabeName> {
  art: A;
  /** Wie die Abgabe in Meldungen und an der Klärung heißt, etwa „Umsatzsteuer-Voranmeldung November 2026“ */
  titel: (daten: T) => string;
  /** Gibt einen Hinweis für den Nutzer zurück, wenn das Festschreiben einen ergibt (Dauerfristverlängerung) */
  protokollieren: (tx: Tx, versuch: Versuch<T>) => Promise<string | null | undefined>;
}

export type AbgabeName = "ustva" | "dauerfrist" | "zm" | "jahreserklaerung" | "lsta" | "lstb" | "kapest" | "nachricht";

/** Spalten, die das Protokoll jeder Abgabe hat */
export const protokollSpalten = ({ vorgang, result, xml, am }: Versuch<unknown>) => ({
  kind: vorgang,
  ok: result.ok,
  code: result.code,
  message: result.message,
  transferTicket: result.transferTicket ?? null,
  requestXml: xml,
  responseXml: result.responseXml,
  serverResponseXml: result.serverResponseXml,
  protocolPdf: result.pdf ? Buffer.from(result.pdf) : null,
  createdAt: am,
});

/** Inhalt von `elster_jobs.ciphertext` */
export interface Sendestand {
  art: AbgabeName;
  xml: string;
  daten: unknown;
}

/**
 * Hält am laufenden Auftrag fest, was gleich an ERiC geht. Scheitert das, wird nicht gesendet. Ohne Auftrag (Tests, die das
 * Gateway direkt aufrufen) gibt es nach einem Neustart auch nichts zu klären.
 */
export async function sendestandSpeichern(actor: string, sperre: string, titel: string, stand: Sendestand): Promise<void> {
  const id = laufenderAuftrag();
  if (!id) return;
  await withActor(actor, (tx) =>
    tx
      .update(schema.elsterJobs)
      .set({ lockKey: sperre, title: titel, handedOverAt: new Date(), ciphertext: encrypt(new TextEncoder().encode(JSON.stringify(stand))) })
      .where(eq(schema.elsterJobs.id, id)),
  );
}

/**
 * Die Antwort von ERiC ist protokolliert: In derselben Transaktion bekommt der Auftrag sein Ergebnis. Endet der Server,
 * bevor er abgeschlossen ist, gilt er damit als fertig und nicht als unklar.
 */
export async function sendestandErledigt(tx: Tx, result: ElsterResult): Promise<void> {
  const id = laufenderAuftrag();
  if (!id) return;
  const { ok, code, message, transferTicket = null } = result;
  await tx.update(schema.elsterJobs).set({ result: { ok, code, message, transferTicket }, ciphertext: null }).where(eq(schema.elsterJobs.id, id));
}

/** Was die Oberfläche an der Abgabe zeigt */
export interface UnklareUebermittlung {
  id: string;
  titel: string;
  am: Date;
}

/** Bedingung für Aufträge, die noch jemand klären muss */
export const ungeklaert = and(eq(schema.elsterJobs.status, "unknown"), isNull(schema.elsterJobs.acknowledgedAt));

/**
 * Die unklare Übermittlung je Sendesperre, sonst null; der Schlüssel ist frei, etwa das Formular. Aufträge, deren Prozess weg
 * ist, werden vorher abgeschlossen.
 */
export async function unklareUebermittlungen<K extends string>(sperren: Record<K, string>): Promise<Record<K, UnklareUebermittlung | null>> {
  const sendesperren = Object.values<string>(sperren);
  if (!isReadOnly()) await verwaisteAbschliessen({ sendesperren });
  const j = schema.elsterJobs;
  const rows = await db
    .select({ id: j.id, sperre: j.lockKey, titel: j.title, am: j.handedOverAt })
    .from(j)
    .where(and(inArray(j.lockKey, sendesperren), ungeklaert));
  const unter = (sperre: string) => {
    const row = rows.find((r) => r.sperre === sperre);
    return row ? { id: row.id, titel: row.titel ?? "", am: row.am! } : null;
  };
  return Object.fromEntries(Object.entries<string>(sperren).map(([k, sperre]) => [k, unter(sperre)])) as Record<K, UnklareUebermittlung | null>;
}

export const unklareUebermittlung = async (sperre: string): Promise<UnklareUebermittlung | null> => (await unklareUebermittlungen({ sperre })).sperre;

const zeitpunkt = (am: Date) => `${am.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" })} Uhr`;

/** Lehnt das echte Senden und Vermerken ab, solange eine frühere Übermittlung derselben Abgabe unklar ist */
export async function unklareAblehnen(sperre: string): Promise<void> {
  const unklar = await unklareUebermittlung(sperre);
  if (!unklar) return;
  throw new UserError(
    `Ob die Übermittlung vom ${zeitpunkt(unklar.am)} (${unklar.titel}) angekommen ist, ist unklar. Kläre das zuerst an der Abgabe; lade dafür die Seite neu.`,
  );
}
