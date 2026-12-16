import { checkSetupCode as verifySetupCode, createSetupCode } from "@speicherstadt/auth-security/setup-code";
import { count } from "drizzle-orm";
import { db, schema } from "./db/index.ts";
import { env } from "./env.ts";

/** Prozessweit statt je Modul: im Build bringen Nitro-Plugin und SSR-Bundle je eine eigene Kopie dieser Datei mit */
const GENERATED = Symbol.for("haben.setupCode");
const store = globalThis as { [GENERATED]?: string };

/**
 * Code für die Ersteinrichtung. Ohne ihn könnte jeder, der eine frisch gestartete Instanz zuerst
 * erreicht, das einzige Konto anlegen. Er kommt aus HABEN_SETUP_CODE oder wird beim Start erzeugt
 * und ins Server-Log geschrieben.
 */
export function setupCode(): string {
  const configured = env().HABEN_SETUP_CODE;
  if (configured) return configured;
  store[GENERATED] ??= createSetupCode();
  return store[GENERATED];
}

export function checkSetupCode(given: string | null | undefined): boolean {
  return verifySetupCode(given, setupCode());
}

/** Schreibt den Code ins Log, solange es noch kein Konto gibt */
export async function announceSetupCode(): Promise<void> {
  const [row] = await db.select({ n: count() }).from(schema.user);
  if ((row?.n ?? 0) > 0) return;
  const source = env().HABEN_SETUP_CODE ? "aus HABEN_SETUP_CODE" : setupCode();
  console.log(`Haben ist noch nicht eingerichtet. Einrichtungscode für ${env().BETTER_AUTH_URL}/setup: ${source}`);
}
