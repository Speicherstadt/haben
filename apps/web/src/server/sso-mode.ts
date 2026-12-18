import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import postgres from "postgres";
import { APP_RUNNING_LOCK } from "./db/app-lock.ts";
import { db, schema, type Db } from "./db/index.ts";
import { env } from "./env.ts";
import { keepAcrossReloads } from "./hot-reload.ts";
import { ssoOnly } from "./sso-policy.ts";

/*
 * Moduswechsel beim Start: Sitzungen der anderen Betriebsart entwerten und für den Standardmodus einen verwendbaren
 * lokalen Inhaber verlangen. Gespeicherte lokale Zugangsdaten bleiben in beiden Richtungen unangetastet.
 */

export const LOCAL_OWNER_MISSING =
  "Standardmodus (OIDC_ONLY=false) ohne verwendbaren lokalen Inhaber: Es gibt Konten, aber keinen ungesperrten Inhaber mit Passwort oder Passkey. " +
  "Bitte OIDC_ONLY=true lassen oder den lokalen Inhaber wiederherstellen; Haben erzeugt keine Zugangsdaten.";

/** Ob es im Standardmodus jemanden gibt, der sich lokal als Inhaber anmelden kann; eine leere Instanz braucht niemanden */
export async function localOwnerUsable(q: Db = db): Promise<boolean> {
  const [anyUser] = await q.select({ id: schema.user.id }).from(schema.user).limit(1);
  if (!anyUser) return true;
  const [owner] = await q
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(
      and(
        eq(schema.user.role, "inhaber"),
        isNull(schema.user.lockedAt),
        or(
          sql`exists (select 1 from ${schema.account} where ${schema.account.userId} = ${schema.user.id} and ${schema.account.providerId} = 'credential' and ${schema.account.password} is not null)`,
          sql`exists (select 1 from ${schema.passkey} where ${schema.passkey.userId} = ${schema.user.id})`,
        ),
      ),
    )
    .limit(1);
  return !!owner;
}

/** Löscht alle Sitzungen, die in der laufenden Betriebsart nicht gelten; sie würden ohnehin abgewiesen */
export async function discardForeignSessions(q: Db = db): Promise<void> {
  const foreign = ssoOnly()
    ? or(isNull(schema.session.oidcIssuer), sql`${schema.session.oidcIssuer} <> ${env().OIDC_ISSUER!}`, isNull(schema.session.ssoRole))
    : isNotNull(schema.session.oidcIssuer);
  await q.delete(schema.session).where(foreign);
}

/** Problem, das den Start verhindert, oder null. Einmal je Prozess geprüft. */
export async function checkModeOnStartup(q: Db = db): Promise<string | null> {
  if (!ssoOnly() && !(await localOwnerUsable(q))) return LOCAL_OWNER_MISSING;
  await discardForeignSessions(q);
  return null;
}

let startupCheck: Promise<string | null> | undefined;

/** Für jede Auth-Anfrage: das Ergebnis der Startprüfung, ohne sie zu wiederholen (je Bundle einmal) */
export function modeStartupProblem(): Promise<string | null> {
  startupCheck ??= checkModeOnStartup().catch((error: unknown) => {
    startupCheck = undefined;
    throw error;
  });
  return startupCheck;
}

/**
 * Hält den geteilten Sitzungslock auch nach einem Verbindungsabbruch bis zum Herunterfahren. Im Dev-Server einmal für
 * alle Läufe des Plugins, die das Neuladen auslöst (#2291).
 */
export function holdAppRunningLock(): Promise<() => Promise<void>> {
  return keepAcrossReloads(import.meta.hot, "appRunningLock", startAppRunningLock);
}

async function startAppRunningLock(): Promise<() => Promise<void>> {
  let stopped = false;
  let started = false;
  let reserved: Awaited<ReturnType<postgres.Sql["reserve"]>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let recovering: Promise<void> | undefined;
  const client = postgres(env().DATABASE_URL, {
    max: 1,
    idle_timeout: 0,
    // Gilt je Versuch für Verbindung und Anmeldung (postgres.js 4.1.1 src/startup.js, attempt). Unter Last dauerte das
    // länger als zwei Sekunden: Der erste Erwerb, der zur Startprüfung gehört, scheiterte, und der Server beendete sich,
    // nach einem Abbruch scheiterte jeder weitere Versuch (#3429). Nicht länger als die Frist von end({ timeout: 5 }):
    // Ein Socket, dessen TCP-Verbindung noch nicht steht, ist src/pool.js (destroy) unbekannt, und erst diese Grenze
    // beendet den Versuch; bis dahin lebt der Prozess nach SIGTERM weiter.
    connect_timeout: 5,
    backoff: 1,
    onclose() {
      if (!started || stopped) return;
      reserved?.release();
      reserved = undefined;
      console.warn("Verbindung der App-Sperre unterbrochen. Die Sperre wird erneut angefordert.");
      retry();
    },
  });

  async function acquire() {
    const connection = await client.reserve();
    try {
      if (stopped) return;
      // Sitzungslocks enden mit der Verbindung; eine neue Reservierung stellt sie nicht selbst wieder her.
      // https://www.postgresql.org/docs/18/explicit-locking.html#ADVISORY-LOCKS
      await connection`select pg_advisory_lock_shared(${APP_RUNNING_LOCK})`;
      if (!stopped) reserved = connection;
    } finally {
      if (reserved !== connection) connection.release();
    }
  }

  function retry() {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (stopped || recovering) return;
      recovering = acquire()
        .catch(() => {
          if (!stopped) console.warn("App-Sperre noch nicht erreichbar. Ein weiterer Versuch folgt.");
        })
        .finally(() => {
          recovering = undefined;
          if (!stopped && !reserved) retry();
        });
    }, 1_000);
  }

  // Der erste Erwerb bleibt Teil der Startprüfung; nur ein späterer Verlust wird im Hintergrund behoben.
  try {
    await acquire();
    started = true;
  } catch (error) {
    stopped = true;
    await client.end({ timeout: 5 });
    throw error;
  }
  return async () => {
    stopped = true;
    clearTimeout(timer);
    reserved?.release();
    reserved = undefined;
    await client.end({ timeout: 5 });
    await recovering;
  };
}
