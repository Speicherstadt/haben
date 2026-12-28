import type { ReverseChargeIn } from "@haben/core";
import { datevInfo } from "./buchhaltungsbutler/datev-info.ts";
import type { DatevBooking } from "./datev.ts";

/*
 * Fall des § 13b UStG hinter einer Buchung des DATEV-Stapels, aus dem Steuerschlüssel (DATEV, Steuerschlüssel-Tabelle
 * SKR03/SKR04, Dok.-Nr. 0907049, Fassung 2023) oder dem Automatikkonto. Sicher ist er nicht: In echten Stapeln steht ein
 * irischer Anbieter unter 511. Deshalb ist er ein Vorschlag, den eine Person ändern kann.
 */

/** Eine Buchung nach § 13b mit dem, woran man den Fall erkennt */
export interface DatevRcBuchung {
  externalId: string;
  date: string;
  amount: number;
  gegenpartei: string;
  text: string;
  /** Steuerschlüssel, oder das Automatikkonto, wenn die Buchung keinen trägt */
  womit: { art: "schluessel" | "konto"; wert: string };
  vorschlag: ReverseChargeIn | null;
  /** Fall, mit dem gebucht wird: angegeben, sonst der Vorschlag */
  fall: ReverseChargeIn | null;
}

/** 94 und 91 gelten für jeden Tatbestand; zusammen mit „Sachverhalt L+L“ nennt der Stapel ihn doch */
const ALLE_FAELLE = new Set(["94", "91"]);

/**
 * Je Schlüssel mit 19 % und mit 7 %. 526/527 steht für Bauleistungen; die übrigen ohne eigenen Fall in Haben gehen wie sie
 * in Kz 84/85 (USt 1 A) und bekommen deren Code. 501/502 lassen den Fall offen.
 */
const FALL_JE_SCHLUESSEL: Record<string, ReverseChargeIn> = {
  "506": "eu",
  "507": "eu",
  "511": "drittland",
  "512": "drittland",
  ...Object.fromEntries(
    ["516", "526", "531", "536", "541", "546", "551", "556", "561", "566", "571"].flatMap((k) => [k, String(Number(k) + 1)]).map((k) => [k, "bau"]),
  ),
};

/** Nr. 3, Umsätze nach dem Grunderwerbsteuergesetz: Kz 73/74, die Haben nicht bucht */
const GRUNDSTUECK = new Set(["521", "522"]);

/**
 * Konten mit 7 und 19 % nach ihrer Bezeichnung (DATEV-Kontenrahmen SKR 03 und SKR 04, gültig für 2026, Art.-Nr. 11174 und
 * 11175): Bauleistungen eines im Inland, sonstige Leistungen eines im anderen EU-Land, Leistungen eines im Ausland
 * ansässigen Unternehmers. 3151 und 5951 (Skonti) nennen keinen Fall.
 */
const KONTEN: Record<ReverseChargeIn, string> = {
  bau: "3110 3120 3121 5910 5920 5921",
  eu: "3113 3123 5913 5923",
  drittland: "3115 3125 3126 5915 5925 5926",
};
const FALL_JE_KONTO = new Map(Object.entries(KONTEN).flatMap(([fall, konten]) => konten.split(" ").map((k) => [k, fall as ReverseChargeIn] as const)));

/**
 * „Sachverhalt L+L“ 7 = sonstige Leistung eines EU-Unternehmers. BuchhaltungsButler nennt damit den Fall neben 94/91. Die
 * Bedeutung stammt aus einer Quelle Dritter und passt zu den Voranmeldungen, die BuchhaltungsButler selbst erstellt; die
 * Formatbeschreibung von DATEV nennt die Werte nicht. Andere Werte ergeben deshalb keinen Vorschlag.
 */
const SACHVERHALT_EU = "7";

/** BU-Schlüssel ohne führende Nullen und ohne die 5 der „Minderung der Bemessungsgrundlage“ (5511 rechnet wie 511) */
const steuerschluesselVon = (b: DatevBooking) => {
  const key = b.buKey.trim().replace(/^0+/, "");
  return /^5\d{3}$/.test(key) ? key.slice(1).replace(/^0+/, "") : key;
};

export function datevRcBuchung(b: DatevBooking, externalId: string, konto: string): Omit<DatevRcBuchung, "fall"> {
  const key = steuerschluesselVon(b);
  const sachverhaltEu = ALLE_FAELLE.has(key) && (b.raw["Sachverhalt L+L"] ?? "").trim() === SACHVERHALT_EU;
  return {
    externalId,
    date: b.date,
    amount: b.amount,
    gegenpartei: datevInfo(b.raw).Gegenpartei?.trim() ?? "",
    text: b.text.trim(),
    womit: key ? { art: "schluessel", wert: key } : { art: "konto", wert: konto },
    vorschlag: (key ? (sachverhaltEu ? "eu" : FALL_JE_SCHLUESSEL[key]) : FALL_JE_KONTO.get(konto)) ?? null,
  };
}

/** Umsätze nach dem Grunderwerbsteuergesetz: Mit jedem Fall, den Haben bucht, stünden sie in der falschen Kennzahl */
export const rcGrundstueck = ({ womit }: Pick<DatevRcBuchung, "womit">): boolean => womit.art === "schluessel" && GRUNDSTUECK.has(womit.wert);
