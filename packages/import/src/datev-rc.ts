import { datevInfo } from "./buchhaltungsbutler/datev-info.ts";
import type { DatevBooking } from "./datev.ts";

/*
 * Fall des § 13b UStG hinter einer Buchung des DATEV-Stapels. Schlüssel 506/507, 511/512 und die Automatikkonten legen ihn
 * nahe (DATEV, Steuerschlüssel-Tabelle SKR03/SKR04, Dok.-Nr. 0907055, Fassung 2023), sicher ist er nicht: In echten Stapeln
 * steht ein irischer Anbieter unter 511. Deshalb ist er ein Vorschlag, den eine Person ändern kann.
 */

/** § 13b als Leistungsempfänger: Leistung eines Unternehmers aus dem übrigen EU-Gebiet (Kz 46/47) oder ein anderer Fall (Kz 84/85) */
export type DatevRcFall = "eu" | "drittland";

/** Eine Buchung nach § 13b mit dem, woran man den Fall erkennt */
export interface DatevRcBuchung {
  externalId: string;
  date: string;
  amount: number;
  gegenpartei: string;
  text: string;
  /** Steuerschlüssel, oder das Automatikkonto, wenn die Buchung keinen trägt */
  womit: { art: "schluessel" | "konto"; wert: string };
  vorschlag: DatevRcFall | null;
  /** Fall, mit dem gebucht wird: angegeben, sonst der Vorschlag */
  fall: DatevRcFall | null;
}

/** 94 und 91 gelten für jeden Tatbestand, 501/502 lassen den Fall offen */
const OHNE_FALL = new Set(["94", "91", "501", "502"]);

const FALL_JE_SCHLUESSEL: Record<string, DatevRcFall> = { "506": "eu", "507": "eu", "511": "drittland", "512": "drittland" };

/** „Leistungen eines im Ausland ansässigen Unternehmers“ mit 19 %, im SKR03 und im SKR04 */
const FALL_JE_KONTO: Record<string, DatevRcFall> = { "3125": "drittland", "5925": "drittland" };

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
  const sachverhaltEu = OHNE_FALL.has(key) && !key.startsWith("50") && (b.raw["Sachverhalt L+L"] ?? "").trim() === SACHVERHALT_EU;
  return {
    externalId,
    date: b.date,
    amount: b.amount,
    gegenpartei: datevInfo(b.raw).Gegenpartei?.trim() ?? "",
    text: b.text.trim(),
    womit: key ? { art: "schluessel", wert: key } : { art: "konto", wert: konto },
    vorschlag: (key ? (sachverhaltEu ? "eu" : FALL_JE_SCHLUESSEL[key]) : FALL_JE_KONTO[konto]) ?? null,
  };
}

/**
 * Lässt sich der Tatbestand als „eu“ oder „drittland“ buchen? Die übrigen Schlüssel (516 bis 572, etwa Umsätze nach dem
 * Grunderwerbsteuergesetz mit Kz 73/74) meinen andere Tatbestände; mit einem der beiden Fälle stünden sie in der falschen Kennzahl.
 */
export function rcFallMoeglich({ womit }: Pick<DatevRcBuchung, "womit">): boolean {
  return womit.art === "konto" || OHNE_FALL.has(womit.wert) || womit.wert in FALL_JE_SCHLUESSEL;
}
