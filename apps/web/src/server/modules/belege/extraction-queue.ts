import { and, asc, eq, inArray, isNotNull, isNull, lte, notInArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { describeExtractionError } from "./extraction.ts";
import { isPaused, limitGate, NO_LIMITS, type ExtractionLimits, type RequestGate, type SentRequest } from "./extraction-limits.ts";
import { afterFailure, isTransient, nextAttempt, type RetrySettings } from "./extraction-retry.ts";
import { vorlagegrundlageSql } from "./vorlagegrundlage.ts";

/*
 * Warteschlange der KI-Auslesung (#1735): Belege warten mit `extraction_status = 'wartet'` und einem Platz in
 * `extraction_queue_position` und werden in diesem Prozess von höchstens so vielen Arbeitern gleichzeitig ausgelesen,
 * wie die Firmendaten erlauben (Vorgabe 4), so schnell es die Grenzen des Dienstes zulassen. Die Reihenfolge steht in der Datenbank und übersteht einen Neustart; angehalten wird über die
 * Firmendaten. Sofort fragt Haben nie erneut, denn weitere Anfragen verlängerten eine Überlastung nur; nach einem
 * vorübergehenden Fehler reiht es den Beleg erst nach der eingestellten Wartezeit wieder ein (#3627, extraction-retry.ts).
 */

/** Dateien, die die KI lesen kann; E-Rechnungs-XML liest Haben selbst, HEIC nimmt kein Dienst an */
export const EXTRACTABLE_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

/** Liest einen Beleg aus, der schon auf „läuft“ steht; `gate` hält jede Anfrage bis zu ihrem Platz in den Grenzen an */
export type ExtractQueued = (id: string, gate: RequestGate) => Promise<void>;

interface QueueState {
  /** Laufende Arbeiter; jeder liest einen Beleg nach dem anderen aus */
  workers: Set<Promise<void>>;
  /** Arbeiter, die noch nicht beschlossen haben aufzuhören */
  active: number;
  /** Seit dem letzten Blick in die Warteschlange kam etwas dazu: Ein Arbeiter, der nichts fand, sieht noch einmal nach */
  dirty: boolean;
  /** Gesendete Anfragen der letzten Minute, für die Grenzen pro Minute; alle Arbeiter teilen sie */
  sent: SentRequest[];
  /** Auslesungen, die in diesem Prozess laufen; was sonst auf „läuft“ steht, hat ein Neustart abgebrochen */
  running: Set<string>;
}

/** Auf globalThis wie der Scheduler: Ein Neuladen im Entwicklungsserver startet keine zweiten Arbeiter */
function state(): QueueState {
  const g = globalThis as { __habenAuslesung?: QueueState };
  g.__habenAuslesung ??= { workers: new Set(), active: 0, dirty: false, sent: [], running: new Set() };
  return g.__habenAuslesung;
}

export const isRunning = (id: string) => state().running.has(id);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const DEFAULT_MAX_PARALLEL = 4;

interface QueueSettings {
  paused: boolean;
  maxParallel: number;
  limits: ExtractionLimits;
  /** Erneut auslesen nach einem vorübergehenden Fehler (#3627); null = nie */
  retry: RetrySettings | null;
}

/** Angehalten, Arbeiter und Grenzen aus den Firmendaten; nur lesend, ohne die Zeile anzulegen wie loadCompany */
async function queueSettings(): Promise<QueueSettings> {
  const [row] = await db
    .select({
      paused: schema.company.extractionPaused,
      maxParallel: schema.company.extractionMaxParallel,
      maxTokensPerRequest: schema.company.extractionMaxTokensPerRequest,
      requestsPerMinute: schema.company.extractionRequestsPerMinute,
      tokensPerMinute: schema.company.extractionTokensPerMinute,
      retryMinutes: schema.company.extractionRetryMinutes,
      retryAttempts: schema.company.extractionRetryAttempts,
    })
    .from(schema.company)
    .where(eq(schema.company.id, 1));
  if (!row) return { paused: false, maxParallel: DEFAULT_MAX_PARALLEL, limits: NO_LIMITS, retry: null };
  const { paused, maxParallel, retryMinutes, retryAttempts, ...limits } = row;
  // Die Datenbank lässt nur beide oder keins zu (company_extraction_retry)
  const retry = retryMinutes !== null && retryAttempts !== null ? { minutes: retryMinutes, attempts: retryAttempts } : null;
  return { paused, maxParallel, limits, retry };
}

const isPausedNow = async () => (await queueSettings()).paused;

/** Für Einstellungen › KI-Assistenten und API */
export async function loadExtractionLimits(): Promise<ExtractionLimits & { maxParallel: number; retryMinutes: number | null; retryAttempts: number | null }> {
  const { limits, maxParallel, retry } = await queueSettings();
  return { ...limits, maxParallel, retryMinutes: retry?.minutes ?? null, retryAttempts: retry?.attempts ?? null };
}

/**
 * Reiht Belege in dieser Reihenfolge ein, hinter allen Wartenden; mit `first` vor allen Wartenden (ein einzelner Beleg,
 * auf den jemand schaut). Gebuchte, laufende und Dateien, die die KI nicht lesen kann, bleiben draußen; ein schon
 * wartender Beleg behält seinen Platz, außer mit `first`. Gibt die Zahl der eingereihten Belege zurück. Von Hand oder
 * beim Hochladen eingereiht, zählen die Versuche von vorn; mit `retry` (#3627) nur fällige Wiederholungen, die weiterzählen.
 */
export async function enqueue(actor: string, ids: readonly string[], options: { first?: boolean; retry?: boolean } = {}): Promise<number> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return 0;
  const skip: ("laeuft" | "wartet")[] = options.first ? ["laeuft"] : ["laeuft", "wartet"];
  return withActor(actor, async (tx) => {
    // Alle Belege sperren, bevor der erste geändert wird und die Audit-Kette hält: Buchen und Übernehmen nehmen auch erst den
    // Beleg, dann die Kette; andersherum warteten beide aufeinander (#3543)
    await tx.select({ id: schema.documents.id }).from(schema.documents).where(inArray(schema.documents.id, unique)).orderBy(schema.documents.id).for("update");
    let count = 0;
    for (const id of unique) {
      // Je Beleg ein eigener Platz aus der Sequenz, in der Reihenfolge von `ids`
      const position = options.first ? sql`-nextval('documents_extraction_queue_seq')` : sql`nextval('documents_extraction_queue_seq')`;
      const updated = await tx
        .update(schema.documents)
        .set({
          extractionStatus: "wartet",
          extractionError: null,
          extractionQueuePosition: position,
          extractionRetryAt: null,
          ...(options.retry ? {} : { extractionAttempt: null }),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.documents.id, id),
            ...(options.retry ? [eq(schema.documents.extractionStatus, "fehler"), sql`${schema.documents.extractionRetryAt} <= now()`] : []),
            isNull(schema.documents.lockedAt),
            // Eine Vorlagegrundlage (abgelegt oder in Vorlage übernommen) wird nicht neu ausgelesen (#3386)
            sql`not ${vorlagegrundlageSql(schema.documents)}`,
            notInArray(schema.documents.extractionStatus, skip),
            inArray(schema.documents.mimeType, EXTRACTABLE_MIME_TYPES),
          ),
        )
        .returning({ id: schema.documents.id });
      count += updated.length;
    }
    return count;
  });
}

