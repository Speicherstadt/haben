import { kalenderjahr } from "@haben/core";
import { zipSync } from "fflate";

/* Erfundener BuchhaltungsButler-Export über zwei Jahre für die Tests des Buchens, in SKR03 und SKR04 */

const TITEL = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "WKZ Umsatz",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Buchungstext",
  "Beleginfo - Art 1",
  "Beleginfo - Inhalt 1",
  "Beleginfo - Art 2",
  "Beleginfo - Inhalt 2",
  "Beleginfo - Art 3",
  "Beleginfo - Inhalt 3",
  "Datum Zuord. Steuerperiode",
  "Sachverhalt L+L",
];
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF");

export const BHB_KONTEN = {
  SKR03: { bank: "1200", kapital: "0800", erloes: "8400", buero: "4930", software: "4964" },
  SKR04: { bank: "1800", kapital: "2900", erloes: "4400", buero: "6815", software: "6837" },
} as const;

export interface BhbZeile {
  nr: number;
  /** JJJJ-MM-TT */
  datum: string;
  betrag: string;
  sh?: "S" | "H";
  konto?: string;
  gegen: string;
  bu?: string;
  gegenpartei?: string;
  sachverhalt?: string;
  ohneBeleg?: boolean;
}

/**
 * 2024: Kapital 25.000, Umsatz 1.000, Bürobedarf 100 und Software 200 (511); 2025: Umsatz 500, Software 100 (94, laut
 * Sachverhalt EU) und 60 (511, Anbieter aus Irland). Netto, dazu 19 %.
 */
export function bhbZeilen(kr: keyof typeof BHB_KONTEN): BhbZeile[] {
  const k = BHB_KONTEN[kr];
  return [
    { nr: 1, datum: "2024-01-02", betrag: "25000,00", sh: "S", gegen: k.kapital, gegenpartei: "Stammkapital", ohneBeleg: true },
    { nr: 2, datum: "2024-03-15", betrag: "1190,00", sh: "S", gegen: k.erloes, bu: "3", gegenpartei: "Musterkunde GmbH" },
    { nr: 3, datum: "2024-04-02", betrag: "119,00", gegen: k.buero, bu: "9", gegenpartei: "Papierhaus" },
    { nr: 4, datum: "2024-06-12", betrag: "200,00", gegen: k.software, bu: "511", gegenpartei: "Cloudwerk Inc." },
    { nr: 5, datum: "2025-01-10", betrag: "595,00", sh: "S", gegen: k.erloes, bu: "3", gegenpartei: "Musterkunde GmbH" },
    { nr: 6, datum: "2025-02-14", betrag: "100,00", gegen: k.software, bu: "94", sachverhalt: "7", gegenpartei: "Nordic Apps Oy" },
    { nr: 7, datum: "2025-03-03", betrag: "60,00", gegen: k.software, bu: "511", gegenpartei: "Emerald Software Ltd." },
  ];
}

/** `erzeugt`: Zeitstempel im Kopf, bei jedem Herunterladen ein anderer (JJJJMMTTHHMMSSFFF) */
export function bhbStapel(kr: keyof typeof BHB_KONTEN, zeilen: BhbZeile[], erzeugt = ""): Uint8Array {
  const jahre = zeilen.map((z) => String(kalenderjahr(z.datum))).sort();
  const kopf = Array.from({ length: 30 }, () => "");
  // Ohne Kontenrahmen im Kopf, wie BuchhaltungsButler
  Object.assign(kopf, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 5: erzeugt, 12: `${jahre[0]}0101`, 13: "4", 14: `${jahre[0]}0101` });
  Object.assign(kopf, { 15: `${jahre.at(-1)}1231`, 21: "EUR" });
  const rows = zeilen.map((z) => {
    const [jahr, monat, tag] = z.datum.split("-");
    const beleg = z.ohneBeleg ? ["", ""] : ["URL", `https://bb.example/${z.nr}.pdf`];
    const info = ["Buchungsnummer", String(z.nr), ...beleg, "Gegenpartei", z.gegenpartei ?? ""];
    const konto = z.konto ?? BHB_KONTEN[kr].bank;
    return [
      z.betrag,
      z.sh ?? "H",
      "EUR",
      konto,
      z.gegen,
      z.bu ?? "",
      `${tag}${monat}`,
      `Buchung ${z.nr}`,
      ...info,
      `${tag}${monat}${jahr}`,
      z.sachverhalt ?? "",
    ];
  });
  return new TextEncoder().encode([kopf, TITEL, ...rows].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n"));
}

export function bhbExport(
  kr: keyof typeof BHB_KONTEN,
  zeilen = bhbZeilen(kr),
  pdf: (z: BhbZeile) => Uint8Array = () => PDF,
  erzeugt = "",
): { name: string; bytes: Uint8Array }[] {
  const belege = zeilen.filter((z) => !z.ohneBeleg).map((z) => [`Belege/${z.nr}.pdf`, pdf(z)] as const);
  return [{ name: "export.zip", bytes: zipSync({ "EXTF_Buchungsstapel.csv": bhbStapel(kr, zeilen, erzeugt), ...Object.fromEntries(belege) }) }];
}
