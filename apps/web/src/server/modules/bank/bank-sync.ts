import { createPrivateKey, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { EnableBankingApiError, EnableBankingClient, enableBankingStatement, type Aspsp, type EnableBankingClientOptions } from "@haben/import";
import { and, desc, eq, gt, isNotNull, max } from "drizzle-orm";
import { z } from "zod";
import { BankError } from "./bank-error.ts";
import { storeStatement, type ImportResult } from "./statement-import.ts";
import { storeBatch } from "./import-batch.ts";
import { recordRefusedBatch } from "./import-konflikt.ts";
import { fremdwaehrung, neuAngelegt, nichtMehrAbgerufen } from "./konto-uebernahme.ts";
import { freigegebeneKonten, type Gespeichert, kontenSpeichern, kontenZurWahl, offeneWahlErsetzen, wahlPruefen } from "./eb-kontenwahl.ts";
import { kontokennung } from "./kontokennung.ts";
import { ABGELAUFEN, abgelaufen, abrufstandSchreiben } from "./eb-abrufstand.ts";
import { lastOtherBooking } from "./andere-importe.ts";
import { abrufNachVertrag } from "./vertrag-abruf.ts";
import { decrypt, encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { BankConnectionAccount } from "../../db/schema.ts";
import { env } from "../../env.ts";
import { sha256Of } from "../../storage.ts";
import { today as todayInGermany } from "../../today.ts";
import { type AbrufAusloeser, bewerteUmsatzlauf, mitAbrufprotokoll } from "../abrufprotokoll/index.ts";

/** Urheber im Protokoll für den nächtlichen Abruf */
export const BANK_SYNC_ACTOR = "system:bankabruf";

/** Längste Zustimmung nach PSD2; viele Banken erlauben 180 Tage */
const MAX_CONSENT_DAYS = 180;
/** Folgeabrufe überlappen, damit spät gebuchte Umsätze nicht verloren gehen; Doppelte erkennt der Hash */
const OVERLAP_DAYS = 7;
/** Ohne vorhandene Umsätze: ab dem gewählten Tag (Vorgabe Jahresbeginn), und wenn die Bank das ablehnt, die letzten 89 Tage */
const FALLBACK_HISTORY_DAYS = 89;
/** Der automatische Abruf läuft höchstens so oft (PSD2 erlaubt ohne Nutzer etwa vier Abrufe am Tag) */
export const AUTO_SYNC_INTERVAL_MS = 20 * 60 * 60 * 1000;
/** So lange gilt die Rückleitung der Bank nach dem Start der Verbindung */
const STATE_MAX_AGE_MS = 60 * 60 * 1000;
/** Hinweis zum Erneuern der Zustimmung so viele Tage vor Ablauf */
export const RENEW_WARNING_DAYS = 14;

const DAY = 86_400_000;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** Bankliste je Land, zwischengespeichert; ein neuer Zugang leert sie */
let bankCache: { country: string; at: number; banks: Aspsp[] } | null = null;

/** Zugang aus der Umgebung (ENABLE_BANKING_APP_ID mit ENABLE_BANKING_KEY oder ENABLE_BANKING_KEY_FILE) */
function envCredentials(): { applicationId: string; privateKey: string } | null {
  const e = env();
  if (!e.ENABLE_BANKING_APP_ID) return null;
  let privateKey = e.ENABLE_BANKING_KEY?.replace(/\\n/g, "\n");
  if (!privateKey && e.ENABLE_BANKING_KEY_FILE) privateKey = readFileSync(e.ENABLE_BANKING_KEY_FILE, "utf8");
  return privateKey ? { applicationId: e.ENABLE_BANKING_APP_ID, privateKey } : null;
}

async function loadSettingsRow() {
  const [row] = await db.select().from(schema.enableBankingSettings).where(eq(schema.enableBankingSettings.id, 1));
  return row ?? null;
}

/** Zugangsdaten der Enable-Banking-Anwendung: zuerst aus den Einstellungen, sonst aus der Umgebung; null, wenn nicht eingerichtet */
async function credentials(): Promise<{ applicationId: string; privateKey: string } | null> {
  const row = await loadSettingsRow();
  if (row) return { applicationId: row.applicationId, privateKey: decrypt(row.ciphertext).toString("utf8") };
  return envCredentials();
}

export async function enableBankingConfigured(): Promise<boolean> {
  try {
    return (await credentials()) !== null;
  } catch {
    return false;
  }
}

/** Für die Einstellungen: woher der Zugang kommt, ohne den Schlüssel */
export async function enableBankingSettingsSummary() {
  const row = await loadSettingsRow();
  let fromEnv: string | null;
  try {
    fromEnv = envCredentials()?.applicationId ?? null;
  } catch {
    // Schlüsseldatei nicht lesbar: gilt als nicht eingerichtet
    fromEnv = null;
  }
  return {
    source: row ? ("einstellungen" as const) : fromEnv ? ("umgebung" as const) : null,
    applicationId: row?.applicationId ?? fromEnv,
    updatedAt: row?.updatedAt ?? null,
    callbackUrl: callbackUrl(),
  };
}

export const enableBankingSettingsSchema = z.object({
  applicationId: z
    .string()
    .trim()
    .min(1, "Application ID fehlt")
    .max(100)
    .regex(/^[A-Za-z0-9-]+$/, "Nur die Application ID, z. B. aus dem Dateinamen der .pem"),
  /** leer: den gespeicherten Schlüssel behalten */
  privateKey: z.string().max(20_000).optional(),
});

/** Prüft den Schlüssel und den Zugang bei Enable Banking und speichert beides verschlüsselt. */
export async function saveEnableBankingSettings(actor: string, input: z.input<typeof enableBankingSettingsSchema>): Promise<void> {
  const data = enableBankingSettingsSchema.parse(input);
  const existing = await loadSettingsRow();
  const pem = data.privateKey?.trim() ? `${data.privateKey.trim()}\n` : existing ? decrypt(existing.ciphertext).toString("utf8") : null;
  if (!pem) throw new BankError("Der private Schlüssel (.pem) fehlt.");
  try {
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "rsa") throw new Error(`erwartet RSA, nicht ${key.asymmetricKeyType}`);
  } catch (error) {
    throw new BankError(`Der Schlüssel ist keine gültige .pem-Datei von Enable Banking: ${apiMessage(error)}`);
  }
  try {
    await clientFactory({ applicationId: data.applicationId, privateKey: pem, baseUrl: env().ENABLE_BANKING_API_URL }).aspsps("DE");
  } catch (error) {
    throw new BankError(`Enable Banking lehnt den Zugang ab: ${apiMessage(error)}. Passen Application ID und Schlüssel zusammen?`);
  }
  const values = { applicationId: data.applicationId, ciphertext: encrypt(new TextEncoder().encode(pem)), updatedAt: new Date() };
  await withActor(actor, (tx) =>
    tx
      .insert(schema.enableBankingSettings)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: schema.enableBankingSettings.id, set: values }),
  );
  bankCache = null;
}

