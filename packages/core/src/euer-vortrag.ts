import { isSaldenvortrag } from "./datev-eroeffnung.ts";
import type { EuerLineKey } from "./euer.ts";
import { euerZuordnung, sonstigeNachKontoart, type EuerZuordnung } from "./journal-euer.ts";
import type { JournalZeile } from "./journal-kennzahlen.ts";
import type { Cents } from "./money.ts";
import { datumDeutsch } from "./period.ts";
import { istForderungskonto, istOffenerPostenKonto } from "./personenkonten.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";
import { steuerWeichtVomSatzAb } from "./steuer-satz.ts";

/*
 * Offene Rechnungen, die ein übernommenes Journal nur als Saldenvortrag kennt: Forderung an 9000 und Umsatzsteuer statt an
 * Erlös und Umsatzsteuer. Ihre Zahlung ist im Jahr des Zuflusses ganz Betriebseinnahme (§ 11 Abs. 1 Satz 1 EStG), netto in
 * Zeile 15 und die Steuer in Zeile 17 (Anleitung zur Anlage EÜR 2026).
 */

type Betragszeile = Pick<JournalZeile, "account" | "debit" | "credit">;

/** Hinweis an einer Zeile der EÜR */
export interface VortragsHinweis {
  text: string;
  zeile: EuerLineKey;
}

const istVereinnahmteUst = (kr: Kontenrahmen, account: string): boolean => euerZuordnung(kr, account, "importZahlung") === "vereinnahmteUst";

const habenSaldo = (zeilen: readonly Betragszeile[]): Cents => zeilen.reduce((s, z) => s + z.credit - z.debit, 0);

/**
 * Die Zeilen der ursprünglichen Rechnung aus ihrem Vortrag: 9000 steht für den Erlös. Nur wenn die Steuer zu einem Satz auf
 * den ganzen Betrag passt, gehört das Netto ganz in Zeile 15; sonst null, denn ein steuerfreier Teil stünde in Zeile 16.
 * Durchlaufende Posten gehören nicht dazu (§ 4 Abs. 3 Satz 2 EStG) und behalten ihre Zeile.
 */
export function vorgetrageneRechnung<Z extends Betragszeile>(kr: Kontenrahmen, buchung: readonly Z[]): Z[] | null {
  const zeilen = buchung.filter((z) => !istOffenerPostenKonto(kr, z.account));
  const vortrag = zeilen.filter((z) => isSaldenvortrag(z.account));
  const steuer = zeilen.filter((z) => istVereinnahmteUst(kr, z.account));
  const durchlaufend = zeilen.filter((z) => z.account === ACCOUNTS[kr].verrechnung);
  if (vortrag.length + steuer.length + durchlaufend.length < zeilen.length) return null;
  const [net, tax] = [habenSaldo(vortrag), habenSaldo(steuer)];
  const satz = tax === 0 ? undefined : ([1900, 700] as const).find((taxRate) => steuerWeichtVomSatzAb([{ taxRate, net, tax }]).length === 0);
  return satz ? zeilen.map((z) => (isSaldenvortrag(z.account) ? { ...z, account: ACCOUNTS[kr].erloese[satz] } : z)) : null;
}

/** Zahlungen auf einen Vortrag, aus dem sich die Rechnung nicht ergibt, zählen nicht; je Stichtag derselbe Text */
export function vortragOhneRechnung(kr: Kontenrahmen, datum: string, buchung: readonly Betragszeile[]): VortragsHinweis {
  const vom = `Saldenvortrag vom ${datumDeutsch(datum)}`;
  // Zeilen, die auch mit 0 € in der EÜR stehen (euer.ts): Sonst fehlte der Hinweis dort
  return buchung.some((z) => istForderungskonto(kr, z.account))
    ? {
        text: `Im ${vom} steht mindestens eine Forderung ohne Umsatzsteuer, die mit 19 % oder 7 % zum ganzen Betrag passt. Ihre Zahlung zählt nicht als Einnahme. Kläre den Betrag mit deiner Steuerberatung.`,
        zeile: "einnahmenSteuerpflichtig",
      }
    : {
        text: `Zahlungen auf Verbindlichkeiten aus dem ${vom} zählen nicht als Ausgabe: Er nennt den Aufwand nicht. Kläre die Beträge mit deiner Steuerberatung.`,
        zeile: "vorsteuer",
      };
}