/** Der nächste wartende Beleg, den kein anderer Arbeiter gerade nimmt, oder null */
async function nextWaiting(taken: ReadonlySet<string>): Promise<string | null> {
  const [row] = await db
    .select({ id: schema.documents.id })
    .from(schema.documents)
    .where(
      and(
        eq(schema.documents.extractionStatus, "wartet"),
        isNull(schema.documents.lockedAt),
        ...(taken.size > 0 ? [notInArray(schema.documents.id, [...taken])] : []),
      ),
    )
    .orderBy(asc(schema.documents.extractionQueuePosition), asc(schema.documents.uploadedAt))
    .limit(1);
  return row?.id ?? null;
}

/** Setzt den Beleg auf „läuft“, falls er noch wartet; false, wenn ihn inzwischen jemand gebucht, gelöscht oder angefasst hat */
async function claim(id: string): Promise<boolean> {
  const rows = await withActor(SYSTEM_ACTOR, (tx) =>
    tx
      .update(schema.documents)
      .set({ extractionStatus: "laeuft", updatedAt: new Date() })
      .where(and(eq(schema.documents.id, id), eq(schema.documents.extractionStatus, "wartet"), isNull(schema.documents.lockedAt)))
      .returning({ id: schema.documents.id }),
  );
  return rows.length > 0;
}

