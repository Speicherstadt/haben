import type { ParsedStatement } from "@haben/import";
import { and, asc, eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";

/*
 * Vortrag einer Amazon-Abrechnung in GBP, PLN oder SEK (#2565). „Payable to Amazon“ einer Abrechnung ist der Gesamtsaldo der
 * vorherigen; er enthält also alles, was davor lag. Damit die Reihenfolge des Imports nichts ändert (der Abruf lädt nach
 * Erzeugungszeit, Amazon erzeugt alte Abrechnungen neu, Dateien kommen in beliebiger Folge):
 * - Das Konto hat noch keinen Umsatz: Der Vortrag der Abrechnung bleibt, er ist der Anfangssaldo.
 * - Das Konto hat Umsätze: Der Vortrag entfällt, er steckt in den früheren Abrechnungen.
 * - Eine Abrechnung endet vor dem Vortrag im Konto: Ihre Umsätze stecken schon in diesem Vortrag. Sie bleiben sichtbar
 *   (Zuordnung, Gebühren), ein Ausgleichsumsatz hebt ihre Summe auf, sodass das Konto auf dem Gesamtsaldo bleibt.
 *
 * Entscheidung (Erweiterung des Issues #2565): Das Issue regelt nur den Vortrag im leeren Konto (Vorschlag 3) und nicht, was bei einer
 * Abrechnung in falscher Reihenfolge geschieht. Ohne Ausgleich zählte Haben den Saldo doppelt: die jüngere Abrechnung bringt den Saldo
 * der älteren schon als Vortrag mit, die ältere liefert ihre Umsätze noch einmal (Beispiel am echten UK-Konto: −166 € statt etwa −100 €,
 * `abruf-fremdwaehrung.test.ts`). Abweisen wäre der kleinere Weg gewesen; der Ausgleich hält den Import in jeder Reihenfolge möglich, und die
 * Umsätze der älteren Abrechnung bleiben der Rechnung zuordenbar. Der Preis ist ein Hilfsumsatz, den es bei Amazon nicht gibt: Er entsteht
 * beim Import, trägt die Settlement-ID, ist als „Vortrag schon gebucht“ erkennbar und gleicht genau die Summe der Abrechnung aus. Ob das so
 * bleibt, entscheidet der Maintainer (Pull Request zu #2565).
 */

/** Abrechnung, die Haben aus Fremdwährung umgerechnet hat (Originalbetrag steht im Hash) */
const istUmgerechnet = (statement: ParsedStatement) => statement.transactions.some((t) => t.hashAmount !== undefined);

export async function vortragEinordnen(tx: Tx, accountId: string, statement: ParsedStatement): Promise<ParsedStatement> {
  if (statement.format !== "amazon-settlement" || !istUmgerechnet(statement)) return statement;
  const [vorhanden] = await tx
    .select({ id: schema.bankTransactions.id })
    .from(schema.bankTransactions)
    .where(eq(schema.bankTransactions.bankAccountId, accountId))
    .limit(1);
  if (!vorhanden) return statement;
  const eigene = statement.transactions.filter((t) => t.type !== "Vortrag");
  const [vortrag] = await tx
    .select({ bookingDate: schema.bankTransactions.bookingDate })
    .from(schema.bankTransactions)
    .where(and(eq(schema.bankTransactions.bankAccountId, accountId), eq(schema.bankTransactions.type, "Vortrag")))
    .orderBy(asc(schema.bankTransactions.bookingDate))
    .limit(1);
  const summe = eigene.reduce((s, t) => s + t.amount, 0);
  const original = eigene.reduce((s, t) => s + (t.hashAmount ?? t.amount), 0);
  const liegtDavor = vortrag !== undefined && statement.periodTo !== undefined && statement.periodTo <= vortrag.bookingDate;
  if (liegtDavor && summe !== 0) {
    const purpose = `Vortrag schon gebucht · Abrechnung ${statement.settlementId ?? ""}`.trim();
    eigene.push({
      bookingDate: statement.periodTo!,
      amount: -summe,
      hashAmount: -original,
      currency: "EUR",
      counterpartyName: "Amazon",
      purpose: `${purpose} · hebt die Summe dieser Abrechnung auf, ihr Saldo steckt im Vortrag eines späteren Zeitraums`,
      hashPurpose: purpose,
      type: "Vortragsausgleich",
      bankReference: [statement.settlementId, "vortrag-ausgleich"].filter(Boolean).join("|"),
      index: 0,
    });
  }
  return { ...statement, transactions: eigene.map((t, index) => ({ ...t, index })) };
}
