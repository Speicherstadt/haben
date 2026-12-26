import { bruttoAnteile, bruttoAnteileNachBetrag, type NettoSteuer } from "./beleg-anteile.ts";
import { ggt, type Bruch } from "./bruch.ts";
import { PRIVATENTNAHME } from "./kontenplan.ts";
import { roundHalfAwayFromZero, type BasisPoints, type Cents, type Prozent } from "./money.ts";
import { flaechenSatz, type Allocation } from "./privatanteil-flaeche.ts";
import { privatanteilInProzent } from "./privatanteile.ts";
import type { TaxShare } from "./steueranteile.ts";

/*
 * Privatanteil einer Abrechnung über einen Zeitraum (#3005, docs/adr/abrechnung-privatanteil.md): Der Betrag des Belegs
 * bleibt der Saldo, und die Entnahme ist der gemeinsame Anteil an der Differenz, je Steuersatz einmal gerundet (#3035).
 * Die Vorauszahlungen tragen ihren privaten Teil schon auf ihren eigenen Belegen (#2875); die Entnahme von der
 * Kostensumme zu nehmen zöge ihn ein zweites Mal ab. Tragen die Positionen verschiedene Anteile, hält Buchen an.
 */

/** Eine Position einer Abrechnung, soweit der Privatanteil sie braucht (#3005) */
export interface Abrechnungsposition {
  category: string | null;
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  parentId?: number | null;
  allocation?: Allocation | null;
}

/** Ob eine Position eine Entnahme ist */
const istEntnahme = (p: Pick<Abrechnungsposition, "category">) => p.category === PRIVATENTNAHME;

/**
 * Meldung, wenn die Kostenpositionen einer Abrechnung verschiedene Privatanteile tragen. Dann hält Buchen an wie bei
 * mehreren Kategorien: Der Anteil gilt für die Differenz dieser Position; verschiedene Anteile ließen sich nicht in einer
 * Entnahme je Steuersatz zusammenfassen.
 */
export const ABRECHNUNG_VERSCHIEDENE_ANTEILE =
  "Bei einer Abrechnung gilt ein Privatanteil für die Differenz; die Positionen tragen verschiedene. Lege für jeden Anteil einen Beleg an";

/** Der Privatanteil einer Kostenposition als Bruch (Zähler/Nenner) mit höchstens zwei Prozentstellen, wenn möglich */
interface Anteileinheit extends Bruch {
  taxRate: BasisPoints;
  /** Die ganze Kostenposition: betrieblicher Teil und Entnahme zusammen */
  gesamt: NettoSteuer;
  /** Der private Teil der Position (ihre Entnahme; eine ganz private Position ist mit sich selbst privat) */
  privat: NettoSteuer;
  prozent: Prozent | null;
  /** Der Anteil steht als Fläche fest. Sonst ist er aus gerundeten Beträgen gelesen */
  fest: boolean;
  /** Brutto der Position und ihres privaten Teils, wenn kein Prozentsatz passt (B2 über das Verhältnis) */
  gesamtBrutto: Cents;
  privatBrutto: Cents;
}

/** Einen Bruch kürzen und positiv machen; ein Anteil liegt zwischen 0 und 1 */
function bruch(zaehler: bigint, nenner: bigint): Bruch {
  if (nenner === 0n) return { zaehler: 0n, nenner: 1n };
  const a = zaehler < 0n ? -zaehler : zaehler;
  const b = nenner < 0n ? -nenner : nenner;
  const x = ggt(a, b);
  const teiler = x === 0n ? 1n : x;
  return { zaehler: a / teiler, nenner: b / teiler };
}

/**
 * Der Privatanteil einer Position als Prozent mit höchstens zwei Stellen, der die gespeicherten Beträge genau ergibt
 * (bruttoAnteile, B2). Gibt es keinen solchen Satz — eine als Betrag eingegebene Entnahme etwa —, bleibt null; der
 * Anteil zählt dann als ihr Verhältnis vom Brutto.
 */