/** Steuerfreie Erlöse fehlen: Nennt der Vortrag einer Rechnung Umsatzsteuer, kann es nicht dieselbe sein */
const ERLOESZEILEN: readonly EuerZuordnung[] = ["einnahmenSteuerpflichtig", "einnahmenKleinunternehmer", "anlagenabgang"];

/** Konten ohne Zeile zählen nur bei GmbH und UG, sonst lehnt der Import sie ab. Als Habensaldo, damit eine Gegenbuchung aufhebt. */
function istErloes(kr: Kontenrahmen, account: string): boolean {
  const zeile = euerZuordnung(kr, account);
  return zeile ? ERLOESZEILEN.includes(zeile) : sonstigeNachKontoart(kr, account, -1) === "sonstigeEinnahmen";
}

/** Erlös und Umsatzsteuer, die das Journal gegen den Saldenvortrag bucht, im Haben positiv */
export interface Nachbuchung {
  erloes: Cents;
  steuer: Cents;
}

/** Erlös und vereinnahmte Umsatzsteuer in Zeilen einer Buchung */
export const erloesUndSteuer = (kr: Kontenrahmen, zeilen: readonly Betragszeile[]): Nachbuchung => ({
  erloes: habenSaldo(zeilen.filter((z) => istErloes(kr, z.account))),
  steuer: habenSaldo(zeilen.filter((z) => istVereinnahmteUst(kr, z.account))),
});

/**
 * Was eine Buchung an Erlösen gegen den Saldenvortrag bucht, samt ihrer Umsatzsteuer. So bucht eine Kanzlei eine vorgetragene
 * Rechnung nach, damit ihr Erlös zählt; Erfolgssummen mitten im Jahr sehen genauso aus. Mit einem offenen Posten ist es
 * selbst eine Rechnung und zählt erst mit ihrer Zahlung.
 */
export function nachbuchungGegenVortrag(kr: Kontenrahmen, buchung: readonly Betragszeile[]): Nachbuchung {
  if (!buchung.some((z) => isSaldenvortrag(z.account)) || buchung.some((z) => istOffenerPostenKonto(kr, z.account))) return { erloes: 0, steuer: 0 };
  const nachgebucht = erloesUndSteuer(kr, buchung);
  // Ohne Erlös ist es nur ein vorgetragener Steuersaldo, und der zählt nicht
  return nachgebucht.erloes === 0 ? { erloes: 0, steuer: 0 } : nachgebucht;
}

/** Der Teil von `betrag`, der in `grenze` aufgeht: höchstens so viel und nur mit demselben Vorzeichen */
export const hoechstens = (betrag: Cents, grenze: Cents): Cents => (betrag > 0 ? Math.max(0, Math.min(betrag, grenze)) : Math.min(0, Math.max(betrag, grenze)));

/**
 * Der Anteil einer Zahlung an den Zeilen der vorgetragenen Rechnung ohne das, was das Journal davon schon nachgebucht hat: Beides
 * zusammen ist einmal die Einnahme. `anteil` ist im Haben negativ (zahlungsStand); `offen` ist, was danach noch nachgebucht bleibt.
 */
export function ohneNachbuchung(
  kr: Kontenrahmen,
  zeilen: readonly Betragszeile[],
  anteil: readonly Cents[],
  nachbuchung: Nachbuchung,
): { anteil: Cents[]; offen: Nachbuchung } {
  const offen = { ...nachbuchung };
  const rest = zeilen.map(({ account }, i) => {
    const art = istErloes(kr, account) ? "erloes" : istVereinnahmteUst(kr, account) ? "steuer" : undefined;
    if (!art) return anteil[i]!;
    const abzug = hoechstens(-anteil[i]!, offen[art]);
    offen[art] -= abzug;
    return anteil[i]! + abzug;
  });
  return { anteil: rest, offen };
}

export const VORTRAG_NACHGEBUCHT: VortragsHinweis = {
  text: "Das übernommene Journal bucht Erlöse gegen den Saldenvortrag, die Haben nicht oder nur zum Teil mit den Zahlungen dieses Jahres auf vorgetragene Rechnungen verrechnen konnte. Zählen dadurch Rechnungen doppelt, nimm ihre Erlöse samt Umsatzsteuer mit einer Gegenbuchung im selben Jahr im Datenimport zurück. Sind es Erfolgssummen, kläre mit deiner Steuerberatung, ob sie die Zahlungen schon enthalten: Nach dem Tag des Vortrags gebuchte Summen ersetzen die Zahlungen, frühere zählen zusätzlich.",
  zeile: "einnahmenSteuerpflichtig",
};
