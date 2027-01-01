import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { BankError, recordRefusedBatch, type StoreBatchInput } from "../bank/index.ts";
import type { Lieferung } from "./adapter.ts";
import { ZahlungsdienstleisterError } from "./psp-error.ts";
import type { Verbindung } from "./verbindungen.ts";

/* Eine Lieferung ins Konto ihrer Verbindung speichern, gemeinsam für den Abruf (#1729) und das Nachholen (#2504). */

type Row = Verbindung["row"];

/**
 * Das Konto der Verbindung, wenn es stillgelegt ist (#2899). Dann fragt auch „Jetzt abrufen“ und „Alle abrufen“ den Anbieter
 * nicht: kein Anlauf, kein Fehler an der Verbindung, der Startpunkt bleibt für das Wiederaufnehmen.
 */
export async function stillgelegtesKonto(bankAccountId: string | null) {
  if (!bankAccountId) return null;
  const [konto] = await db
    .select({ name: schema.bankAccounts.name, closedOn: schema.bankAccounts.closedOn })
    .from(schema.bankAccounts)
    .where(eq(schema.bankAccounts.id, bankAccountId));
  return konto?.closedOn ? { name: konto.name, closedOn: konto.closedOn } : null;
}

/**
 * Fehler, wenn die Verbindung während des Abrufs entfernt oder geändert wurde: Ihr Konto kann schon einer anderen gehören. Sperrt
 * erst das Konto, dann die Verbindung, wie beim Speichern einer Verbindung, und beides vor `storeBatch`: Das nimmt die Sperre des
 * Audit-Logs, auf die auch das Entfernen einer Verbindung wartet.
 */
async function verbindungBesteht(tx: Tx, row: Row, kontoId: string) {
  const c = schema.pspConnections;
  await tx.select({ id: schema.bankAccounts.id }).from(schema.bankAccounts).where(eq(schema.bankAccounts.id, kontoId)).for("update");
  const [besteht] = await tx
    .select({ id: c.id })
    .from(c)
    .where(and(eq(c.id, row.id), eq(c.accountId, row.accountId), eq(c.bankAccountId, kontoId)))
    .for("share");
  if (!besteht) throw new ZahlungsdienstleisterError("Die Verbindung wurde während des Abrufs geändert oder entfernt; übernommen ist nichts.");
}

/** Die Lieferung mit `speichern` ins gesperrte Konto übernehmen; abgelehnt steht sie mit Grund im Importprotokoll. `art` steht im Dateinamen des Imports */
export async function lieferungSpeichern<T>(
  actor: string,
  row: Row,
  kontoId: string,
  lieferung: Lieferung,
  { now, art }: { now: Date; art: "abruf" | "bankgutschriften" },
  speichern: (tx: Tx, input: StoreBatchInput, kontoId: string) => Promise<T>,
): Promise<T> {
  const sha256 = createHash("sha256")
    .update(new TextEncoder().encode(JSON.stringify(lieferung.inhalt)))
    .digest("hex");
  const input = {
    ...lieferung.input,
    binding: { provider: row.provider, externalAccountId: row.accountId, accountKind: "psp" as const },
    source: { filename: `${row.provider}-${art}-${now.toISOString().slice(0, 10)}.json`, sha256 },
  };
  try {
    return await withActor(actor, async (tx) => {
      await verbindungBesteht(tx, row, kontoId);
      return speichern(tx, input, kontoId);
    });
  } catch (error) {
    // Abgelehnt (Vertrag oder Konflikt): gespeichert ist nichts, der Grund steht wie bei Enable Banking im Importprotokoll
    if (error instanceof BankError) await withActor(actor, (tx) => recordRefusedBatch(tx, kontoId, input, error));
    throw error;
  }
}