function anteilProzent(gesamt: NettoSteuer, privat: NettoSteuer): Prozent | null {
  if (privat.net === 0 && privat.tax === 0) return 0;
  if (privat.net === gesamt.net && privat.tax === gesamt.tax) return 100;
  const ganz = privatanteilInProzent(gesamt, privat);
  if (ganz !== null) return ganz;
  const gesamtBrutto = gesamt.net + gesamt.tax;
  if (gesamtBrutto === 0) return null;
  const roh = roundHalfAwayFromZero((Math.abs(privat.net + privat.tax) * 10_000) / Math.abs(gesamtBrutto));
  for (const h of [roh, roh - 1, roh + 1, roh - 2, roh + 2]) {
    if (h <= 0 || h >= 10_000) continue;
    const teile = bruttoAnteile(gesamt, h / 100).private;
    if (teile.net === privat.net && teile.tax === privat.tax) return h / 100;
  }
  return null;
}

/** Die Kostenpositionen einer Abrechnung samt ihrer Entnahmen; eine Entnahme mit Verweis gehört zu ihrer Position */
function abrechnungEinheiten(positionen: readonly Abrechnungsposition[]): Anteileinheit[] {
  const elternVon = new Map<number, number>();
  const kindVon = new Map<number, number>();
  positionen.forEach((p, i) => {
    if (!istEntnahme(p) || p.parentId == null) return;
    const eltern = p.parentId - 1;
    const ausgang = positionen[eltern];
    if (!ausgang || istEntnahme(ausgang) || ausgang.taxRate !== p.taxRate || elternVon.has(eltern)) return;
    elternVon.set(eltern, i);
    kindVon.set(i, eltern);
  });
  const einheiten: Anteileinheit[] = [];
  const anlegen = (taxRate: BasisPoints, gesamt: NettoSteuer, privat: NettoSteuer, allocation: Abrechnungsposition["allocation"]) => {
    const prozent = allocation ? flaechenSatz(allocation).privat : anteilProzent(gesamt, privat);
    const gesamtBrutto = gesamt.net + gesamt.tax;
    const privatBrutto = privat.net + privat.tax;
    const anteil = prozent !== null ? bruch(BigInt(Math.round(prozent * 100)), 10_000n) : bruch(BigInt(Math.abs(privatBrutto)), BigInt(Math.abs(gesamtBrutto)));
    einheiten.push({ taxRate, gesamt, privat, prozent, fest: Boolean(allocation), gesamtBrutto, privatBrutto, ...anteil });
  };
  positionen.forEach((p, i) => {
    if (kindVon.has(i)) return;
    if (istEntnahme(p)) {
      // Eine ganz private Position: all ihr Betrag ist Entnahme
      const eigen = { net: p.net, tax: p.tax };
      anlegen(p.taxRate, eigen, eigen, p.allocation);
      return;
    }
    const kindIndex = elternVon.get(i);
    const kind = kindIndex === undefined ? null : positionen[kindIndex]!;
    const privat = kind ? { net: kind.net, tax: kind.tax } : { net: 0, tax: 0 };
    anlegen(p.taxRate, { net: p.net + privat.net, tax: p.tax + privat.tax }, privat, kind?.allocation);
  });
  return einheiten;
}

/** Anteile von … bis in hundertstel Prozent, beide eingeschlossen; leer, wenn `von` über `bis` liegt */
interface Spanne {
  von: number;
  bis: number;
}

const HUNDERT_PROZENT = 10_000;

/** Um wie viele Cent ein privater Teil neben seinem genauen Anteil liegen darf und wie weit das Ganze verschoben sein kann */
interface Spielraum {
  teil: Cents;
  ganz: Cents;
}

/**
 * Beim Verteilen des Rundungscents (#3035, bruttoAnteileGruppe) liegt eine Entnahme weniger als einen Cent neben ihrem
 * genauen Anteil. Ihre Position kann um höchstens einen Cent anders sein als beim Teilen: Beim Speichern einer Abrechnung
 * trägt der betriebliche Teil wieder die Steuer seines eigenen Netto (positionenDerAbrechnung).
 */
const JE_POSITION: Spielraum = { teil: 1, ganz: 1 };

/** Das Netto einer Entnahme ist der Rest aus Brutto und Steuer und liegt bis zu zwei Cent daneben */
const NUR_NETTO: Spielraum = { teil: 2, ganz: 0 };

/**
 * Welche Anteile in hundertstel Prozent ergeben gerundet `teil` von `ganz`? Gesucht ist jedes p mit
 * p · (ganz + Spielraum) > teil − Spielraum und p · (ganz − Spielraum) < teil + Spielraum.
 * 0 % und 100 % gelten nur ohne Entnahme und ohne betrieblichen Teil. Umgekehrt kann beides gerundet sein: 20 % von 0,02 €
 * sind keine Entnahme, 99 % von 0,30 € sind der ganze Betrag.
 */
