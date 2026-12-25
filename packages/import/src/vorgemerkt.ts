import type { Cents } from "@haben/core";
import type { EbTransaction } from "./enablebanking/client.ts";
import { enableBankingInhalt, enableBankingTag } from "./enablebanking/map.ts";
import { fintsBookingDay, fintsInhalt } from "./fints/map.ts";
import type { FintsAuszug } from "./fints/sitzung.ts";
import { mapVividTransaction } from "./vivid/batch.ts";
import type { VividTransaction } from "./vivid/client.ts";

/*
 * Umsätze, die eine Bank vormerkt, aber noch nicht gebucht hat (#1394). Sie können sich ändern oder wegfallen und stehen deshalb
 * nie in einem Kontoauszug (ParsedStatement) oder einer Lieferung des Importvertrags, sondern daneben: nur zur Anzeige. Eine
 * Kennung tragen sie nicht, nicht jede Bank nennt eine; Haben gleicht sie über den Inhalt ab. Nur Euro, wie bei den gebuchten.
 */
export interface Vormerkung {
  /** Tag, den die Bank nennt, YYYY-MM-DD; null ohne Angabe */
  date: string | null;
  /** Eingang positiv, Ausgang negativ */
  amount: Cents;
  counterpartyName: string;
  counterpartyIban?: string | undefined;
  purpose: string;
  type?: string | undefined;
}

const nurInhalt = ({ amount, counterpartyName, counterpartyIban, purpose, type }: Omit<Vormerkung, "date">) => ({
  amount,
  counterpartyName,
  ...(counterpartyIban ? { counterpartyIban } : {}),
  purpose,
  ...(type ? { type } : {}),
});

/** Vorgemerkte Umsätze eines Abrufs über Enable Banking: Status PDNG (https://enablebanking.com/docs/api/reference/, TransactionStatus) */
export function enableBankingVormerkungen(transactions: EbTransaction[]): Vormerkung[] {
  return transactions.flatMap((t) => {
    const inhalt = t.status === "PDNG" ? enableBankingInhalt(t) : null;
    return inhalt?.currency === "EUR" ? [{ date: enableBankingTag(t) ?? null, ...nurInhalt(inhalt) }] : [];
  });
}

/** Vorgemerkte Umsätze eines Abrufs über Vivid: Status `pending`; eine id auf zwei Seiten der Antwort ist ein Umsatz */
export function vividVormerkungen(transactions: VividTransaction[]): Vormerkung[] {
  const jeId = new Map(transactions.map((t) => [t.id, t]));
  return [...jeId.values()].flatMap((t, index) => {
    const tx = t.state === "pending" ? mapVividTransaction(t, index) : null;
    return tx?.currency === "EUR" ? [{ date: tx.bookingDate, ...nurInhalt(tx) }] : [];
  });
}

/** Vorgemerkte Umsätze eines Abrufs über FinTS, soweit die Bank CAMT schickt (camt-berichte.ts); MT940 liest Haben nur gebucht */
export function fintsVormerkungen(statements: FintsAuszug[]): Vormerkung[] {
  return statements
    .flatMap((s) => s.vorgemerkt ?? [])
    .flatMap((t) => {
      const inhalt = fintsInhalt(t);
      return inhalt ? [{ date: fintsBookingDay(t.entryDate, t.valueDate) ?? null, ...nurInhalt(inhalt) }] : [];
    });
}
