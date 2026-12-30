import { randomBytes } from "node:crypto";
import {
  type VividAccount,
  type VividClient,
  type VividClientOptions,
  vividAbruf,
  vividClient,
  vividEventOf,
  VIVID_PROVIDER,
  vividVormerkungen,
  vividZugangAbgelehnt,
} from "@haben/import";
import { eq } from "drizzle-orm";
import { abgedecktBis } from "./andere-importe.ts";
import { abzurufendeKonten, kontenOhneAbruf } from "./konto-stilllegen.ts";
import { zuordnenNachImport } from "./auto-zuordnung.ts";
import { abrufLaeuft, einzelnerAbruf } from "./abruf-sperre.ts";
import { BankError } from "./bank-error.ts";
import { AUTO_SYNC_INTERVAL_MS, BANK_SYNC_ACTOR } from "./bank-sync.ts";
import { MovementConflictError, storeBatch } from "./import-batch.ts";
import { recordRefusedBatch } from "./import-konflikt.ts";
import { mitAbrufstand } from "./konto-uebernahme.ts";
import { berlinTimestamp } from "./vertrag-abruf.ts";
import { decrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { env } from "../../env.ts";
import { db, schema } from "../../db/index.ts";
import type { BankConnectionAccount } from "../../db/schema.ts";
import { fehlertext } from "../../fehlertext.ts";
import { sha256Of } from "../../storage.ts";
import { today as todayInGermany } from "../../today.ts";
import { vividStart } from "./vivid-start.ts";
import { speichernMitVormerkungen, verwaisteVormerkungenLoeschen } from "./vormerkungen.ts";
import { formatDate } from "../../../lib/format.ts";
import { type AbrufAusloeser, type AbrufBezug, bereinigeMeldung, bewerteUmsatzlauf, mitAbrufprotokoll } from "../abrufprotokoll/index.ts";

/*
 * Kontoabruf über die Vivid Business API (#1393): je Konto alle Umsätze, die Vivid herausgibt, als Lieferung des
 * Importvertrags (#306) speichern. Vivid gibt nur die letzten 90 Tage heraus und filtert nicht nach Tag; jeder Abruf liest
 * deshalb das ganze Fenster und erkennt Schon-Abgerufenes an der id. So kommt auch eine Vormerkung an, die erst nach
 * Tagen gebucht wird: Ihr Tag bleibt der Tag der Kartenzahlung.
 */

let clientFactory = (options: VividClientOptions): VividClient => vividClient({ baseUrl: env().VIVID_API_URL || undefined, ...options });

/** Für Tests: Client gegen eine nachgestellte API */
export function setVividClientFactory(factory: (options: VividClientOptions) => VividClient): void {
  clientFactory = factory;
}

export function vividClientFor(apiKey: string): VividClient {
  return clientFactory({ apiKey });
}

export interface VividErgebnis {
  ok: boolean;
  meldung: string;
  hinweise: string[];
  neu: number;
}

/** Intern: der Bezug und die Lücke fürs Abrufprotokoll (#2874) bleiben aus der öffentlichen Antwort heraus */
interface VividLaufErgebnis extends VividErgebnis {
  bezug: AbrufBezug[];
  /** Ein Zeitraum ist gekappt oder lückenhaft: der Lauf ist teilweise, nicht ok */
  unvollstaendig: boolean;
  /** Der Abruf lief, ein Konto wurde aber wegen eines Konflikts angehalten */
  konflikt: boolean;
}

/** Die Meldung bleibt an der Verbindung und im Audit-Log stehen, deshalb wie im Abrufprotokoll ohne Zugangsdaten und gekürzt */
const meldungAus = (error: unknown): string => bereinigeMeldung(fehlertext(error)) ?? "Unbekannter Fehler";

const umsaetze = (n: number) => `${n} ${n === 1 ? "neuer Umsatz" : "neue Umsätze"}`;

/** Ruft alle Konten einer Verbindung ab. Fehler stehen im Ergebnis und an der Verbindung. */
export function vividAbrufen(actor: string, id: string, now = new Date(), einleitung = "Vivid", ausloeser: AbrufAusloeser = "hand"): Promise<VividErgebnis> {
  return einzelnerAbruf(id, async () => {
    const [connection] = await db.select().from(schema.vividConnections).where(eq(schema.vividConnections.id, id));
    if (!connection) throw new BankError("Verbindung nicht gefunden.");
    const konten = await abzurufendeKonten(connection.accounts);
    const ergebnis = await mitAbrufprotokoll<VividLaufErgebnis>(
      actor,
      { anbieter: "bank", verbindungId: id, verbindungName: "Vivid", ausloeser, konten },
      () => vividAbrufenMitVerbindung(actor, connection, id, now, einleitung),
      (result) => ({
        ...bewerteUmsatzlauf({
          neu: result.neu,
          fehler: !result.ok && !result.konflikt,
          unvollstaendig: result.unvollstaendig || result.konflikt,
          meldung: [result.meldung, ...result.hinweise].filter(Boolean).join("\n") || null,
        }),
        bezug: result.bezug,
      }),
    );
    const { bezug: _bezug, unvollstaendig: _unvollstaendig, konflikt: _konflikt, ...rest } = ergebnis;
    if (rest.neu > 0) await zuordnenNachImport();
    return rest;
  });
}

/** Was der Abruf eines Kontos ergab; `fehler` hält nur dieses Konto an und steht auch am Konto, außer bei einem Konflikt */
interface KontoErgebnis {
  account: BankConnectionAccount;
  fehler: string | null;
  hinweise: string[];
  bezug: AbrufBezug[];
  neu: number;
  unvollstaendig: boolean;
}

type Lauf = { actor: string; api: VividClient; now: Date; today: string };

/** Ein neuer Abruf hilft hier nicht, deshalb nennt die Meldung den Weg */
const NICHT_MEHR_GENANNT =
  "Vivid nennt das Konto nicht mehr (geschlossen oder für diesen Schlüssel nicht sichtbar). " +
  "Leg es unter Einstellungen › Bank mit ⋯ still oder trag dort mit „Zugang ändern“ einen Schlüssel ein, der es freigibt.";

/** Ruft ein Konto ab; wirft, was den ganzen Lauf beendet: einen abgelehnten Schlüssel oder einen unerwarteten Fehler beim Speichern */
async function kontoAbrufen({ actor, api, now, today }: Lauf, account: BankConnectionAccount, konto: VividAccount | undefined): Promise<KontoErgebnis> {
  const bisher = { account, fehler: null, hinweise: [], bezug: [], neu: 0, unvollstaendig: false };
  const angehalten = (fehler: string) => ({ account: { ...account, lastError: fehler }, fehler: `${account.name}: ${fehler}` });
  if (!konto) return { ...bisher, ...angehalten(NICHT_MEHR_GENANNT) };
  const { from, gekappt } = vividStart(account, await abgedecktBis(db, account.bankAccountId, "vivid", account.syncedTo), today);
  const beginn = {
    ...bisher,
    hinweise: gekappt
      ? [`${account.name}: Umsätze vom ${formatDate(gekappt)} bis vor dem ${formatDate(from)} liegen außerhalb des 90-Tage-Fensters von Vivid.`]
      : [],
    unvollstaendig: gekappt !== null,
  };
  const transactions = await api.transactions(account.uid).catch((error: unknown) => {
    if (vividZugangAbgelehnt(error)) throw error;
    return meldungAus(error);
  });
  if (typeof transactions === "string") return { ...beginn, ...angehalten(transactions) };
  const fetchId = randomBytes(8).toString("hex");
  const { batch, statement } = vividAbruf({ account: konto, transactions, dateFrom: from, dateTo: today, fetchedAt: berlinTimestamp(now), fetchId });
  const input = {
    batch,
    binding: { provider: VIVID_PROVIDER, externalAccountId: account.uid, accountKind: "bank" as const },
    statement,
    eventOf: vividEventOf,
    source: { filename: `Vivid-Abruf ${today}`, sha256: sha256Of(Buffer.from(JSON.stringify(transactions), "utf8")) },
  };
  try {
    const stored = await speichernMitVormerkungen(actor, account.bankAccountId, vividVormerkungen(transactions), (tx) =>
      storeBatch(tx, input, account.bankAccountId),
    );
    // Offener Zeitraum, etwa eine abgelehnte Fremdwährungsbuchung: der Lauf ist teilweise (#2874)
    const offen = stored.complete ? null : stored.reason;
    return {
      account: { ...account, syncedTo: today },
      fehler: null,
      hinweise: [...beginn.hinweise, stored.gap, offen, stored.quelle].filter((h): h is string => Boolean(h)),
      bezug: [{ art: "konto", kontoId: stored.accountId, kontoName: stored.accountName, von: stored.periodFrom, bis: stored.periodTo, neu: stored.added }],
      neu: stored.added,
      unvollstaendig: beginn.unvollstaendig || Boolean(stored.gap) || !stored.complete,
    };
  } catch (error) {
    // Gespeichert ist von diesem Abruf nichts außer der Meldung im Importprotokoll
    if (!(error instanceof BankError)) throw error;
    await withActor(actor, (tx) => recordRefusedBatch(tx, account.bankAccountId, input, error));
    // Einen Konflikt zeigt die Zeile des Kontos aus dem Importprotokoll, bis ihn jemand klärt
    return { ...beginn, ...angehalten(error.message), ...(error instanceof MovementConflictError && { account }) };
  }
}

async function vividAbrufenMitVerbindung(
  actor: string,
  connection: typeof schema.vividConnections.$inferSelect,
  id: string,
  now: Date,
  einleitung: string,
): Promise<VividLaufErgebnis> {
  const today = todayInGermany(now);
  const ergebnisse: KontoErgebnis[] = [];
  const konten = connection.accounts.map(({ lastError: _voriger, ...account }) => account);
  const ohneAbruf = await kontenOhneAbruf();
  /** Schließt den Lauf ab; `fehler` trifft die ganze Verbindung und steht deshalb an jedem Konto, das der Lauf abrufen soll */
  const abschliessen = (values: Partial<typeof schema.vividConnections.$inferInsert>, fehler?: string) =>
    withActor(actor, async (tx) => {
      const where = eq(schema.vividConnections.id, id);
      const [jetzt] = await tx.select({ accounts: schema.vividConnections.accounts }).from(schema.vividConnections).where(where).for("update");
      if (!jetzt) return;
      const abgerufen = new Map(ergebnisse.map((e) => [e.account.bankAccountId, e.account]));
      const accounts = konten.map((k) => ({
        ...(abgerufen.get(k.bankAccountId) ?? k),
        ...(fehler && !ohneAbruf.has(k.bankAccountId) && { lastError: fehler }),
      }));
      await tx
        .update(schema.vividConnections)
        .set({ ...values, accounts: mitAbrufstand(jetzt.accounts, accounts) })
        .where(where);
      await verwaisteVormerkungenLoeschen(tx);
    });
  const api = vividClientFor(decrypt(connection.ciphertext).toString("utf8"));
  /** Was die Konten bis hierher ergaben, auch wenn der Lauf danach abbricht */
  const summe = () => ({
    hinweise: [...new Set(ergebnisse.flatMap((e) => e.hinweise))],
    bezug: ergebnisse.flatMap((e) => e.bezug),
    neu: ergebnisse.reduce((neu, e) => neu + e.neu, 0),
    unvollstaendig: ergebnisse.some((e) => e.unvollstaendig),
  });
  try {
    const bekannt = new Map((await api.accounts()).map((a) => [a.id, a]));
    for (const account of konten) {
      if (ohneAbruf.has(account.bankAccountId)) continue;
      ergebnisse.push(await kontoAbrufen({ actor, api, now, today }, account, bekannt.get(account.uid)));
    }
  } catch (error) {
    const grund = meldungAus(error);
    const meldung = `Abruf fehlgeschlagen: ${grund}`;
    // Abgelehnter Schlüssel: Der Hintergrund versucht es nicht wieder, bis jemand einen neuen einträgt
    await abschliessen({ lastError: meldung, ...(vividZugangAbgelehnt(error) ? { status: "fehler" as const } : {}) }, grund);
    return { ok: false, meldung, konflikt: false, ...summe() };
  }
  const fehler = ergebnisse.flatMap((e) => e.fehler ?? []).join(" ") || null;
  await abschliessen({ lastSyncAt: now, lastError: fehler, status: "aktiv" });
  const { neu, ...rest } = summe();
  return { ok: fehler === null, meldung: fehler ?? `${einleitung}: ${umsaetze(neu)}.`, konflikt: fehler !== null, neu, ...rest };
}

/**
 * Abruf im Hintergrund (Scheduler, je Verbindung höchstens alle 20 Stunden): aktive Verbindungen. Ein Fehlschlag zählt als
 * Versuch, damit der nächste erst am nächsten Tag kommt; nach „fehler“ wartet die Verbindung auf einen neuen Schlüssel.
 */
export async function runDueVividSyncs(now = new Date()): Promise<{ synced: number; added: number; errors: string[] }> {
  const summary = { synced: 0, added: 0, errors: [] as string[] };
  const rows = await db
    .select({ id: schema.vividConnections.id, lastSyncAt: schema.vividConnections.lastSyncAt })
    .from(schema.vividConnections)
    .where(eq(schema.vividConnections.status, "aktiv"));
  for (const row of rows) {
    if (row.lastSyncAt && now.getTime() - row.lastSyncAt.getTime() < AUTO_SYNC_INTERVAL_MS) continue;
    if (abrufLaeuft(row.id)) continue;
    try {
      const result = await vividAbrufen(BANK_SYNC_ACTOR, row.id, now, "Vivid", "zeitplan");
      summary.synced++;
      summary.added += result.neu;
      if (!result.ok) {
        summary.errors.push(`Vivid: ${result.meldung}`);
        await withActor(BANK_SYNC_ACTOR, (tx) => tx.update(schema.vividConnections).set({ lastSyncAt: now }).where(eq(schema.vividConnections.id, row.id)));
      }
    } catch (error) {
      summary.errors.push(`Vivid: ${fehlertext(error)}`);
    }
  }
  return summary;
}
