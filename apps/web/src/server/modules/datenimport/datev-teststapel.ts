import { kalenderjahr } from "@haben/core";
import type { ExportPart } from "@haben/import";
import { type DatevTestkopf, type DatevTestzeile, datevTestdatei, TEST_PDF } from "@haben/import/datev-testdatei";
import { zipSync } from "fflate";

/* Erfundene Buchungen für die Tests des Buchens: ein kleines Jahr einer Kanzlei und ein BuchhaltungsButler-Export über zwei Jahre */

export const KONTEN = {
  SKR03: { bank: "1200", kapital: "0800", erloes: "8400", buero: "4930", software: "4964", gebuehr: "4970", debitor: "10001", kreditor: "70001" },
  SKR04: { bank: "1800", kapital: "2900", erloes: "4400", buero: "6815", software: "6837", gebuehr: "6855", debitor: "10001", kreditor: "70001" },
} as const;
export type Rahmen = keyof typeof KONTEN;

/** `datum` als JJJJ-MM-TT */
export type StapelZeile = DatevTestzeile & { datum: string };

/**
 * Ein kleines Jahr: Umsatz 1.000, Bürobedarf 100, Software aus dem Ausland 200 (511) und zweimal dieselbe Kontogebühr von 5
 * am selben Tag. Ergebnis 690, Zahllast 190 − 19 = 171.
 */
export function kleinesJahr(jahr: number, kr: Rahmen = "SKR03"): StapelZeile[] {
  const { bank: konto, erloes, buero, software, gebuehr } = KONTEN[kr];
  const kontogebuehr = { betrag: "5,00", konto, gegen: gebuehr, datum: `${jahr}-03-31`, text: "Kontogebühr" };
  return [
    { betrag: "1190,00", sh: "S", konto, gegen: erloes, bu: "3", datum: `${jahr}-02-10`, belegfeld1: `RE-${jahr}-1`, text: "Musterkunde GmbH" },
    { betrag: "119,00", konto, gegen: buero, bu: "9", datum: `${jahr}-02-12`, belegfeld1: "4711", text: "Papierhaus" },
    { betrag: "200,00", konto, gegen: software, bu: "511", datum: `${jahr}-03-05`, belegfeld1: "INV-9", text: "Cloudwerk Inc." },
    kontogebuehr,
    kontogebuehr,
  ];
}

export type BhbZeile = StapelZeile & { nr: number; gegenpartei?: string; ohneBeleg?: boolean };

/**
 * 2024: Kapital 25.000, Umsatz 1.000, Bürobedarf 100 und Software 200 (511); 2025: Umsatz 500, Software 100 (94, laut
 * Sachverhalt EU) und 60 (511, Anbieter aus Irland). Netto, dazu 19 %.
 */
export function bhbZeilen(kr: Rahmen = "SKR03"): BhbZeile[] {
  const k = KONTEN[kr];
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

/** Ohne Angabe im Kopf ganze Kalenderjahre und kein Kontenrahmen, den BuchhaltungsButler nicht nennt */
export function bhbStapel(zeilen: readonly BhbZeile[], kopf: DatevTestkopf = {}, konto: string = KONTEN.SKR03.bank): Uint8Array {
  const jahre = zeilen.map((z) => kalenderjahr(z.datum)).sort();
  return datevTestdatei(
    zeilen.map(({ gegenpartei, ohneBeleg, ...z }) => ({
      konto,
      text: `Buchung ${z.nr}`,
      periode: z.datum.split("-").reverse().join(""),
      info: { URL: ohneBeleg ? undefined : `https://bb.example/${z.nr}.pdf`, Gegenpartei: gegenpartei ?? "" },
      ...z,
    })),
    { wjBeginn: `${jahre[0]}0101`, bis: `${jahre.at(-1)}1231`, skr: "", ...kopf },
  );
}

export const alsDatei = (bytes: Uint8Array): ExportPart[] => [{ name: "EXTF_Buchungsstapel.csv", bytes }];

export function bhbExport(zeilen = bhbZeilen(), kopf?: DatevTestkopf, konto?: string, pdf: (z: BhbZeile) => Uint8Array = () => TEST_PDF): ExportPart[] {
  const belege = zeilen.filter((z) => !z.ohneBeleg).map((z) => [`Belege/${z.nr}.pdf`, pdf(z)] as const);
  return [{ name: "export.zip", bytes: zipSync({ "EXTF_Buchungsstapel.csv": bhbStapel(zeilen, kopf, konto), ...Object.fromEntries(belege) }) }];
}