function anteilSpanne(ganzMitVorzeichen: Cents, teilMitVorzeichen: Cents, spielraum: Spielraum): Spanne {
  if (ganzMitVorzeichen * teilMitVorzeichen < 0) return { von: 1, bis: 0 };
  const [ganz, teil] = [Math.abs(ganzMitVorzeichen), Math.abs(teilMitVorzeichen)];
  const ueber = Math.floor(((teil - spielraum.teil) * HUNDERT_PROZENT) / Math.max(1, ganz + spielraum.ganz)) + 1;
  const unter = ganz <= spielraum.ganz ? HUNDERT_PROZENT : Math.ceil(((teil + spielraum.teil) * HUNDERT_PROZENT) / (ganz - spielraum.ganz)) - 1;
  return { von: Math.max(ueber, teil > 0 ? 1 : 0), bis: Math.min(unter, teil < ganz ? HUNDERT_PROZENT - 1 : HUNDERT_PROZENT) };
}

const schnitt = (spannen: readonly Spanne[]): Spanne => ({
  von: Math.max(...spannen.map((s) => s.von)),
  bis: Math.min(...spannen.map((s) => s.bis)),
});

const summe = (werte: readonly Cents[]) => werte.reduce((s, wert) => s + wert, 0);

/**
 * Der Prozentsatz einer Spanne, wie in anteilProzent zuerst der ganze, dann der mit zwei Stellen, der `teil` von `ganz` am
 * nächsten liegt; null, wenn die Spanne leer ist
 */
function prozentAusSpanne({ von, bis }: Spanne, ganz: Cents, teil: Cents): Prozent | null {
  const verhaeltnis = (teil * HUNDERT_PROZENT) / Math.max(1, ganz);
  const naechster = (schritt: number) => {
    const [erster, letzter] = [Math.ceil(von / schritt), Math.floor(bis / schritt)];
    return erster > letzter ? null : (Math.min(Math.max(Math.round(verhaeltnis / schritt), erster), letzter) * schritt) / 100;
  };
  return naechster(100) ?? naechster(1);
}

/** Die Anteile, zu denen Brutto und Steuer der Position passen; ein fester Anteil lässt nur sich selbst zu */
function spannen({ fest, prozent, gesamt, privat, gesamtBrutto, privatBrutto }: Anteileinheit): Spanne[] {
  if (fest && prozent !== null) return [{ von: Math.round(prozent * 100), bis: Math.round(prozent * 100) }];
  return [anteilSpanne(gesamtBrutto, privatBrutto, JE_POSITION), anteilSpanne(gesamt.tax, privat.tax, JE_POSITION)];
}

/**
 * Die Anteile, zu denen die Summe je Steuersatz passt: Positionen eines Satzes runden gemeinsam, ihre Summe liegt deshalb
 * höchstens einen halben Cent neben dem Anteil, zuzüglich des Cents, um den jede Position verschoben sein kann. Drei kleine
 * Positionen zu 18,75 % lassen einzeln auch 19 % zu, zusammen nicht.
 */
function gruppenspannen(einheiten: readonly Anteileinheit[]): Spanne[] {
  return [...new Set(einheiten.map((e) => e.taxRate))].map((satz) => {
    const gruppe = einheiten.filter((e) => e.taxRate === satz);
    // Einen Hauch über dem halben Cent: Genau der halbe ist auch gerundet, die Grenzen in anteilSpanne sind ausgeschlossen
    return anteilSpanne(summe(gruppe.map((e) => e.gesamtBrutto)), summe(gruppe.map((e) => e.privatBrutto)), { teil: 0.51, ganz: gruppe.length });
  });
}

/**
 * Der eine Prozentsatz, aus dem die Entnahmen aller Positionen gerundet sein können; null, wenn es keinen gibt. Beim
 * Auslesen wie im Formular fällt der Rundungscent einer Gruppe auf einzelne Positionen: 20 % von zwei Positionen sind dann
 * einzeln gelesen 20 % und 19,99 %. Die Summe entscheidet nur zwischen möglichen Sätzen: Einzeln geänderte Positionen und
 * Plus neben Minus runden nicht gemeinsam.
 */
