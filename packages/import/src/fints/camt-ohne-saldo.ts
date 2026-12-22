import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { Statement } from "lib-fints";
import { parseDate } from "../text.ts";
import { fintsCents } from "./map.ts";

/*
 * CAMT.052 ohne Saldo (Bal): Vivid Business schickt solche Berichte (Speicherstadt/haben#2487), jedenfalls für ein leeres
 * Konto ohne Umsätze (#2629); eine Antwort mit Umsätzen darin liegt uns nicht vor. Erlaubt ist beides, in camt.052 ist der
 * Saldo optional (DK, Anlage 3 V26.11, Kap. 7, Tabelle „Salden“, und Kap. 7.2.5, Bal [0..n]). lib-fints verlangt trotzdem
 * einen und wirft "No balance information found in CAMT report" (1.7.0, src/camtParser.ts, parseReport). Liest es solche
 * Berichte einmal selbst, kann der Platzhalter weg.
 *
 * Haben gibt solchen Berichten einen Platzhalter, lässt lib-fints noch einmal lesen und nimmt den Platzhalter wieder heraus. Der
 * Kontostand bleibt so unbekannt. Ein eigener Leser wie camt.ts gäbe Zweck und Sammelbuchungen anders wieder als lib-fints:
 * Derselbe Umsatz bekäme mit und ohne Saldo verschiedene Hashes und stünde doppelt da, sobald die Bank wechselt.
 *
 * lib-fints ergänzt fehlende Angaben still: Betrag 0, Haben, Buchungstag heute. Mit Saldo meldet der Kontostandsabgleich ab
 * dem zweiten Abruf einen falschen Betrag und auch den Umsatz, der mit dem Tag von morgen doppelt käme; ohne fiele es nie auf.
 * In Berichten ohne Saldo müssen die Angaben deshalb dastehen, auch der Buchungstag, den die DK freistellt (Kap. 7.2.6,
 * BookgDt [0..1]); camt.ts verlangt ihn in einer Datei ebenso. Die XML kommt von der Bank: Entities werden nicht aufgelöst,
 * und Fehlertexte nennen nur den Namen des Felds.
 */

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false, processEntities: false, htmlEntities: false });

type Knoten = Record<string, unknown>;

const istKnoten = (wert: unknown): wert is Knoten => typeof wert === "object" && wert !== null && !Array.isArray(wert);

/** Auszug aus lib-fints; ohne Salden, wenn die Bank keine nennt */
export type Auszug = Omit<Statement, "openingBalance" | "closingBalance"> & Partial<Pick<Statement, "openingBalance" | "closingBalance">>;

export interface CamtBericht {
  /** Ob die Bank einen Saldo nennt; dann liest lib-fints den Bericht wie immer */
  saldo: boolean;
  /** Nur ohne Saldo: je Umsatz, ob er gebucht ist, und die erste Angabe, die fehlt oder nicht lesbar ist */
  umsaetze: { gebucht: boolean; mangel?: string }[];
}

/** Sts als Text (camt.052.001.02) oder mit Cd (.001.08); fehlt er, gilt der Umsatz als gebucht, wie in einer Datei (camt.ts) */
function status(ntry: Knoten): unknown {
  if (!("Sts" in ntry)) return "BOOK";
  return istKnoten(ntry.Sts) ? ntry.Sts.Cd : ntry.Sts;
}

/** Prüft die Zahl, die lib-fints aus dem Text macht, denn aus ihr rechnet map.ts die Cent; der Betrag selbst kommt nicht von hier */
const istBetrag = (wert: unknown) => typeof wert === "string" && /^\d+(?:\.\d+)?$/.test(wert) && fintsCents(Number(wert)) !== null;

/** Tag, wie camt-tage.ts ihn hinterlässt */
const istTag = (wert: unknown) => typeof wert === "string" && parseDate(wert) === wert;

/**
 * PDNG und INFO sind in camt.052 neben BOOK erlaubt und nicht gebucht (DK, Anlage 3, Kap. 7.2.6). Haben lässt sie aus: Auf
 * PDNG folgt der gebuchte Umsatz mit BOOK, INFO ist nur eine Information und nie eine Buchung.
 */
function umsatz(ntry: unknown): CamtBericht["umsaetze"][number] {
  if (!istKnoten(ntry)) return { gebucht: false, mangel: "Ntry" };
  const sts = status(ntry);
  if (sts === "PDNG" || sts === "INFO") return { gebucht: false };
  const { Amt, CdtDbtInd, BookgDt } = ntry;
  const angaben: [feld: string, lesbar: boolean][] = [
    ["Sts", sts === "BOOK"],
    ["Amt", istBetrag(Amt)],
    ["CdtDbtInd", CdtDbtInd === "CRDT" || CdtDbtInd === "DBIT"],
    ["BookgDt", istKnoten(BookgDt) && istTag(BookgDt.DtTm ?? BookgDt.Dt)],
  ];
  return { gebucht: true, mangel: angaben.find(([, lesbar]) => !lesbar)?.[0] };
}

