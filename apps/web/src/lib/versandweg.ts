import type { ManualDispatch } from "../server/modules/rechnungen/index.ts";
import { formatDate } from "./format.ts";

type Versandweg = ManualDispatch["channel"];

/** Wege einer von Hand als versendet markierten Rechnung (#4488): Name in der Auswahl und Text im Verlauf und in der Liste */
const VERSANDWEGE: Record<Versandweg, { label: string; text: string }> = {
  email: { label: "E-Mail (anderes Programm)", text: "mit anderem E-Mail-Programm versendet" },
  post: { label: "Post", text: "per Post versendet" },
  personal: { label: "Persönlich", text: "persönlich übergeben" },
  other: { label: "Sonstiges", text: "anders versendet" },
};

export const VERSANDWEG_OPTIONEN = (Object.keys(VERSANDWEGE) as Versandweg[]).map((value) => ({ value, label: VERSANDWEGE[value].label }));

/** „per Post versendet am 28.12.2026“ */
export const versandwegText = ({ channel, sentOn }: Pick<ManualDispatch, "channel" | "sentOn">) => `${VERSANDWEGE[channel].text} am ${formatDate(sentOn)}`;
