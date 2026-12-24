import { datevSachkonto, isPersonenkonto } from "./datev-konten.ts";
import type { DatevBooking } from "./datev.ts";

/** Buchung, die Haben nicht übernimmt, oder mit `buchung: null` ein Grund, der den ganzen Stapel betrifft */
export interface DatevProblem {
  buchung: { externalId: string; zeile: number; date: string; amount: number; text: string; beleg: string } | null;
  grund: string;
  /** Was die Person tun kann */
  abhilfe: string;
}

export const problemZu = (b: DatevBooking, externalId: string, grund: string, abhilfe: string): DatevProblem => ({
  buchung: { externalId, zeile: b.row, date: b.date, amount: b.amount, text: b.text.trim(), beleg: b.voucherField1.trim() },
  grund,
  abhilfe,
});

/** Eine Zeile für die Befehlszeile */
export const problemText = ({ buchung, grund }: DatevProblem): string => (buchung ? `Buchung ${buchung.externalId} (Zeile ${buchung.zeile}): ${grund}` : grund);

/** Saldenvorträge (SKR03 und SKR04 9000 bis 9009, auch mit längeren Sachkonten) bucht die Eröffnung in Haben, nicht der Stapel */
export const istSaldenvortrag = (b: DatevBooking, accountLength: number): boolean =>
  [b.account, b.contraAccount].some((konto) => !isPersonenkonto(konto, accountLength) && /^900\d$/.test(datevSachkonto(konto, accountLength)));
