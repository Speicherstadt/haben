import { formatDate, formatDayMonth } from "./format.ts";

/** Kontostand eines Kontos, dessen neuester Import keinen Endsaldo nennt: der letzte bekannte der Bank (#4343) */
export type LetzterBankstand = {
  /** Cent; mit „eingerechnet“ einschließlich der Umsätze danach */
  stand: number;
  /** Tag, von dem der Endsaldo der Bank ist */
  vom: string;
  /** Was seitdem kam: keine Umsätze, eingerechnete, oder eine Lücke zwischen den Importen, nach der Haben nicht weiterrechnet */
  danach: "nichts" | "eingerechnet" | "luecke";
};

type Herkunft = Pick<LetzterBankstand, "vom" | "danach">;

/** Nach dem letzten Kontostand der Bank fehlt ein Auszug: Haben rechnet nicht weiter, bis ihn jemand importiert */
export const AUSZUG_FEHLT = "Auszug fehlt";

/** Beim Status „Auszug fehlt“ auf der Kachel des Kontos: Die Lücke nennt er schon */
export const bankstandKurz = ({ vom, danach }: Herkunft): string =>
  danach === "eingerechnet" ? `Bankstand ${formatDayMonth(vom)} + Umsätze` : `Stand ${formatDayMonth(vom)}`;

/** Auf der Kachel des Kontos statt des Zeitpunkts der letzten Aktualisierung und unter dem Kontostand der Übersicht */
export const bankstandZeile = (herkunft: Herkunft): string =>
  [bankstandKurz(herkunft), herkunft.danach === "luecke" && AUSZUG_FEHLT].filter(Boolean).join(" · ");

const DANACH = { nichts: "", eingerechnet: " plus Umsätze danach", luecke: ", danach fehlt ein Auszug" } as const;

/** Ausgeschrieben, im Kopf der Bankseite und an der Rücklage für Steuern */
export const bankstandText = ({ vom, danach }: Herkunft): string => `Stand der Bank vom ${formatDate(vom)}${DANACH[danach]}`;
