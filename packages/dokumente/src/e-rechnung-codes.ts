/*
 * Lesbare Namen der Codes in E-Rechnungen: Rechnungsart (UNTDID 1001), Zahlungsart (UNTDID 4461), Steuerkategorie
 * (UNTDID 5305), Einheit (UN/ECE Rec. 20 und 21), Art der Kennung (EAS), Länder und Währungen (ISO). Was hier fehlt,
 * zeigt die Ansicht, wie es in der Rechnung steht.
 */

type Liste = Record<string, string>;

const RECHNUNGSART: Liste = {
  "71": "Zahlungsaufforderung",
  "80": "Belastungsanzeige zu Waren oder Leistungen",
  "81": "Gutschriftsanzeige",
  "82": "Abrechnung von Leistungen",
  "84": "Belastungsanzeige",
  "326": "Teilrechnung",
  "380": "Rechnung",
  "381": "Gutschrift",
  "383": "Belastungsanzeige",
  "384": "Berichtigte Rechnung",
  "386": "Vorauszahlungsrechnung",
  "389": "Selbst ausgestellte Rechnung (Gutschriftverfahren)",
  "751": "Rechnungsangaben für die Buchhaltung",
  "875": "Abschlagsrechnung Bau",
  "876": "Teilschlussrechnung Bau",
  "877": "Schlussrechnung Bau",
};

const ZAHLUNGSART: Liste = {
  "1": "Nicht festgelegt",
  "10": "Bar",
  "20": "Scheck",
  "30": "Überweisung",
  "31": "Lastschrift",
  "42": "Überweisung auf ein Konto",
  "48": "Karte",
  "49": "Lastschrift",
  "54": "Kreditkarte",
  "55": "Debitkarte",
  "57": "Vorab vereinbartes Zahlungsmittel",
  "58": "SEPA-Überweisung",
  "59": "SEPA-Lastschrift",
  "68": "Online-Zahlungsdienst",
  "97": "Verrechnung",
  ZZZ: "Vereinbart",
};

const STEUERKATEGORIE: Liste = {
  S: "Regelsatz",
  Z: "Nullsatz",
  E: "Steuerbefreit",
  AE: "Steuerschuld beim Leistungsempfänger",
  K: "Innergemeinschaftliche Lieferung",
  G: "Ausfuhr, steuerfrei",
  O: "Nicht steuerbar",
  L: "Kanarische Inseln (IGIC)",
  M: "Ceuta und Melilla (IPSI)",
  B: "Split Payment (Italien)",
};

const EINHEIT: Liste = {
  C62: "Einheit",
  H87: "Stück",
  EA: "je",
  HUR: "Stunde",
  MIN: "Minute",
  SEC: "Sekunde",
  DAY: "Tag",
  WEE: "Woche",
  MON: "Monat",
  QAN: "Quartal",
  ANN: "Jahr",
  LS: "pauschal",
  SET: "Satz",
  PR: "Paar",
  XPP: "Stück (Verpackung)",
  XBX: "Karton",
  XPK: "Paket",
  GRM: "Gramm",
  KGM: "Kilogramm",
  TNE: "Tonne",
  MMT: "Millimeter",
  CMT: "Zentimeter",
  MTR: "Meter",
  KMT: "Kilometer",
  MTK: "Quadratmeter",
  MTQ: "Kubikmeter",
  MLT: "Milliliter",
  LTR: "Liter",
  KWH: "Kilowattstunde",
  MWH: "Megawattstunde",
  P1: "Prozent",
};

const KENNUNGSART: Liste = {
  EM: "E-Mail",
  VA: "USt-IdNr.",
  FC: "Steuernummer",
  "0060": "D-U-N-S",
  "0088": "GLN",
  "0184": "DK-CVR",
  "0204": "Leitweg-ID",
  "9930": "USt-IdNr. (DE)",
};

const STEUERART: Liste = { VAT: "Umsatzsteuer" };
const UNTERLAGE: Liste = { "50": "Ausschreibung oder Projekt", "130": "Abgerechnetes Objekt", "916": "Ergänzende Unterlage" };

const laender = new Intl.DisplayNames("de", { type: "region", fallback: "none" });
const waehrungen = new Intl.DisplayNames("de", { type: "currency", fallback: "none" });
const iso = (namen: Intl.DisplayNames, muster: RegExp) => (code: string) => (muster.test(code) ? namen.of(code) : undefined);
const aus = (liste: Liste) => (code: string) => (Object.hasOwn(liste, code) ? liste[code] : undefined);

const JE_ANGABE: Record<string, (code: string) => string | undefined> = {
  "BT-3": aus(RECHNUNGSART),
  "BT-81": aus(ZAHLUNGSART),
  ...Object.fromEntries(["BT-95", "BT-102", "BT-118", "BT-151"].map((term) => [term, aus(STEUERKATEGORIE)])),
  ...Object.fromEntries(["BT-130", "BT-150"].map((term) => [term, aus(EINHEIT)])),
  ...Object.fromEntries(["BT-40", "BT-55", "BT-69", "BT-80", "BT-159"].map((term) => [term, iso(laender, /^[A-Z]{2}$/)])),
  "BT-5": iso(waehrungen, /^[A-Z]{3}$/),
  "BT-6": iso(waehrungen, /^[A-Z]{3}$/),
};

const mitCode = (name: string | undefined, code: string) => (name ? `${name} (${code})` : code);

/** Code einer Angabe als „Name (Code)“; `element` hilft bei Codes ohne BT-Nummer */
export function codeText(term: string | undefined, wert: string, element?: string): string {
  if (term) return mitCode(JE_ANGABE[term]?.(wert), wert);
  if (element === "TypeCode" || element === "DocumentTypeCode") return mitCode(aus(STEUERART)(wert) ?? aus(UNTERLAGE)(wert), wert);
  return wert;
}

/** schemeID hinter einer Kennung: „· E-Mail (EM)“, unbekannt „· Art 0199“ */
export const kennungsart = (code: string): string => {
  const name = aus(KENNUNGSART)(code);
  return name ? `· ${name} (${code})` : `· Art ${code}`;
};

/** Zeichen einer Währung wie im Deutschen üblich („€“, „$“, „£“), ohne eigenes Zeichen ihr Code („CHF“) */
export function waehrungszeichen(code: string): string {
  if (!/^[A-Z]{3}$/.test(code)) return code;
  const teile = new Intl.NumberFormat("de-DE", { style: "currency", currency: code }).formatToParts(0);
  return teile.find((teil) => teil.type === "currency")?.value ?? code;
}