/** Wer im Audit-Log die Auslesung im Hintergrund schreibt */
export const SYSTEM_ACTOR = "system:auslesung";

/** Fehlgeschlagen, ohne Platz in der Warteschlange: eine E-Rechnung, die sich beim Hochladen nicht lesen ließ */
export async function setExtractionFailed(actor: string, id: string, error: string) {
  await withActor(actor, (tx) =>
    tx
      .update(schema.documents)
      .set({ extractionStatus: "fehler", extractionError: error, extractionQueuePosition: null, updatedAt: new Date() })
      .where(and(eq(schema.documents.id, id), isNull(schema.documents.lockedAt))),
  );
}

/**
 * Eine Auslesung aus der Warteschlange ist gescheitert. Angehalten, während die Anfrage auf ihren Platz in den Grenzen
 * wartete: Der Beleg wartet an seinem Platz weiter. Sonst steht der Fehler am Beleg, nach einem vorübergehenden mit dem
 * nächsten Versuch (#3627). Ein inzwischen von Hand gespeicherter Beleg (nicht mehr auf „läuft“) bleibt, wie er ist.
 */
export async function failExtraction(id: string, previousAttempt: number | null, error: unknown): Promise<void> {
  const running = and(eq(schema.documents.id, id), eq(schema.documents.extractionStatus, "laeuft"), isNull(schema.documents.lockedAt));
  if (isPaused(error)) {
    await withActor(SYSTEM_ACTOR, (tx) =>
      tx.update(schema.documents).set({ extractionStatus: "wartet", extractionError: null, updatedAt: new Date() }).where(running),
    );
    return;
  }
  const { attempt, retryAt } = afterFailure(previousAttempt, (await queueSettings()).retry, isTransient(error), new Date());
  await withActor(SYSTEM_ACTOR, (tx) =>
    tx
      .update(schema.documents)
      .set({
        extractionStatus: "fehler",
        extractionError: describeExtractionError(error),
        extractionQueuePosition: null,
        extractionAttempt: attempt,
        extractionRetryAt: retryAt,
        updatedAt: new Date(),
      })
      .where(running),
  );
}

/**
 * Ein Arbeiter: liest Belege aus, bis keiner mehr wartet, die Warteschlange angehalten ist oder mehr Arbeiter laufen,
 * als erlaubt sind. Jeder schaut vor jedem Beleg neu in die Firmendaten, so wirken Anhalten und Grenzen sofort.
 */
async function worker(extract: ExtractQueued): Promise<void> {
  const s = state();
  try {
    await work(extract, s);
  } finally {
    s.active--;
  }
}