/**
 * Der Text, den lib-fints liest: Die Bytes der Bank kommen als Latin-1 an, nennt der XML-Kopf UTF-8, dekodiert lib-fints sie neu
 * (1.7.0, src/interactions/statementInteractionCAMT.ts). Sonst prüfte Haben etwas anderes: Das Byte A0 hinter DBIT ist in Latin-1
 * ein Leerzeichen, in UTF-8 ungültig, und lib-fints machte aus der Ausgabe einen Eingang.
 */
const wieLibFints = (xml: string) => (/<\?xml[^>]*encoding="UTF-8"[^>]*\?>/i.test(xml) ? Buffer.from(xml, "latin1").toString("utf8") : xml);

/** Wie lib-fints (camtParser.ts, getReports): Document/BkToCstmrAcctRpt/Rpt, mit einem oder mehreren Rpt */
function berichte(nachricht: string): CamtBericht[] | undefined {
  try {
    const xml = wieLibFints(nachricht);
    if (XMLValidator.validate(xml) !== true) return undefined;
    const wurzel = Object.entries(parser.parse(xml) as Knoten).find(([name]) => !name.startsWith("?"))?.[1];
    const inhalt = istKnoten(wurzel) ? wurzel.BkToCstmrAcctRpt : undefined;
    if (!istKnoten(inhalt)) return undefined;
    const alle = [inhalt.Rpt ?? []].flat();
    if (!alle.every(istKnoten)) return undefined;
    return alle.map((rpt) => ("Bal" in rpt ? { saldo: true, umsaetze: [] } : { saldo: false, umsaetze: [rpt.Ntry ?? []].flat().map(umsatz) }));
  } catch {
    // Der Parser lehnt Namen wie __proto__ und zu tiefe Verschachtelung ab
    return undefined;
  }
}

/** Die Berichte aller CAMT-Nachrichten einer Antwort; undefined, wenn eine davon kein lesbarer Kontobericht (camt.052) ist */
export function camtBerichte(nachrichten: string[]): CamtBericht[] | undefined {
  const alle = nachrichten.map(berichte);
  return alle.every((b) => b !== undefined) ? alle.flat() : undefined;
}

/** Erste Angabe, die einem Umsatz in einem Bericht ohne Saldo fehlt, als Text für die Meldung */
export function camtMangel(alle: CamtBericht[]): string | undefined {
  return alle.flatMap((bericht, b) =>
    bericht.umsaetze.flatMap(({ mangel }, u) =>
      mangel ? [`CAMT ohne Saldo, Umsatz ${u + 1} in Bericht ${b + 1}: ${mangel} fehlt oder ist nicht lesbar`] : [],
    ),
  )[0];
}

/** XXX: keine Währung (ISO 4217) */
const PLATZHALTER = '<Bal><Amt Ccy="XXX">0</Amt></Bal>';

/**
 * Setzt in jeden Bericht ohne Saldo den Platzhalter, vor dessen Ende. Stehen mehr oder weniger </Rpt> in der Nachricht als Berichte,
 * etwa in einem Kommentar, bleibt sie unverändert: lib-fints lehnt sie dann wieder ab.
 */
export function camtMitPlatzhalter(xml: string): string {
  const alle = berichte(xml) ?? [];
  const teile = xml.split(/(?=<\/(?:[\w.-]+:)?Rpt\s*>)/);
  if (teile.length !== alle.length + 1) return xml;
  return teile.map((teil, i) => (alle[i]?.saldo === false ? teil + PLATZHALTER : teil)).join("");
}

/** Nimmt den Platzhalter und nicht gebuchte Umsätze wieder heraus; ein Bericht ohne Saldo und ohne Umsatz fällt weg (#2629) */
export function camtOhnePlatzhalter(auszuege: Auszug[], alle: CamtBericht[]): Auszug[] {
  const passt = auszuege.length === alle.length && alle.every((b, i) => b.saldo || b.umsaetze.length === auszuege[i]!.transactions.length);
  if (!passt) throw new Error("lib-fints hat in den Berichten ohne Saldo nicht jeden Umsatz gelesen");
  return auszuege.flatMap((auszug, i): Auszug[] => {
    const { saldo, umsaetze } = alle[i]!;
    if (saldo) return [auszug];
    const { openingBalance: _anfang, closingBalance: _ende, ...rest } = auszug;
    const transactions = auszug.transactions.filter((_, u) => umsaetze[u]!.gebucht);
    return transactions.length > 0 ? [{ ...rest, transactions }] : [];
  });
}
