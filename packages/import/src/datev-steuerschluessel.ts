import type { DatevSteuersatz } from "./datev-automatikkonten.ts";

/*
 * Steuerschlüssel im Feld BU-Schlüssel des Buchungsstapels. Quelle: DATEV, Steuerschlüssel-Tabelle SKR03/SKR04
 * (Dok.-Nr. 0907055, https://apps.datev.de/help-center/documents/0907055) mit der Excel-Tabelle „Verfügbare Steuerschlüssel
 * 2027“; 2027 ohne Änderung zu 2026. Seit 2018 gibt es neben den ein- und zweistelligen drei- und vierstellige Schlüssel für
 * dieselben Sachverhalte (401 wie 9), beide dürfen im selben Stapel stehen.
 *
 * Nur die Schlüssel mit 7 oder 19 %, deren Steuer DATEV auf ein Standard-Steuerkonto bucht, teilt Haben ab. Schlüssel ohne
 * Steuer (steuerfrei, nicht steuerbar, Leistungserbringer nach § 13b) lassen den Betrag, wie er ist. Alle anderen (wählbarer
 * oder anderer Satz, aufzuteilende Vorsteuer, ohne Vorsteuerabzug, § 13a, Land- und Forstwirtschaft, EU-Steuersätze) kennt
 * Haben nicht: Der Betrag bleibt brutto und der Abschluss nennt den Schlüssel.
 */
const STEUER: [DatevSteuersatz, string][] = [
  [{ art: "ust", rate: 1900 }, "3 13 101 111 121 131 141 221 226"],
  [{ art: "ust", rate: 700 }, "2 12 102 112 122 132 142 222 227"],
  [{ art: "vorsteuer", rate: 1900 }, "9 401"],
  [{ art: "vorsteuer", rate: 700 }, "8 402"],
  // § 13b Leistungsempfänger: 94 und 91 für alle Tatbestände, 501 bis 572 je Tatbestand (x01, x06, x11 … 19 %; x02, x07 … 7 %)
  [{ art: "13b", rate: 1900 }, "94 501 506 511 516 521 526 531 536 541 546 551 556 561 566 571"],
  [{ art: "13b", rate: 700 }, "91 502 507 512 517 522 527 532 537 542 547 552 557 562 567 572"],
  [{ art: "ige", rate: 1900 }, "19 701"],
  [{ art: "ige", rate: 700 }, "18 702"],
];

const SCHLUESSEL = new Map(STEUER.flatMap(([satz, liste]) => liste.split(" ").map((s) => [s, satz] as const)));

const OHNE_STEUER = new Set(
  "1 11 46 47 171 172 173 174 181 182 183 184 185 191 200 201 202 230 231 232 233 234 235 236 237 260 269 270 490 708 709 781 783".split(" "),
);

/**
 * Was der BU-Schlüssel einer Buchung bedeutet: ein Steuersatz, „automatik“ (kein Schlüssel, die Automatikkonten rechnen),
 * „aufhebung“ (40, Aufhebung der Automatik), „ohne“ (Schlüssel ohne Steuer) oder null für einen Schlüssel, den Haben nicht
 * kennt. Eine 5 vor einem dreistelligen Schlüssel ist der Buchungsschlüssel „Minderung der Bemessungsgrundlage“ (5401,
 * 5009); DATEV rechnet die Steuer wie beim Schlüssel dahinter, 5000 nur mit der Automatik.
 */
export function datevSteuerschluessel(buKey: string): DatevSteuersatz | "automatik" | "aufhebung" | "ohne" | null {
  const key = buKey.trim().replace(/^0+/, "");
  if (key === "") return "automatik";
  if (key === "40") return "aufhebung";
  if (/^5\d{3}$/.test(key)) {
    const rest = key.slice(1).replace(/^0+/, "");
    if (rest === "") return "automatik";
    return SCHLUESSEL.get(rest) ?? (OHNE_STEUER.has(rest) ? "ohne" : null);
  }
  return SCHLUESSEL.get(key) ?? (OHNE_STEUER.has(key) ? "ohne" : null);
}