async function work(extract: ExtractQueued, s: QueueState): Promise<void> {
  for (;;) {
    const { paused, maxParallel, limits } = await queueSettings();
    // Zu viele: dieser hört auf; ohne await bis zum Abzählen in worker sehen die übrigen ihn schon nicht mehr
    if (paused || s.active > maxParallel) return;
    const id = await nextWaiting(s.running);
    if (!id) {
      if (!s.dirty) return;
      s.dirty = false;
      continue;
    }
    if (s.running.has(id)) continue;
    // Vor dem Umschalten auf „läuft“ eintragen, damit getDocument den Lauf nie für abgebrochen hält
    s.running.add(id);
    try {
      if (!(await claim(id))) continue;
      const gate = limitGate({ limits, sent: s.sent, now: Date.now, sleep, paused: isPausedNow });
      await extract(id, gate);
    } finally {
      s.running.delete(id);
    }
  }
}

function spawn(extract: ExtractQueued): void {
  const s = state();
  s.active++;
  const run: Promise<void> = worker(extract)
    .catch((error: unknown) => console.error("Warteschlange der Belegauslesung", error))
    .finally(() => s.workers.delete(run));
  s.workers.add(run);
}

/**
 * Stößt die Warteschlange an: startet so viele Arbeiter, wie erlaubt und noch nicht da sind, und gibt ein Versprechen
 * zurück, das sich erfüllt, wenn keiner mehr läuft. Fehler eines Belegs stehen am Beleg; was sonst schiefgeht, landet im
 * Log.
 */
export async function kick(extract: ExtractQueued): Promise<void> {
  const s = state();
  // Sofort, noch vor dem ersten await: Ein Arbeiter, der gerade nichts gefunden hat, schaut dann noch einmal nach
  s.dirty = true;
  const { paused, maxParallel } = await queueSettings();
  if (!paused) while (s.active < maxParallel) spawn(extract);
  while (s.workers.size > 0) await Promise.all([...s.workers]);
}

/**
 * Übersicht für die Belegliste: wartende, laufende und fehlgeschlagene ungebuchte Belege, die die KI lesen kann.
 * Fehlgeschlagene mit ausstehendem Versuch (#3627) zählen nicht als fehlgeschlagen, sondern mit dem frühesten Zeitpunkt.
 */
export interface QueueOverview {
  waiting: number;
  running: number;
  failed: number;
  retrying: number;
  nextRetryAt: Date | null;
  paused: boolean;
}

/**
 * Ein Versuch steht aus (#3627): fehlgeschlagen mit Zeitpunkt, nicht festgeschrieben, keine Vorlagegrundlage (die liest
 * `enqueue` nie neu aus) und unter der Höchstzahl, auch wenn sie seitdem gesenkt wurde. Ohne Einstellung steht keiner aus,
 * auch wenn ein Zeitpunkt von früher am Beleg steht. Dieselbe Bedingung für Takt, Leiste und Beleg.
 */
function retryPending(retry: RetrySettings | null) {
  const d = schema.documents;
  if (!retry) return sql`false`;
  return and(
    eq(d.extractionStatus, "fehler"),
    isNotNull(d.extractionRetryAt),
    isNull(d.lockedAt),
    sql`not ${vorlagegrundlageSql(d)}`,
    sql`coalesce(${d.extractionAttempt}, 0) < ${retry.attempts}`,
  )!;
}

export async function queueOverview(): Promise<QueueOverview> {
  const { paused, retry } = await queueSettings();
  const d = schema.documents;
  const pending = retryPending(retry);
  const [counts] = await db
    .select({
      waiting: sql<number>`count(*) filter (where ${d.extractionStatus} = 'wartet')::int`,
      running: sql<number>`count(*) filter (where ${d.extractionStatus} = 'laeuft')::int`,
      failed: sql<number>`count(*) filter (where ${d.extractionStatus} = 'fehler' and not (${pending}))::int`,
      retrying: sql<number>`count(*) filter (where ${pending})::int`,
      nextRetryAt: sql<string | null>`min(${d.extractionRetryAt}) filter (where ${pending})`,
    })
    .from(d)
    // Eine E-Rechnung, deren XML nicht lesbar war, steht auch auf „fehler“, lässt sich aber nicht mit der KI neu auslesen
    .where(and(isNull(d.lockedAt), inArray(d.mimeType, EXTRACTABLE_MIME_TYPES)));
  return {
    waiting: counts?.waiting ?? 0,
    running: counts?.running ?? 0,
    failed: counts?.failed ?? 0,
    retrying: counts?.retrying ?? 0,
    nextRetryAt: counts?.nextRetryAt ? new Date(counts.nextRetryAt) : null,
    paused,
  };
}

