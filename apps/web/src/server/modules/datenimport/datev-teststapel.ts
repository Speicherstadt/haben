/* Erfundene DATEV-Buchungsstapel, wie eine Kanzlei oder ein anderes Programm sie liefert: ohne Buchungsnummer in der Beleginfo */

export const KONTEN = {
  SKR03: { bank: "1200", kapital: "0800", erloes: "8400", buero: "4930", software: "4964", gebuehr: "4970", debitor: "10001", kreditor: "70001" },
  SKR04: { bank: "1800", kapital: "2900", erloes: "4400", buero: "6815", software: "6837", gebuehr: "6855", debitor: "10001", kreditor: "70001" },
} as const;
export type Rahmen = keyof typeof KONTEN;

export interface StapelZeile {
  betrag: string;
  sh?: "S" | "H";
  wkz?: string;
  konto: string;
  gegen: string;
  bu?: string;
  /** JJJJ-MM-TT */
  datum: string;
  nummer?: string;
  text?: string;
  beleglink?: string;
  kost?: string;
  guid?: string;
  /** „1“ oder „G“ */
  gu?: string;
}

const TITEL: [string, (z: StapelZeile) => string][] = [
  ["Umsatz (ohne Soll/Haben-Kz)", (z) => z.betrag],
  ["Soll/Haben-Kennzeichen", (z) => z.sh ?? "H"],
  ["WKZ Umsatz", (z) => z.wkz ?? "EUR"],
  ["Konto", (z) => z.konto],
  ["Gegenkonto (ohne BU-Schlüssel)", (z) => z.gegen],
  ["BU-Schlüssel", (z) => z.bu ?? ""],
  ["Belegdatum", (z) => z.datum.slice(8, 10) + z.datum.slice(5, 7)],
  ["Belegfeld 1", (z) => z.nummer ?? ""],
  ["Buchungstext", (z) => z.text ?? "Buchung"],
  ["Beleglink", (z) => (z.beleglink ? `BEDI ""${z.beleglink}""` : "")],
  ["KOST1 - Kostenstelle", (z) => z.kost ?? ""],
  ["Buchungs GUID", (z) => z.guid ?? ""],
  ["Generalumkehr (GU)", (z) => z.gu ?? ""],
];

export interface StapelKopf {
  jahr: number;
  /** Beginn des Wirtschaftsjahres, JJJJMMTT */
  beginn?: string;
  von?: string;
  bis?: string;
  kr?: Rahmen | "";
  sachkontenlaenge?: string;
}

export function datevStapel(
  zeilen: StapelZeile[],
  { jahr, beginn = `${jahr}0101`, von = beginn, bis = `${jahr}1231`, kr = "SKR03", ...k }: StapelKopf,
): Uint8Array {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 12: beginn, 13: k.sachkontenlaenge ?? "4", 14: von, 15: bis });
  Object.assign(kopf, { 21: "EUR", 26: kr.slice(3) });
  const rows = zeilen.map((z) => TITEL.map(([, wert]) => wert(z)));
  return new TextEncoder().encode([kopf, TITEL.map(([t]) => t), ...rows].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n"));
}

/**
 * Ein kleines Jahr: Umsatz 1.000, Bürobedarf 100, Software aus dem Ausland 200 (511) und zweimal dieselbe Kontogebühr von 5
 * am selben Tag. Ergebnis 690, Zahllast 190 − 19 = 171.
 */
export function kleinesJahr(jahr: number, kr: Rahmen = "SKR03"): StapelZeile[] {
  const k = KONTEN[kr];
  const gebuehr = { betrag: "5,00", konto: k.bank, gegen: k.gebuehr, datum: `${jahr}-03-31`, text: "Kontogebühr" };
  return [
    { betrag: "1190,00", sh: "S", konto: k.bank, gegen: k.erloes, bu: "3", datum: `${jahr}-02-10`, nummer: `RE-${jahr}-1`, text: "Musterkunde GmbH" },
    { betrag: "119,00", konto: k.bank, gegen: k.buero, bu: "9", datum: `${jahr}-02-12`, nummer: "4711", text: "Papierhaus" },
    { betrag: "200,00", konto: k.bank, gegen: k.software, bu: "511", datum: `${jahr}-03-05`, nummer: "INV-9", text: "Cloudwerk Inc." },
    gebuehr,
    gebuehr,
  ];
}