/** Entfernt den Zugang aus den Einstellungen; ein Zugang aus der Umgebung gilt danach wieder. */
export async function deleteEnableBankingSettings(actor: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(schema.enableBankingSettings).where(eq(schema.enableBankingSettings.id, 1)));
  bankCache = null;
}

/** Rückleitung nach der Freigabe bei der Bank; muss in der Enable-Banking-Anwendung eingetragen sein */
export function callbackUrl(): string {
  return `${env().BETTER_AUTH_URL.replace(/\/+$/, "")}/api/bank/callback`;
}

/** Für Tests austauschbar: baut den API-Client */
let clientFactory = (options: EnableBankingClientOptions) => new EnableBankingClient(options);

export function setEnableBankingClientFactory(factory: (options: EnableBankingClientOptions) => EnableBankingClient) {
  clientFactory = factory;
}

async function client(): Promise<EnableBankingClient> {
  let creds;
  try {
    creds = await credentials();
  } catch (error) {
    throw new BankError(`Der Schlüssel für Enable Banking ist nicht lesbar: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!creds) throw new BankError("Der automatische Abruf ist nicht eingerichtet (Einstellungen › Bank).");
  return clientFactory({ ...creds, baseUrl: env().ENABLE_BANKING_API_URL });
}

function apiMessage(error: unknown): string {
  if (error instanceof EnableBankingApiError || error instanceof BankError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

/** Banken eines Landes, eine Stunde zwischengespeichert */
export async function listBanks(country = "DE") {
  if (!bankCache || bankCache.country !== country || Date.now() - bankCache.at > 60 * 60 * 1000) {
    try {
      bankCache = { country, at: Date.now(), banks: await (await client()).aspsps(country) };
    } catch (error) {
      throw new BankError(`Bankliste nicht abrufbar: ${apiMessage(error)}`);
    }
  }
  return bankCache.banks
    .map((bank) => ({
      name: bank.name,
      country: bank.country,
      logo: bank.logo ?? null,
      psuTypes: bank.psu_types ?? ["personal"],
      maxConsentDays: Math.min(MAX_CONSENT_DAYS, Math.floor((bank.maximum_consent_validity ?? MAX_CONSENT_DAYS * 86_400) / 86_400)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/**
 * Startet die Verbindung: Enable Banking liefert die Adresse der Bank, dort meldet sich der Nutzer an
 * und gibt die Konten frei. Danach leitet die Bank auf /api/bank/callback zurück.
 */
export async function startConnection(
  actor: string,
  input: { aspspName: string; country: string; psuType: "personal" | "business"; fetchFrom?: string | null },
): Promise<{ url: string }> {
  if (input.fetchFrom && input.fetchFrom > todayInGermany()) throw new BankError("Der Abruf kann nicht in der Zukunft beginnen.");
  const bank = (await listBanks(input.country)).find((b) => b.name === input.aspspName);
  if (!bank) throw new BankError("Diese Bank bietet Enable Banking nicht an.");
  const psuType = bank.psuTypes.includes(input.psuType) ? input.psuType : (bank.psuTypes[0] as "personal" | "business");
  const validUntil = new Date(Date.now() + bank.maxConsentDays * DAY);
  const state = randomBytes(24).toString("base64url");
  let url: string;
  try {
    ({ url } = await (await client()).startAuthorization({
      aspsp: { name: bank.name, country: bank.country },
      validUntil,
      redirectUrl: callbackUrl(),
      state,
      psuType,
    }));
  } catch (error) {
    throw new BankError(`Die Verbindung konnte nicht gestartet werden: ${apiMessage(error)}`);
  }
  await withActor(actor, async (tx) => {
    // Abgebrochene Versuche aufräumen
    await tx.delete(schema.bankConnections).where(eq(schema.bankConnections.status, "wartet"));
    await tx
      .insert(schema.bankConnections)
      .values({ aspspName: bank.name, aspspCountry: bank.country, psuType, state, validUntil, fetchFrom: input.fetchFrom ?? null });
  });
  return { url };
}

/**
 * Rückleitung der Bank: Sitzung anlegen und die freigegebenen Konten merken. Mit mehr als einem wählbaren Konto wartet
 * die Zustimmung auf die Wahl (Status „wahl“, #2168), sonst übernimmt Haben das eine Konto und ruft gleich ab. Eine neue
 * Zustimmung für ein schon verbundenes Konto löst die alte ab und übernimmt deren Abrufstand.
 */
export async function completeConnection(
  actor: string,
  input: { state: string; code?: string; error?: string; errorDescription?: string },
): Promise<{ connectionId: string; ok: boolean; wahl: boolean; message: string }> {
  // state atomar verbrauchen: ein zweiter Aufruf mit demselben Wert findet nichts mehr
  const [connection] = await withActor(actor, (tx) =>
    tx
      .update(schema.bankConnections)
      .set({ state: null })
      .where(
        and(
          eq(schema.bankConnections.state, input.state),
          eq(schema.bankConnections.status, "wartet"),
          gt(schema.bankConnections.createdAt, new Date(Date.now() - STATE_MAX_AGE_MS)),
        ),
      )
      .returning(),
  );
  if (!connection) throw new BankError("Unbekannte, abgelaufene oder schon verwendete Freigabe. Bitte erneut verbinden.");
  const fehlgeschlagen = async (message: string) => {
    await withActor(actor, (tx) =>
      tx.update(schema.bankConnections).set({ status: "fehler", lastError: message }).where(eq(schema.bankConnections.id, connection.id)),
    );
    return { connectionId: connection.id, ok: false, wahl: false, message };
  };

  if (!input.code) return fehlgeschlagen(input.errorDescription || input.error || "Die Bank hat die Freigabe nicht erteilt.");

  let session;
  try {
    session = await (await client()).createSession(input.code);
  } catch (error) {
    return fehlgeschlagen(`Die Bank hat die Freigabe nicht bestätigt: ${apiMessage(error)}`);
  }

  const { konten, fremd, ohneIban } = freigegebeneKonten(session.accounts);
  const foreignNote = fremdwaehrung(fremd);
  const hinweise = [ohneIban > 0 ? `${ohneIban} Konten ohne IBAN (z. B. Kreditkarten) werden nicht abgerufen.` : null, foreignNote];
  const sitzung = {
    ciphertext: encrypt(Buffer.from(session.session_id, "utf8")),
    validUntil: session.access?.valid_until ? new Date(session.access.valid_until) : connection.validUntil,
  };
  if (konten.length === 0) {
    const message = foreignNote ? `Die Bank hat kein Euro-Konto freigegeben. ${foreignNote}` : "Die Bank hat kein Konto mit IBAN freigegeben.";
    await withActor(actor, (tx) =>
      tx
        .update(schema.bankConnections)
        .set({ ...sitzung, status: "fehler", lastError: message })
        .where(eq(schema.bankConnections.id, connection.id)),
    );
    return { connectionId: connection.id, ok: false, wahl: false, message };
  }

  const wahl = await kontenZurWahl(db, { ...connection, status: "wahl", releasedAccounts: konten });
  const waehlbar = wahl.filter((k) => !k.gesperrt);
  // Kein wählbares Konto: Die Zustimmung bringt nichts, auch bei Enable Banking nicht stehen lassen
  if (waehlbar.length === 0) {
    await zustimmungenBeenden([session.session_id]);
    throw new BankError(wahl[0]!.gesperrt!);
  }
  const ergebnis = await withActor(actor, async (tx) => {
    const ersetzt = await offeneWahlErsetzen(tx, connection);
    const [zeile] = await tx
      .update(schema.bankConnections)
      .set({ ...sitzung, status: "wahl", releasedAccounts: konten, lastError: null })
      .where(eq(schema.bankConnections.id, connection.id))
      .returning();
    return { ersetzt, gespeichert: waehlbar.length === 1 ? await kontenSpeichern(tx, zeile!, [waehlbar[0]!.uid]) : null };
  });
  await zustimmungenBeenden([...ergebnis.ersetzt, ...(ergebnis.gespeichert?.beenden ?? [])]);
  if (!ergebnis.gespeichert) return { connectionId: connection.id, ok: true, wahl: true, message: hinweise.filter(Boolean).join(" ") };
  const gesperrt = wahl.flatMap((k) => (k.gesperrt ? [k.gesperrt] : []));
  return verbunden(actor, connection, ergebnis.gespeichert, [...hinweise, ...gesperrt]);
}

/**
 * „Konten wählen“ (#2168): nach der Rückleitung der Bank oder später an einer aktiven Zustimmung, ohne neue Anmeldung bei
 * der Bank, aus den Konten, die sie beim Verbinden freigegeben hat. Danach ruft Haben gleich ab.
 */
export async function chooseConnectionAccounts(actor: string, id: string, uids: string[]): Promise<{ ok: boolean; message: string }> {
  const { connection, gespeichert } = await withActor(actor, async (tx) => {
    // Zeile vor jeder Änderung sperren: sonst drohen Deadlock mit audit_log und veralteter Abrufstand bei gleichzeitigem Abruf oder Trennen
    const [connection] = await tx.select().from(schema.bankConnections).where(eq(schema.bankConnections.id, id)).for("update");
    if (!connection) throw new BankError("Verbindung nicht gefunden.");
    wahlPruefen(connection);
    const gesperrt = (await kontenZurWahl(tx, connection)).find((k) => k.gesperrt && uids.includes(k.uid));
    if (gesperrt) throw new BankError(gesperrt.gesperrt!);
    return { connection, gespeichert: await kontenSpeichern(tx, connection, uids) };
  });
  await zustimmungenBeenden(gespeichert.beenden);
  return verbunden(actor, connection, gespeichert, []);
}

/** Erster Abruf nach der Wahl, mit den Hinweisen zu den Konten */
async function verbunden(actor: string, connection: { id: string; aspspName: string }, gespeichert: Gespeichert, hinweise: (string | null)[]) {
  const sync = await syncConnection(actor, connection.id);
  const note = [neuAngelegt(gespeichert.neu), nichtMehrAbgerufen(gespeichert.nichtMehr), ...hinweise].map((n) => (n ? ` ${n}` : "")).join("");
  return {
    connectionId: connection.id,
    ok: sync.error === null,
    wahl: false,
    message: (sync.error ?? `${connection.aspspName} verbunden, ${sync.added} neue Umsätze.`) + note,
  };
}

/**
 * Beginn eines Folgeabrufs: sieben Tage vor dem letzten Abruf, aber nicht in Tage, die schon eine Datei abdeckt.
 * Sonst kämen deren Umsätze mit dem anders formatierten Verwendungszweck der API ein zweites Mal (wie beim
 * ersten Abruf, siehe syncStart). Reicht die Datei über heute hinaus, ab heute. Nie vor „Umsätze abrufen ab“:
 * Beim Umzug unter dem Jahr stehen die Tage davor in der alten Buchhaltung, und die Überlappung holte sie sonst
 * mit dem zweiten Abruf doch noch (z. B. erster Abruf ab 01.11., zweiter am 02.11. ab 26.10.).
 */
export function followUpStart(syncedTo: string, lastFileBooking: string | null, today: string, fetchFrom?: string): string {
  const overlap = addDays(syncedTo, -OVERLAP_DAYS);
  const afterFile = lastFileBooking ? addDays(lastFileBooking, 1) : null;
  const from = !afterFile || afterFile <= overlap ? overlap : afterFile > today ? today : afterFile;
  return fetchFrom && fetchFrom > from ? fetchFrom : from;
}

/**
 * Erster Abruf eines Kontos: ab dem beim Verbinden selbst gewählten Tag (Umzug unter dem Jahr), aber nie in Tage, die
 * schon Umsätze haben: Die Bank formatiert den Verwendungszweck in der API oft anders als in der Datei, dann passten
 * die Hashes nicht. Ohne gewählten Tag (Vorgabe im Formular, Verbindungen von vor Migration 0087) am Tag nach dem
 * letzten vorhandenen Umsatz, sonst ab Jahresbeginn.
 * fallback: die letzten 89 Tage, wenn die Bank einen weiter zurückliegenden Beginn ablehnt, nie vor dem gewählten Tag;
 * nicht im Anschluss an vorhandene Umsätze, dort ließe er still eine Lücke.
 */
export function firstSyncStart(latestBooking: string | null, fetchFrom: string | undefined, today: string): { from: string; fallback: string | null } {
  const afterLatest = latestBooking ? addDays(latestBooking, 1) : null;
  // Nahtlos an vorhandene Umsätze (auch wenn sie genau bis vor den gewählten Tag reichen);
  // ohne Rückfall, der ließe still eine Lücke dazwischen
  if (afterLatest && (!fetchFrom || afterLatest >= fetchFrom)) return { from: afterLatest, fallback: null };
  const from = fetchFrom ?? `${today.slice(0, 4)}-01-01`;
  const recent = addDays(today, -FALLBACK_HISTORY_DAYS);
  return { from, fallback: recent > from ? recent : null };
}

/** Erster Tag des Abrufs für ein Konto; format ist der Abrufweg, dessen eigene Importe nicht als Datei zählen */
export async function syncStart(
  account: BankConnectionAccount,
  today: string,
  format: "enablebanking" | "fints" = "enablebanking",
): Promise<{ from: string; fallback: string | null }> {
  if (account.syncedTo) {
    return { from: followUpStart(account.syncedTo, await lastOtherBooking(db, account.bankAccountId, format), today, account.fetchFrom), fallback: null };
  }
  const [latest] = await db
    .select({ date: max(schema.bankTransactions.bookingDate) })
    .from(schema.bankTransactions)
    .where(eq(schema.bankTransactions.bankAccountId, account.bankAccountId));
  return firstSyncStart(latest?.date ?? null, account.fetchFrom, today);
}

/** Hinweis, wenn die Bank keine Kennung des Kontos nennt: dann gilt der Weg ohne Importvertrag */
export const OHNE_KONTOKENNUNG = "Die Bank nennt keine Kennung des Kontos (identification_hash): gespeichert wie bisher, ohne Importvertrag (#306).";

export interface SyncResult {
  added: number;
  /** Je Konto mit den Hinweisen aus dem Importvertrag (#306), die nicht im Importprotokoll stehen */
  accounts: (ImportResult & { iban: string; vertragHinweise: string[] })[];
  error: string | null;
}

/** Ruft die Umsätze aller Konten einer Verbindung ab. Fehler stehen im Ergebnis und an der Verbindung. */
export async function syncConnection(actor: string, connectionId: string, today = todayInGermany(), ausloeser: AbrufAusloeser = "hand"): Promise<SyncResult> {
  const [connection] = await db.select().from(schema.bankConnections).where(eq(schema.bankConnections.id, connectionId));
  if (!connection) throw new BankError("Verbindung nicht gefunden.");
  return mitAbrufprotokoll(
    actor,
    { anbieter: "bank", verbindungId: connectionId, verbindungName: connection.aspspName, ausloeser },
    () => syncConnectionMitVerbindung(actor, connection, connectionId, today),
    (result) =>
      bewerteUmsatzlauf({
        neu: result.added,
        fehler: result.error !== null,
        unvollstaendig: result.accounts.some((a) => a.gap !== null),
        meldung: [result.error, ...result.accounts.flatMap((a) => [a.quelle, ...a.warnings, a.gap])].filter(Boolean).join("\n") || null,
        bezug: result.accounts.map((a) => ({
          art: "konto" as const,
          kontoId: a.accountId,
          kontoName: a.accountName,
          von: a.periodFrom,
          bis: a.periodTo,
          neu: a.added,
        })),
      }),
  );
}

async function syncConnectionMitVerbindung(
  actor: string,
  connection: typeof schema.bankConnections.$inferSelect,
  connectionId: string,
  today: string,
): Promise<SyncResult> {
  if (connection.status !== "aktiv" || !connection.ciphertext) throw new BankError("Die Verbindung ist nicht aktiv. Bitte die Zustimmung erneuern.");

  if (abgelaufen(connection.validUntil)) {
    await withActor(actor, (tx) =>
      tx.update(schema.bankConnections).set({ status: "abgelaufen", lastError: ABGELAUFEN }).where(eq(schema.bankConnections.id, connectionId)),
    );
    return { added: 0, accounts: [], error: ABGELAUFEN };
  }

  const api = await client();
  const result: SyncResult = { added: 0, accounts: [], error: null };
  const stand = new Map<string, Partial<BankConnectionAccount>>();
  // Ausgeschlossene Konten (#462) gehören nicht zu dieser Firma: kein Abruf, die Verbindung läuft für die anderen weiter
  const excluded = new Set(
    (await db.select({ id: schema.bankAccounts.id }).from(schema.bankAccounts).where(isNotNull(schema.bankAccounts.excludedAt))).map((r) => r.id),
  );
  const konflikte: string[] = [];
  try {
    for (const account of connection.accounts) {
      if (excluded.has(account.bankAccountId)) continue;
      const { from, fallback } = await syncStart(account, today);
      let dateFrom = from;
      let transactions;
      try {
        transactions = await api.transactions(account.uid, dateFrom, today);
      } catch (error) {
        // Abgelehnt ist der Zeitraum nur bei 4xx; 401 und 403 (Zustimmung), 429 (zu viele Abrufe) und 5xx sind kein Urteil über
        // den Zeitraum: Der Abruf endet, und der nächste planmäßige Abruf versucht es wieder (runDueBankSyncs)
        const refused = error instanceof EnableBankingApiError && error.status >= 400 && error.status < 500 && ![401, 403, 429].includes(error.status);
        if (!refused) throw error;
        // Ohne Rückfall (Folgeabruf, etwa eines Kontos, das ein Konflikt anhält) nur dieses Konto anhalten
        if (!fallback) {
          konflikte.push(`${account.name}: Abruf fehlgeschlagen: ${apiMessage(error)}`);
          continue;
        }
        // Manche Banken geben ohne frische Anmeldung nur 90 Tage heraus
        dateFrom = fallback;
        transactions = await api.transactions(account.uid, dateFrom, today);
      }
      const balances = await api.balances(account.uid).catch(() => []);
      const statement = enableBankingStatement({
        account: { uid: account.uid, account_id: { iban: account.iban }, name: account.name },
        transactions,
        balances,
        dateFrom,
        dateTo: today,
      });
      const source = { filename: `Abruf ${connection.aspspName} ${today}`, sha256: sha256Of(Buffer.from(JSON.stringify(transactions), "utf8")) };
      // Quellenbindung (#306): Ältere Verbindungen haben den identification_hash noch nicht gespeichert
      let identificationHash: string | null;
      try {
        identificationHash = await kontokennung(account, () => api.accountDetails(account.uid));
      } catch (error) {
        if (!(error instanceof BankError)) throw error;
        konflikte.push(`${account.name}: ${error.message}`);
        continue;
      }
      if (identificationHash === null) {
        const stored = await withActor(actor, (tx) => storeStatement(tx, statement, source, account.bankAccountId));
        result.accounts.push({ ...stored, iban: account.iban, vertragHinweise: [OHNE_KONTOKENNUNG] });
        result.added += stored.added;
        stand.set(account.uid, { identificationHash: null, syncedTo: today });
        continue;
      }
      const { input, hinweise } = abrufNachVertrag({
        identificationHash,
        transactions,
        balances,
        statement,
        dateFrom,
        dateTo: today,
        now: new Date(),
        fetchId: randomBytes(8).toString("hex"),
        source,
        ...(account.fetchFrom ? { fetchFrom: account.fetchFrom } : {}),
      });
      try {
        const stored = await withActor(actor, (tx) => storeBatch(tx, input, account.bankAccountId));
        result.accounts.push({ ...stored, iban: account.iban, vertragHinweise: [...hinweise, ...(stored.reason ? [stored.reason] : [])] });
        result.added += stored.added;
        // Das nächste Fenster beginnt wie bisher sieben Tage vor heute. Der Stand der Quelle (import_batches) hält nur fest, was
        // vollständig ist: Steuerte er das Fenster, wüchse es mit jedem stornierten oder nie gebuchten Umsatz über die Tage hinaus,
        // die eine Bank ohne frische Anmeldung herausgibt
        stand.set(account.uid, { identificationHash, syncedTo: today });
      } catch (error) {
        // Ein Konflikt hält nur dieses Konto an; gespeichert ist von diesem Abruf nichts außer der Meldung im Importprotokoll
        if (!(error instanceof BankError)) throw error;
        await withActor(actor, (tx) => recordRefusedBatch(tx, account.bankAccountId, input, error));
        konflikte.push(`${account.name}: ${error.message}`);
        stand.set(account.uid, { identificationHash });
      }
    }
    await abrufstandSchreiben(actor, connectionId, stand, { lastSyncAt: new Date(), lastError: konflikte.length > 0 ? konflikte.join(" ") : null });
    if (konflikte.length > 0) result.error = konflikte.join(" ");
  } catch (error) {
    const message = `Abruf fehlgeschlagen: ${apiMessage(error)}`;
    const expired = error instanceof EnableBankingApiError && (error.status === 401 || error.status === 403);
    await abrufstandSchreiben(actor, connectionId, stand, { lastError: message, ...(expired ? { status: "abgelaufen" as const } : {}) });
    result.error = expired ? `${message}. Die Zustimmung ist vermutlich abgelaufen oder widerrufen; bitte erneuern.` : message;
  }
  return result;
}

/** Nächtlicher Abruf: alle aktiven Verbindungen, deren letzter Abruf lange genug her ist */
export async function runDueBankSyncs(now = new Date()): Promise<{ synced: number; added: number; errors: string[] }> {
  const summary = { synced: 0, added: 0, errors: [] as string[] };
  if (!(await enableBankingConfigured())) return summary;
  const connections = await db.select().from(schema.bankConnections).where(eq(schema.bankConnections.status, "aktiv"));
  for (const connection of connections) {
    if (connection.lastSyncAt && now.getTime() - connection.lastSyncAt.getTime() < AUTO_SYNC_INTERVAL_MS) continue;
    try {
      const result = await syncConnection(BANK_SYNC_ACTOR, connection.id, todayInGermany(now), "zeitplan");
      summary.synced++;
      summary.added += result.added;
      if (result.error) {
        summary.errors.push(`${connection.aspspName}: ${result.error}`);
        // Fehlschlag zählt als Abruf, damit der nächste Versuch erst am nächsten Tag kommt
        await withActor(BANK_SYNC_ACTOR, (tx) =>
          tx.update(schema.bankConnections).set({ lastSyncAt: now }).where(eq(schema.bankConnections.id, connection.id)),
        );
      }
    } catch (error) {
      summary.errors.push(`${connection.aspspName}: ${apiMessage(error)}`);
    }
  }
  return summary;
}

/** Verbindungen für die Bankseite, ohne Sitzungskennung */
export async function listConnections() {
  const rows = await db
    .select({
      id: schema.bankConnections.id,
      aspspName: schema.bankConnections.aspspName,
      psuType: schema.bankConnections.psuType,
      status: schema.bankConnections.status,
      validUntil: schema.bankConnections.validUntil,
      accounts: schema.bankConnections.accounts,
      releasedAccounts: schema.bankConnections.releasedAccounts,
      lastSyncAt: schema.bankConnections.lastSyncAt,
      lastError: schema.bankConnections.lastError,
      createdAt: schema.bankConnections.createdAt,
    })
    .from(schema.bankConnections)
    .orderBy(desc(schema.bankConnections.createdAt));
  // Namen wie unter Bank: umbenannte Konten nicht mit dem Namen vom Verbinden zeigen
  const known = await db
    .select({ id: schema.bankAccounts.id, name: schema.bankAccounts.name, excludedAt: schema.bankAccounts.excludedAt })
    .from(schema.bankAccounts);
  const names = new Map(known.map((a) => [a.id, a.name]));
  const excluded = new Set(known.filter((a) => a.excludedAt).map((a) => a.id));
  return rows
    .filter((r) => r.status !== "wartet")
    .map(({ releasedAccounts, ...r }) => ({
      ...r,
      // Eine offene Wahl ruft nie ab, ihr Ablauf steht deshalb nicht in der Zeile (#2168)
      status: r.status === "wahl" && abgelaufen(r.validUntil) ? ("abgelaufen" as const) : r.status,
      /** „Konten wählen“ ohne neue Anmeldung: Haben kennt mehr als ein freigegebenes Konto (#2168) */
      kontenwahl: (r.status === "wahl" || r.status === "aktiv") && !abgelaufen(r.validUntil) && releasedAccounts.length > 1,
      accounts: r.accounts.map((a) => ({ ...a, name: names.get(a.bankAccountId) ?? a.name, excluded: excluded.has(a.bankAccountId) })),
      validUntil: r.validUntil?.toISOString() ?? null,
      lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      renewSoon: r.status === "aktiv" && r.validUntil !== null && r.validUntil.getTime() - Date.now() < RENEW_WARNING_DAYS * DAY,
    }));
}

/** Beendet abgelöste Zustimmungen auch bei Enable Banking; schlägt das fehl, laufen sie einfach aus */
export async function zustimmungenBeenden(sitzungen: string[]): Promise<void> {
  if (sitzungen.length === 0 || !(await enableBankingConfigured())) return;
  for (const sitzung of sitzungen) await (await client()).deleteSession(sitzung).catch(() => undefined);
}

/** Trennt eine Verbindung: Zustimmung bei Enable Banking beenden und Eintrag löschen. Umsätze bleiben. */
export async function removeConnection(actor: string, id: string): Promise<void> {
  const [connection] = await db.select().from(schema.bankConnections).where(eq(schema.bankConnections.id, id));
  if (!connection) throw new BankError("Verbindung nicht gefunden.");
  if (connection.ciphertext && (await enableBankingConfigured())) {
    await (await client()).deleteSession(decrypt(connection.ciphertext).toString("utf8")).catch(() => undefined);
  }
  await withActor(actor, (tx) => tx.delete(schema.bankConnections).where(eq(schema.bankConnections.id, id)));
}
