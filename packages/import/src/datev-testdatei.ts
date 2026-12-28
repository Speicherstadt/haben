/* Erfundene DATEV-Buchungsstapel für Tests */

export const TEST_PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF");

export interface DatevTestzeile {
  betrag?: string;
  sh?: "S" | "H";
  wkz?: string;
  konto?: string;
  gegen?: string;
  bu?: string;
  /** JJJJ-MM-TT, TTMM oder TTMMJJJJ */
  datum?: string;
  text?: string;
  belegfeld1?: string;
  /** GUID im Beleglink */
  beleglink?: string;
  kost?: string;
  guid?: string;
  /** Generalumkehr, „1“ oder „G“ */
  gu?: string;
  /** Datum Zuord. Steuerperiode, TTMMJJJJ */
  periode?: string;
  sachverhalt?: string;
  /** Buchungsnummer in der Beleginfo, wie bei BuchhaltungsButler */
  nr?: string | number;
  /** Weitere Beleginfo nach Art */
  info?: Record<string, string | undefined>;
}

export interface DatevTestkopf {
  /** JJJJMMTT */
  wjBeginn?: string;
  von?: string;
  bis?: string;
  skr?: string;
  sachkontenlaenge?: string;
  /** Zeitstempel, bei jedem Herunterladen ein anderer (JJJJMMTTHHMMSSFFF) */
  erzeugt?: string;
}

function spalten(z: DatevTestzeile): Record<string, string> {
  const info = Object.entries({ Buchungsnummer: z.nr?.toString(), ...z.info }).filter((e): e is [string, string] => e[1] !== undefined);
  return {
    "Umsatz (ohne Soll/Haben-Kz)": z.betrag ?? "119,00",
    "Soll/Haben-Kennzeichen": z.sh ?? "H",
    "WKZ Umsatz": z.wkz ?? "EUR",
    Konto: z.konto ?? "1200",
    "Gegenkonto (ohne BU-Schlüssel)": z.gegen ?? "4930",
    "BU-Schlüssel": z.bu ?? "",
    Belegdatum: (z.datum ?? "1503").replace(/^\d{4}-(\d\d)-(\d\d)$/, "$2$1"),
    "Belegfeld 1": z.belegfeld1 ?? "",
    Buchungstext: z.text ?? "Buchung",
    Beleglink: z.beleglink ? `BEDI "${z.beleglink}"` : "",
    "KOST1 - Kostenstelle": z.kost ?? "",
    "Buchungs GUID": z.guid ?? "",
    "Generalumkehr (GU)": z.gu ?? "",
    "Datum Zuord. Steuerperiode": z.periode ?? "",
    "Sachverhalt L+L": z.sachverhalt ?? "",
    ...Object.fromEntries(info.flatMap(([art, inhalt], i) => [[`Beleginfo - Art ${i + 1}`, art] as const, [`Beleginfo - Inhalt ${i + 1}`, inhalt] as const])),
  };
}

/** Buchungsstapel für 2025, je Zeile ohne Angaben 119,00 € am 15.03. von Bank an Bürobedarf (SKR03) */
export function datevTestdatei(
  zeilen: readonly DatevTestzeile[],
  { wjBeginn = "20250101", von = wjBeginn, bis = wjBeginn.replace(/\d{4}$/, "1231"), skr = "03", sachkontenlaenge = "4", erzeugt = "" }: DatevTestkopf = {},
): Uint8Array {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 5: erzeugt });
  Object.assign(kopf, { 12: wjBeginn, 13: sachkontenlaenge, 14: von, 15: bis, 21: "EUR", 26: skr });
  const rows = zeilen.map(spalten);
  const titel = [...new Set(rows.flatMap(Object.keys))];
  const csv = [kopf, titel, ...rows.map((r) => titel.map((t) => r[t] ?? ""))];
  return new TextEncoder().encode(csv.map((r) => r.map((f) => `"${f.replaceAll('"', '""')}"`).join(";")).join("\r\n"));
}