/** Der nächste Versuch an einem Beleg (#3627), für die Anzeige; null, wenn keiner aussteht */
export async function nextExtractionAttempt(id: string): Promise<{ attempt: number; of: number; at: Date } | null> {
  const { retry } = await queueSettings();
  const [doc] = await db
    .select({
      extractionStatus: schema.documents.extractionStatus,
      extractionAttempt: schema.documents.extractionAttempt,
      extractionRetryAt: schema.documents.extractionRetryAt,
    })
    .from(schema.documents)
    .where(and(eq(schema.documents.id, id), retryPending(retry)));
  return doc ? nextAttempt(doc, retry) : null;
}

/**
 * Reiht fällige Wiederholungen (#3627) hinten in die Warteschlange und liest sie aus. Angehalten oder ohne Einstellung
 * passiert nichts; der Zeitpunkt bleibt am Beleg und gilt nach dem Fortsetzen.
 */
export async function runDueRetries(extract: ExtractQueued): Promise<void> {
  const { paused, retry } = await queueSettings();
  if (paused || !retry) return;
  const due = await db
    .select({ id: schema.documents.id })
    .from(schema.documents)
    .where(and(retryPending(retry), lte(schema.documents.extractionRetryAt, sql`now()`)))
    .orderBy(asc(schema.documents.extractionRetryAt), asc(schema.documents.uploadedAt));
  if (due.length === 0) return;
  if (
    (await enqueue(
      SYSTEM_ACTOR,
      due.map((r) => r.id),
      { retry: true },
    )) > 0
  )
    await kick(extract);
}

/**
 * Schaut jede Minute nach fälligen Wiederholungen; einmal je Prozess, nicht mit HABEN_SCHEDULER=off (Tests). Ein Takt
 * wartet, bis die Warteschlange leer ist; solange läuft kein zweiter.
 */
export function startRetries(extract: ExtractQueued): void {
  const g = globalThis as { __habenAuslesungWiederholen?: boolean };
  if (g.__habenAuslesungWiederholen || process.env.HABEN_SCHEDULER === "off") return;
  g.__habenAuslesungWiederholen = true;
  const stand = { laeuft: false };
  const takt = () => {
    if (stand.laeuft) return;
    stand.laeuft = true;
    runDueRetries(extract)
      .catch((error: unknown) => console.error("Wiederholung der Belegauslesung", error))
      .finally(() => {
        stand.laeuft = false;
      });
  };
  setInterval(takt, 60_000).unref();
}

/**
 * Nach einem Neustart: Was auf „läuft“ stand, hat der Neustart abgebrochen; es kommt an seinem alten Platz wieder dran.
 * Danach geht die Warteschlange weiter, wo sie war.
 */
export async function requeueInterrupted(): Promise<void> {
  await withActor(SYSTEM_ACTOR, (tx) =>
    tx
      .update(schema.documents)
      .set({ extractionStatus: "wartet", updatedAt: new Date() })
      .where(
        and(
          eq(schema.documents.extractionStatus, "laeuft"),
          isNull(schema.documents.lockedAt),
          sql`${schema.documents.extractionQueuePosition} is not null`,
          ...(state().running.size > 0 ? [notInArray(schema.documents.id, [...state().running])] : []),
        ),
      ),
  );
}
