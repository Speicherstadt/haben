import type { DocumentAttachment, DocumentElement, EInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { bgName, btName } from "./e-rechnung-begriffe.ts";
import { codeText, kennungsart, waehrungszeichen } from "./e-rechnung-codes.ts";
import { ohneMarken, tooltip } from "./e-rechnung-marke.ts";
import { formatIban } from "./format.ts";
import { STEUERSAETZE, verschoben, zusammengefasst } from "./e-rechnung-zeilen.ts";

export interface ERechnungZeile {
  name: string;
  wert: string;
  /** Nummer nach EN 16931, etwa „BT-1“ */
  bt?: string;
}

export interface ERechnungAbschnitt {
  titel: string;
  bg?: string;
  zeilen: ERechnungZeile[];
  abschnitte: ERechnungAbschnitt[];
  /** Zeilen ohne Namen, etwa eine Anschrift */
  text?: string[];
  positionen?: ERechnungPosition[];
  /** Beträge rechtsbündig wie auf einer Rechnung */
  summen?: true;
  /** Steht zugeklappt, daneben diese Auskunft */
  kurz?: string;
}

export interface ERechnungPosition {
  nummer: string;
  name: string;
  betrag: string;
  /** Menge, Einzelpreis und Steuersatz */
  rechnung: string;
  weitere: string[];
}

export interface ERechnungAnhang {
  name: string;
  /** Kennung der Unterlage (BT-122), wenn sie nicht schon als Name dient */
  kennung?: string;
  beschreibung?: string;
  adresse?: string;
  /** Angaben der Unterlage, für die die Liste kein eigenes Feld hat */
  weitere?: string[];
  /** Größe der Datei in Byte; fehlt, wenn die Rechnung nur eine Adresse nennt */
  groesse?: number;
}

export interface ERechnungAnsicht {
  alles: ERechnungAbschnitt;
  anhaenge: ERechnungAnhang[];
  /** Geschäftsprozess und Spezifikation (BG-2), für Leser zuletzt */
  prozess: ERechnungAbschnitt[];
  /** MINIMUM und BASIC-WL sind keine E-Rechnung im Sinne des § 14 UStG (BMF 15.10.2024, Rn. 30) */
  keineERechnung: boolean;
  gekuerzt: boolean;
}

/** Mehr Angaben zeigt keine Seite mehr sinnvoll an; die Datei bleibt vollständig abrufbar */
export const MAX_ANGABEN = 20_000;
/** Namen und Werte zusammen; ein Absender bläht die Antwort sonst mit wenigen langen Angaben auf */
const MAX_ZEICHEN = 1_000_000;
/** Ein längerer Pfad aus Elementnamen wird gekürzt, er steht in jeder Zeile seines Zweigs */
const MAX_NAME = 200;
/** Längere Zahlen bleiben, wie sie sind: Die Ausdrücke zum Gliedern laufen quadratisch */
const MAX_ZIFFERN = 40;

const DATEN = new Set(["BT-2", "BT-7", "BT-9", "BT-26", "BT-72", "BT-73", "BT-74", "BT-134", "BT-135"]);
const BETRAEGE = new Set(
  [92, 93, 99, 100, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 131, 136, 137, 141, 142, 146, 147, 148].map((n) => `BT-${n}`),
);

const PROZENTE = new Set([...STEUERSAETZE, "BT-94", "BT-101", "BT-138", "BT-143"]);
const MENGEN = new Set(["BT-129", "BT-149"]);

/** Eine Dezimalzahl mit Tausenderpunkt und Komma, als Text und damit ohne Rundung */
function deutscheZahl(wert: string, nachkomma: (stellen: string) => string): string {
  const zahl = /^(-?)(\d+)(?:\.(\d+))?$/.exec(wert);
  if (wert.length > MAX_ZIFFERN || !zahl) return wert;
  const [, vorzeichen, ganz = "", nach = ""] = zahl;
  const stellen = nachkomma(nach);
  return `${vorzeichen}${ganz.replace(/\B(?=(\d{3})+$)/g, ".")}${stellen ? "," : ""}${stellen}`;
}

/** Datum, Betrag, Menge und Prozentsatz deutsch, ohne Zahlen umzurechnen, Codes mit Namen; alles andere, wie es in der Rechnung steht */
export function angabeText(term: string | undefined, wert: string, element?: string): string {
  if (!term) return codeText(term, wert, element);
  if (DATEN.has(term)) {
    const datum = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(wert);
    return datum ? `${datum[3]}.${datum[2]}.${datum[1]}` : wert;
  }
  // IBAN des Empfängers und des belasteten Kontos zum Abgleichen in Vierergruppen
  if ((term === "BT-84" || term === "BT-91") && /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(wert)) return formatIban(wert);
  // Ohne Nullen am Ende, sonst stünden „19,00 %“ und „19 %“ nebeneinander
  if (PROZENTE.has(term)) return /^-?\d+(\.\d+)?$/.test(wert) ? `${deutscheZahl(wert, (nach) => nach.replace(/0+$/, ""))} %` : wert;
  // Beträge mit mindestens zwei Nachkommastellen, Mengen ohne die Nullen am Ende
  if (BETRAEGE.has(term)) return deutscheZahl(wert, (nach) => nach.padEnd(2, "0"));
  if (MENGEN.has(term)) return deutscheZahl(wert, (nach) => nach.replace(/0+$/, ""));
  return codeText(term, wert);
}

/** Währungen der Rechnung (BT-5) und der Steuer in Buchungswährung (BT-6) */
interface Waehrungen {
  rechnung?: string | undefined;
  buchung?: string | undefined;
}

/** Währungszeichen eines Betrags: der an ihm genannten Währung, sonst der Rechnungswährung */
function waehrungVon(element: DocumentElement, waehrungen: Waehrungen): string | undefined {
  if (!BETRAEGE.has(element.term ?? "")) return undefined;
  const genannt = element.attributes.currencyID ?? (element.term === "BT-111" ? waehrungen.buchung : waehrungen.rechnung);
  const code = genannt === undefined ? undefined : ohneMarken(genannt);
  // Ein Währungscode hat drei Zeichen; längeres stünde hinter jedem Betrag
  return code === undefined || code.length > 3 ? undefined : waehrungszeichen(code);
}

/** Erst die Teile kürzen: Ein Ausschnitt aus dem ganzen Pfad hielte unter Bun je Zeile die volle Länge im Speicher */
const gekuerzterPfad = (teile: string[]): string =>
  teile
    .map((teil) => ohneMarken(teil.slice(0, MAX_NAME)))
    .join(" › ")
    .slice(0, MAX_NAME);

/** Zeilen eines Elements ohne Kinder: sein Wert und seine Attribute. `pfad` benennt, was keine Nummer hat */
function zeilenVon(element: DocumentElement, pfad: string[], waehrungen: Waehrungen): ERechnungZeile[] {
  const waehrung = waehrungVon(element, waehrungen);
  // UBL nennt die Steuerart als TaxScheme/ID, CII als TypeCode
  const steuerschema = element.name === "ID" && pfad.at(-1) === "TaxScheme";
  const typ = element.name === "TypeCode" || element.name === "DocumentTypeCode";
  const artName = steuerschema || (typ && element.value === "VAT") ? "Steuerart" : typ ? "Art der Unterlage" : undefined;
  const name = (element.term && btName(element.term)) || artName || gekuerzterPfad([...pfad, element.name]);
  const zeilen: ERechnungZeile[] = [];
  const zusatz: string[] = waehrung ? [waehrung] : [];
  for (const [attribut, ausDatei] of Object.entries(element.attributes)) {
    const wert = ohneMarken(ausDatei);
    const term = element.attributeTerms?.[attribut];
    if (term) zeilen.push({ name: btName(term) ?? attribut, wert: angabeText(term, wert), bt: term });
    else if (attribut === "currencyID") {
      if (!waehrung) zusatz.push(wert);
    } else if (attribut === "schemeID") zusatz.push(kennungsart(wert));
    else if (attribut !== "format" && element.term !== "BT-125") zusatz.push(`${ohneMarken(attribut)}: ${wert}`);
  }
  // Die Datei eines Anhangs steht bei den Anhängen, nicht als Base64 in der Liste
  const roh = element.term === "BT-125" ? "siehe Anhänge" : element.value && ohneMarken(element.value);
  if (roh !== undefined && roh !== "") {
    const wert = [angabeText(element.term, roh, steuerschema ? "TypeCode" : element.name), ...zusatz].join(" ");
    zeilen.unshift({ name, wert, ...(element.term ? { bt: element.term } : {}) });
  } else if (zusatz.length > 0) zeilen.unshift({ name, wert: zusatz.join(" ") });
  return zeilen;
}

/** Erster Wert einer Angabe, in der Reihenfolge der Datei */
function ersterWert(element: DocumentElement, term: string): string | undefined {
  if (element.term === term) return element.value;
  for (const kind of element.children) {
    const wert = ersterWert(kind, term);
    if (wert !== undefined) return wert;
  }
  return undefined;
}

const hatBetrag = (element: DocumentElement): boolean => BETRAEGE.has(element.term ?? "") || element.children.some(hatBetrag);

/** Was eine andere Angabe schon sagt: Ob Nachlass oder Zuschlag, nennt die Gruppe; das Schema einer Steuernummer ihr Name */
function kinderOhneDoppeltes(element: DocumentElement): DocumentElement[] {
  const nummer = element.name === "PartyTaxScheme" && element.children.some((kind) => kind.name === "CompanyID" && kind.term);
  // Am Preis (BT-147, BT-148) hat der Nachlass keine eigene Gruppe, bei UBL aber denselben Schalter wie dort
  const amPreis = element.name === "AppliedTradeAllowanceCharge" || element.children.some((kind) => kind.term === "BT-147");
  const nachlass = /^BG-(20|21|27|28)$/.test(element.term ?? "") || amPreis;
  return element.children.filter((kind) => !(nummer && kind.name === "TaxScheme") && !(nachlass && kind.name === "ChargeIndicator"));
}

/** Alle Angaben als Abschnitte je Gruppe; Hüllen ohne Gruppe gehen in der umgebenden auf */
function alleAngaben(wurzel: DocumentElement): { alles: ERechnungAbschnitt; gekuerzt: boolean } {
  const waehrungen: Waehrungen = { rechnung: ersterWert(wurzel, "BT-5"), buchung: ersterWert(wurzel, "BT-6") };
  const mitBetraegen = waehrungen.rechnung !== undefined && waehrungen.rechnung.length <= 3 && hatBetrag(wurzel);
  const alles: ERechnungAbschnitt = { titel: "Rechnung", zeilen: [], abschnitte: [] };
  const stand = { rest: MAX_ANGABEN, zeichen: MAX_ZEICHEN, gekuerzt: false };
  function sammeln(element: DocumentElement, ziel: ERechnungAbschnitt, pfad: string[]) {
    if (stand.rest <= 0 || stand.zeichen <= 0) {
      stand.gekuerzt = true;
      return;
    }
    const gruppe = element.term?.startsWith("BG-") ? bgName(element.term) : undefined;
    if (element.children.length === 0) {
      // Die Währung steht hinter jedem Betrag, eine eigene Zeile braucht sie dann nicht
      if (element.term === "BT-5" && mitBetraegen) return;
      const zeilen = zeilenVon(element, pfad, waehrungen);
      stand.rest -= zeilen.length;
      stand.zeichen -= zeilen.reduce((summe, zeile) => summe + zeile.name.length + zeile.wert.length, 0);
      ziel.zeilen.push(...zeilen);
      return;
    }
    if (!gruppe || !element.term) {
      for (const kind of kinderOhneDoppeltes(element)) sammeln(kind, ziel, [...pfad, element.name]);
      return;
    }
    const inneres: ERechnungAbschnitt = { titel: gruppe, bg: element.term, zeilen: [], abschnitte: [] };
    ziel.abschnitte.push(inneres);
    stand.rest -= 1;
    for (const kind of kinderOhneDoppeltes(element)) sammeln(kind, inneres, []);
  }
  for (const kind of wurzel.children) sammeln(kind, alles, []);
  return { alles: zusammengefasst(alles), gekuerzt: stand.gekuerzt };
}

/** Mehr Anhänge hat keine Rechnung; zehntausende legten den Browser lahm */
const MAX_ANHAENGE = 500;

/** Was die Liste der Anhänge selbst zeigt: Kennung, Beschreibung, Adresse, Datei und die übliche Art „916“ */
const inDerListe = (zeile: ERechnungZeile) =>
  /^BT-12[2-5]$/.test(zeile.bt ?? "") || (zeile.name === "Art der Unterlage" && tooltip(zeile.wert).endsWith("(916)"));

/** Ein Anhang der Rechnung samt dem, was seine Gruppe (BG-24) sonst noch sagt */
function anhang(datei: DocumentAttachment, nr: number, gruppe: ERechnungAbschnitt | undefined): ERechnungAnhang {
  const [name, kennung, beschreibung, adresse] = [datei.filename, datei.id, datei.description, datei.uri].map((wert) => ohneMarken(wert ?? ""));
  const ergebnis: ERechnungAnhang = { name: name || kennung || `Anhang ${nr + 1}` };
  if (kennung && kennung !== ergebnis.name) ergebnis.kennung = kennung;
  const weitere = gruppe?.zeilen.filter((zeile) => !inDerListe(zeile)).map((zeile) => `${zeile.name}: ${zeile.wert}`);
  if (weitere?.length) ergebnis.weitere = weitere;
  if (beschreibung) ergebnis.beschreibung = beschreibung;
  if (adresse) ergebnis.adresse = adresse;
  if (datei.content) ergebnis.groesse = datei.content.byteLength;
  return ergebnis;
}

/** Reihenfolge der Gruppen für Leser; was fehlt, folgt dahinter in der Reihenfolge der Datei */
const REIHENFOLGE = [1, 3, 4, 11, 7, 25, 20, 21, 23, 22, 16, 10, 13, 14].map((n) => `BG-${n}`);
const rang = ({ bg }: ERechnungAbschnitt) => {
  const stelle = REIHENFOLGE.indexOf(bg ?? "");
  return stelle === -1 ? REIHENFOLGE.length : stelle;
};

/** Die Ansicht einer E-Rechnung, allein aus ihrem XML */
export function eRechnungAnsicht(dokument: EInvoiceDocument): ERechnungAnsicht {
  const profil = ersterWert(dokument.root, "BT-24")?.toLowerCase() ?? "";
  const { alles: gelesen, gekuerzt } = alleAngaben(dokument.root);
  // CII nennt den Verwendungszweck außerhalb der Zahlung, UBL die Umsatzsteuer außerhalb der Summen
  const alles = verschoben(verschoben(gelesen, ["BT-83"], "BG-16"), ["BT-110", "BT-111"], "BG-22");
  const prozess = alles.abschnitte.filter((abschnitt) => abschnitt.bg === "BG-2");
  // Unterlagen (BG-24) stehen nur einmal da, in der Liste der Anhänge
  const unterlagen = alles.abschnitte.filter((abschnitt) => abschnitt.bg === "BG-24");
  alles.abschnitte = alles.abschnitte.filter((abschnitt) => abschnitt.bg !== "BG-2" && abschnitt.bg !== "BG-24").sort((a, b) => rang(a) - rang(b));
  // UBL hat für den Prozess keine Gruppe, seine Angaben stehen dort lose im Kopf
  const istProzess = (zeile: ERechnungZeile) => zeile.bt === "BT-23" || zeile.bt === "BT-24";
  const lose = alles.zeilen.filter(istProzess);
  if (lose.length > 0) prozess.push({ titel: "Prozess", bg: "BG-2", zeilen: lose, abschnitte: [] });
  alles.zeilen = alles.zeilen.filter((zeile) => !istProzess(zeile));
  return {
    alles,
    prozess,
    gekuerzt: gekuerzt || dokument.attachments.length > MAX_ANHAENGE,
    anhaenge: dokument.attachments.slice(0, MAX_ANHAENGE).map((datei, nr) => anhang(datei, nr, unterlagen[nr])),
    keineERechnung: /:(minimum|basicwl)$/.test(profil),
  };
}
