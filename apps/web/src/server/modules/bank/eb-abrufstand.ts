import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import type { BankConnectionAccount } from "../../db/schema.ts";
import { bereinigeMeldung } from "../abrufprotokoll/index.ts";
import { verwaisteVormerkungenLoeschen } from "./vormerkungen.ts";

/* Ablauf einer Zustimmung bei Enable Banking und Stand des Abrufs je Konto (#2168) */

export const ABGELAUFEN = "Die Zustimmung ist abgelaufen. Bitte bei der Bank erneuern.";
export const abgelaufen = (validUntil: Date | null) => validUntil !== null && validUntil.getTime() <= Date.now();

type Abrufstand = Map<string, Partial<BankConnectionAccount>>;

/** So lang wird der Grund an Zeile und Hinweis höchstens; ganz steht er im Abrufprotokoll */
const GRUND_MAX = 300;

/**
 * Fehler am Konto, wie im Abrufprotokoll ohne Zugangsdaten. Dass der Abruf fehlschlug, sagt dort schon der Status. jsonb nimmt kein
 * halbes Surrogatpaar an, wie es in einem fremden Text steht oder beim Kürzen entsteht: Der ganze Abrufstand ginge sonst verloren
 */
export function kontoFehler(text: string) {
  const meldung = bereinigeMeldung(text.replace(/^Abruf fehlgeschlagen:\s*/, "")) ?? "Unbekannter Fehler";
  const kurz = meldung.length > GRUND_MAX ? `${meldung.slice(0, GRUND_MAX - 1)}…` : meldung;
  return { lastError: kurz.replace(/\p{Surrogate}/gu, "\uFFFD") };
}

/** Ein Fehler, der den Abruf der Verbindung beendet, steht an jedem Konto, zu dem der Lauf noch nichts ergeben hat */
export function uebrigeScheitern(stand: Abrufstand, accounts: readonly BankConnectionAccount[], text: string) {
  for (const { uid } of accounts) if (!stand.has(uid)) stand.set(uid, kontoFehler(text));
}

/**
 * Schreibt den Stand des Abrufs je Konto in die Liste, wie sie jetzt gespeichert ist: Wählt die Person während des Abrufs
 * die Konten (#2168) oder übernimmt ein anderer Zugang eins, bleibt das erhalten. Der Fehler des vorigen Abrufs entfällt. Läuft
 * die Zustimmung dabei ab, gehen auch ihre Vormerkungen (#1394). Die Meldung bleibt an der Verbindung und im Audit-Log stehen,
 * deshalb wie im Abrufprotokoll ohne Zugangsdaten und gekürzt.
 */
export async function abrufstandSchreiben(actor: string, id: string, stand: Abrufstand, values: Partial<typeof schema.bankConnections.$inferInsert>) {
  await withActor(actor, async (tx) => {
    const where = eq(schema.bankConnections.id, id);
    const [jetzt] = await tx.select({ accounts: schema.bankConnections.accounts }).from(schema.bankConnections).where(where).for("update");
    if (!jetzt) return;
    await tx
      .update(schema.bankConnections)
      .set({
        ...values,
        lastError: values.lastError && bereinigeMeldung(values.lastError),
        accounts: jetzt.accounts.map(({ lastError: _voriger, ...a }) => ({ ...a, ...stand.get(a.uid) })),
      })
      .where(where);
    await verwaisteVormerkungenLoeschen(tx);
  });
}
