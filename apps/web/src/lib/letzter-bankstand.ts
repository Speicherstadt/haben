import { formatDate } from "./format.ts";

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

/** Auf der Kachel des Kontos, statt des Zeitpunkts der letzten Aktualisierung */
export const bankstandKurz = ({ vom, danach }: Herkunft): string =>
  danach === "eingerechnet" ? `Gerechnet ab ${formatDate(vom)}` : `Stand vom ${formatDate(vom)}${danach === "luecke" ? " · Lücke" : ""}`;

const DANACH = { nichts: "", eingerechnet: " plus Umsätze danach", luecke: ", danach fehlt ein Auszug" } as const;

/** Ausgeschrieben, im Kopf der Bankseite und in der Übersicht */
export const bankstandText = ({ vom, danach }: Herkunft): string => `Stand der Bank vom ${formatDate(vom)}${DANACH[danach]}`;