function gemeinsamerProzentsatz(einheiten: readonly Anteileinheit[]): Prozent | null {
  const ganz = summe(einheiten.map((e) => Math.abs(e.gesamtBrutto)));
  const teil = summe(einheiten.map((e) => Math.abs(e.privatBrutto)));
  const einzeln = schnitt(einheiten.flatMap(spannen));
  return prozentAusSpanne(schnitt([einzeln, ...gruppenspannen(einheiten)]), ganz, teil) ?? prozentAusSpanne(einzeln, ganz, teil);
}

/**
 * Der gemeinsame Prozentsatz mehrerer Entnahmen allein aus ihrem Netto, wenn ihre Steuer nicht stimmt
 * (entnahmenNeuTeilen in apps/web); null, wenn es keinen gibt
 */
export function prozentAusNetto(entnahmen: readonly { gesamt: Cents; privat: Cents }[]): Prozent | null {
  if (entnahmen.length === 0) return null;
  const spanne = schnitt(entnahmen.map((e) => anteilSpanne(e.gesamt, e.privat, NUR_NETTO)));
  return prozentAusSpanne(spanne, summe(entnahmen.map((e) => Math.abs(e.gesamt))), summe(entnahmen.map((e) => Math.abs(e.privat))));
}

/** Der gemeinsame Anteil aller Positionen: genau gleich gelesen, sonst ein Prozentsatz, zu dem alle Beträge passen */
function gemeinsamerAnteil(einheiten: readonly Anteileinheit[]): Pick<Anteileinheit, "prozent" | "privatBrutto" | "gesamtBrutto"> | null {
  const erste = einheiten[0]!;
  if (einheiten.every((e) => e.zaehler === erste.zaehler && e.nenner === erste.nenner)) return erste;
  const prozent = gemeinsamerProzentsatz(einheiten);
  return prozent === null ? null : { ...erste, prozent };
}

function anteilMal(teil: NettoSteuer, einheit: Pick<Anteileinheit, "prozent" | "privatBrutto" | "gesamtBrutto">): NettoSteuer {
  if (einheit.prozent !== null) return bruttoAnteile(teil, einheit.prozent).private;
  return bruttoAnteileNachBetrag(teil, einheit.privatBrutto, einheit.gesamtBrutto).private;
}

export type AbrechnungPrivat = { verschieden: true } | { verschieden: false; privatteil: TaxShare[] };

/**
 * Der Privatanteil einer Abrechnung über einen Zeitraum (#3005): Die Entnahme ist der gemeinsame Anteil an der Differenz,
 * je Steuersatz einmal aus der Summe gerundet und nicht je Position verteilt (#3035, docs/adr/privatanteil-rundung.md).
 * Die Vorauszahlungen tragen ihren privaten Teil schon auf ihren eigenen Belegen; die Entnahme von der Kostensumme zu
 * nehmen zöge ihn ein zweites Mal ab. Bei einem Guthaben wird die Entnahme negativ. Verteilte Rundungscents machen aus
 * demselben Prozentsatz keine verschiedenen Anteile (gemeinsamerProzentsatz). Tragen die Positionen wirklich verschiedene,
 * hält Buchen an (`verschieden: true`); die Entnahme ließe sich dann nicht in eine Zeile je Satz fassen.
 */
export function abrechnungPrivatteil(
  amounts: readonly { taxRate: BasisPoints; net: Cents; tax: Cents }[],
  positionen: readonly Abrechnungsposition[],
): AbrechnungPrivat {
  const einheiten = abrechnungEinheiten(positionen);
  if (einheiten.length === 0) return { verschieden: false, privatteil: [] };
  const gemeinsam = gemeinsamerAnteil(einheiten);
  if (!gemeinsam) return { verschieden: true };
  const privat = new Map<BasisPoints, NettoSteuer>();
  for (const zeile of amounts) {
    const anteil = anteilMal({ net: zeile.net, tax: zeile.tax }, gemeinsam);
    if (anteil.net !== 0 || anteil.tax !== 0) privat.set(zeile.taxRate, anteil);
  }
  const privatteil: TaxShare[] = [...privat.entries()].sort(([a], [b]) => b - a).map(([rate, t]) => ({ rate, base: t.net, tax: t.tax }));
  return { verschieden: false, privatteil };
}
