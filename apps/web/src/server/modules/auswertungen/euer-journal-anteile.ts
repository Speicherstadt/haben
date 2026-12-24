import { euerKostenanteile, istAusbuchung, istEuerSteueranteil, saldierterKostenstand, zahlungsStand, type BasisPoints, type Kontenrahmen } from "@haben/core";
import { satzZumErloesSchluessel } from "../rechnungen/index.ts";
import type { KorrekturUndAusbuchung, Verrechnung } from "./euer-journal-ausgleiche.ts";
import { offenerPosten, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";
import {
  kostenNachVorlagen,
  kostenZusammen,
  naechster,
  standBei,
  standWieGebucht,
  steuerJeSchluessel,
  umhaengungGetrennt,
  verrechneStand,
  vorlagenFuer,
  type Kostenanteile,
  type Rahmen,
  type Stand,
} from "./euer-journal-stand.ts";

export const offenerSaldo = (b: Buchung) => b.zeilen.filter((z) => offenerPosten(b.kontenrahmen, z)).reduce((s, z) => s + z.debit - z.credit, 0);

export type Rechnungskosten = Map<string, Kostenanteile>;

/** Zeile einer Rechnung; `neuerSatz` an einer leeren Zeile, deren Steuersatz erst eine Gegenrechnung einführt (mitNeuenSaetzen) */
type RechnungsZeile = Zeile & { neuerSatz?: BasisPoints };

const zeilenSchluessel = (z: Zeile) => `${z.account}|${z.taxCode ?? ""}`;

/**
 * Zeilen der Rechnung und je eine leere für jede Zeile der Gegenrechnungen mit einem Steuersatz, den die Rechnung nicht hat:
 * Eine Korrektur berichtigt 19 % auf 7 % (#3862). Erst darauf kann restNachVerrechnungen dieses Entgelt stellen. Ob die Rechnung
 * einen Satz hat, sagen ihre Erlöse: Die Umsatzsteuer dazu bucht bei einem Anzahlungsplan schon die Korrektur auf die Rechnung.
 */
export function mitNeuenSaetzen(kr: Kontenrahmen, zeilen: Zeile[], verrechnungen: readonly Verrechnung[]): RechnungsZeile[] {
  const erloese = zeilen.filter((z) => !istEuerSteueranteil(kr, z, "sonst"));
  const saetze = new Set(erloese.flatMap((z) => (z.taxCode ? [satzZumErloesSchluessel(z.taxCode)] : [])));
  const neu = new Map<string, RechnungsZeile>();
  for (const z of verrechnungen.flatMap((v) => v.zeilen)) {
    if (!z.taxCode || saetze.has(satzZumErloesSchluessel(z.taxCode))) continue;
    neu.set(zeilenSchluessel(z), { ...z, debit: 0, credit: 0, kostenanteile: undefined, neuerSatz: satzZumErloesSchluessel(z.taxCode) });
  }
  return [...zeilen, ...neu.values()];
}

/**
 * Zeilen und offener Posten einer Rechnung nach ihren Verrechnungen: Eine Verrechnung nimmt das Entgelt der Gegenrechnung
 * weg, also deren Anteil an den Zeilen; über den Rest verteilen sich die Zahlungen. Ohne diesen Schritt teilt die EÜR eine
 * Zahlung über die volle Rechnung, während die Voranmeldung sie über den Rest teilt (#877, Befund 3).
 *
 * `traegt` sagt, ob ein neuer Satz (mitNeuenSaetzen) für die Zahlung zählt, für die der Rest gilt. Eine Zahlung von vor #3862 ist
 * ohne ihn gebucht; für sie bleibt der Rest wie damals, sonst änderte sich die EÜR nachträglich und wiche von der Voranmeldung ab.
 */
function restNachVerrechnungen(
  kr: Kontenrahmen,
  zeilen: RechnungsZeile[],
  gesamt: number,
  verrechnungen: readonly Verrechnung[],
  traegt: (satz: BasisPoints) => boolean,
): Rahmen {
  if (verrechnungen.length === 0 || gesamt === 0) return { zeilen, gesamt };
  const saldo = zeilen.map((z) => z.debit - z.credit);
  const kosten = zeilen.map((z) => z.kostenanteile);
  const gilt = ({ neuerSatz }: RechnungsZeile) => neuerSatz === undefined || traegt(neuerSatz);
  const jeZeile = new Map(zeilen.flatMap((z, i) => (gilt(z) ? [[zeilenSchluessel(z), i] as const] : [])));
  // Falls die Gegenrechnung ein anderes Konto führt: je Steuerschlüssel die Erlös- oder die Steuerzeile mit dem größten Betrag
  const artUndSatz = (rahmen: Kontenrahmen, z: Zeile) => `${z.taxCode && istEuerSteueranteil(rahmen, z, "sonst") ? "steuer" : "entgelt"}|${z.taxCode ?? ""}`;
  const jeSatz = new Map<string, number>();
  zeilen.forEach((z, i) => {
    if (!gilt(z)) return;
    const satz = artUndSatz(kr, z);
    const alt = jeSatz.get(satz);
    if (alt === undefined || Math.abs(saldo[i]!) > Math.abs(saldo[alt]!)) jeSatz.set(satz, i);
  });
  const umgehaengt: Kostenanteile = zeilen.map(() => undefined);
  let abgezogen = 0;
  for (const v of verrechnungen) {
    if (v.gesamt === 0 || v.betrag === 0) continue;
    // Der Anteil der Gegenrechnung an ihren eigenen Zeilen, ausgeglichen so weit wie ihr offener Posten reicht
    const ausgeglichen = Math.sign(v.gesamt) * v.betrag;
    const anteil = zahlungsStand(v.kontenrahmen, v.zeilen, v.gesamt, ausgeglichen);
    anteil.forEach((a, i) => {
      const quelle = v.zeilen[i]!;
      const ziel = jeZeile.get(zeilenSchluessel(quelle)) ?? jeSatz.get(artUndSatz(v.kontenrahmen, quelle));
      if (ziel === undefined) return;
      if (a === 0) {
        umgehaengt[ziel] = kostenZusammen(umgehaengt[ziel], saldierterKostenstand(quelle.kostenanteile, v.gesamt, ausgeglichen));
        return;
      }
      const korrektur = euerKostenanteile(quelle.kostenanteile, a);
      if (korrektur) {
        const bisher = kosten[ziel] ?? [{ kost1: null, kost2: null, betrag: saldo[ziel]! }];
        kosten[ziel] = kostenZusammen(bisher, korrektur);
      } else if (kosten[ziel]) {
        kosten[ziel] = euerKostenanteile(kosten[ziel], saldo[ziel]! + a);
      }
      saldo[ziel] = saldo[ziel]! + a;
      abgezogen += a;
    });
  }
  if (abgezogen === 0) return { zeilen, gesamt };
  return {
    zeilen: zeilen.map((z, i) => ({ ...z, debit: Math.max(saldo[i]!, 0), credit: saldo[i]! < 0 ? -saldo[i]! : 0, kostenanteile: kosten[i] })),
    gesamt: gesamt - abgezogen,
    umgehaengt,
  };
}

/**
 * Mehrere Verrechnungen mit derselben Gegenrechnung als eine: einzeln gerundet wiche ihre Summe um einen Cent ab. Höchstens, was von
 * ihr nicht schon `erstattet` ist: Buchst du eine mit früherem Datum neu oder ordnest eine Erstattung von vor ihrer Aufhebung zu,
 * gibt es nach Datum bis zur Aufhebung beides.
 */
function jeGegenrechnung(verrechnungen: readonly Verrechnung[], erstattet: ReadonlyMap<string, number>): Verrechnung[] {
  const je = new Map<string, Verrechnung>();
  for (const v of verrechnungen) {
    const gegen = v.gegen ?? v.id;
    const uebrig = Math.max(0, Math.abs(v.gesamt) - (erstattet.get(gegen) ?? 0));
    je.set(gegen, { ...v, betrag: Math.min(uebrig, (je.get(gegen)?.betrag ?? 0) + v.betrag) });
  }
  return [...je.values()];
}

/**
 * Der unbezahlte Teil einer stornierten Rechnung, als Verrechnung mit ihrem Storno: `zeilen` der Rechnung ohne das, was ihre
 * Zahlungen (`anteile`, `kosten`) davon tragen. Vom Storno bleibt so übrig, was zu erstatten ist, mit den Sätzen, die die
 * Zahlungen hatten (zuErstatten im Bankabgleich, #3862). Zählt die EÜR je Kostenstelle, steht eine Zeile ohne mit ihrem
 * ganzen Saldo dort, sonst bliebe nach der Erstattung je Kostenstelle ein Rest.
 */
export function unbezahlterTeil(
  { kontenrahmen, zeilen, kosten }: { kontenrahmen: Kontenrahmen; zeilen: readonly Zeile[]; kosten?: Rechnungskosten | undefined },
  anteile: ReadonlyMap<string, number[]>,
): Verrechnung {
  const gezahlt = [...anteile.values()];
  const gezahlteKosten = [...(kosten?.values() ?? [])];
  const offen = zeilen.map((z, i) => {
    const saldo = gezahlt.reduce((rest, anteil) => rest - anteil[i]!, z.debit - z.credit);
    const alle = z.kostenanteile ?? (kosten?.size ? [{ kost1: null, kost2: null, betrag: z.debit - z.credit }] : undefined);
    const kostenanteile = gezahlteKosten.reduce((rest, teil) => kostenZusammen(rest, teil[i], -1), alle);
    return { ...z, debit: Math.max(saldo, 0), credit: Math.max(-saldo, 0), kostenanteile };
  });
  const gesamt = offen.reduce((summe, z) => summe + z.credit - z.debit, 0);
  return { id: "unbezahlt", kontenrahmen, zeilen: offen, gesamt, betrag: Math.abs(gesamt), date: "", position: 0 };
}

/** Womit rechnungsAnteile neben den Ausgleichen rechnet */
interface Umstaende {
  verrechnungen?: readonly Verrechnung[];
  /** Bekommt je Buchung die Anteile nach Kostenstellen */
  kosten?: Rechnungskosten | undefined;
  /**
   * Ein Storno, dessen Rechnung verrechnet war, oder bei Soll eine Korrektur und eine Ausbuchung hatte: deren unbezahlter Teil
   * (unbezahlterTeil), wie er an einer Position im Audit-Log war
   */
  unbezahlt?: ((position: number) => Verrechnung) | undefined;
  /** Zweiteres: Die Erstattung nimmt die Sätze der Zahlungen zurück, gleich was gespeichert ist */
  wieGezahlt?: boolean;
  /** Eine Rechnung mit Korrektur und Ausbuchung (korrekturUndAusbuchungJe) */
  korrektur?: KorrekturUndAusbuchung | undefined;
}

/** Was nach Verrechnungen von der Rechnung bleibt, und das Erfasste (`stand`) an denselben Zeilen */
interface Sicht {
  rest: (weg: readonly Verrechnung[], traegt?: (satz: BasisPoints) => boolean) => Rahmen;
  stand: (stand: Stand) => Stand;
}

/** Mit jeder Steuerzeile für sich oder je Steuerschlüssel mit einer (steuerJeSchluessel) */
function sichten(kr: Kontenrahmen, zeilen: RechnungsZeile[], gesamt: number): { jeZeile: Sicht; jeSchluessel: Sicht } {
  const jeZeile: Sicht = { rest: (weg, traegt = () => true) => restNachVerrechnungen(kr, zeilen, gesamt, weg, traegt), stand: (stand) => stand };
  const { zeilen: zusammen, besetzt, stand } = steuerJeSchluessel(kr, zeilen);
  const jeSchluessel: Sicht = {
    rest: (weg, traegt = () => true) => {
      const ohneLeere = besetzt.map((i) => zusammen[i]!);
      const rest = restNachVerrechnungen(kr, ohneLeere, gesamt, weg, traegt);
      const umgehaengt = rest.umgehaengt && zusammen.map((_, i) => rest.umgehaengt![besetzt.indexOf(i)]);
      return { ...rest, zeilen: zusammen.map((z, i) => rest.zeilen[besetzt.indexOf(i)] ?? z), umgehaengt };
    },
    stand,
  };
  return { jeZeile, jeSchluessel };
}

/** Ein Ausgleich oder eine Verrechnung in der Reihenfolge der Buchungen; `id` ist bei einer Verrechnung ihre Zeile in invoice_settlements */
interface Ereignis {
  id: string;
  date: string;
  hebtAuf: string | null;
  position: number;
  zahlung?: Buchung;
  verrechnung?: Verrechnung;
  /** Die Gegenrechnung, die verrechnet oder erstattet wird */
  gegen?: string;
  /** Was ihr erstattet wird; es zählt bei ihr und hier nur, wenn sie an dem Tag auch verrechnet ist (jeGegenrechnung) */
  erstattet?: number;
}

function inReihenfolge(ausgleiche: readonly Buchung[], verrechnungen: readonly Verrechnung[]): Ereignis[] {
  const ausgleich = (b: Buchung) => ({ id: b.id, date: b.date, hebtAuf: b.reversesId, position: b.position ?? Number.MAX_SAFE_INTEGER });
  const gegenrechnungen = new Map(verrechnungen.map((v) => [v.gegen ?? v.id, v]));
  return [
    ...ausgleiche.map((b) => ({ ...ausgleich(b), zahlung: b })),
    ...verrechnungen.map((v) => ({
      id: v.id,
      date: v.date,
      hebtAuf: v.hebtAuf ?? null,
      position: v.position,
      verrechnung: { ...v, zeilen: v.zeilen.flatMap(umhaengungGetrennt) },
      gegen: v.gegen ?? v.id,
    })),
    ...[...gegenrechnungen].flatMap(([gegen, { gesamt, erstattungen = [] }]) =>
      erstattungen.map((b) => ({ ...ausgleich(b), gegen, erstattet: -Math.sign(gesamt) * offenerSaldo(b) })),
    ),
  ].sort((a, b) => a.position - b.position);
}

/** Die Verrechnungen, die nach `ereignis` gelten: Eine Aufhebung gibt das Entgelt ab ihrer Stelle zurück */
const verrechnetNach = (aktiv: Verrechnung[], { hebtAuf, verrechnung }: Ereignis) =>
  verrechnung ? (hebtAuf ? aktiv.filter((a) => a.id !== hebtAuf) : [...aktiv, verrechnung]) : aktiv;

/** Skonto und Forderungsausfall: Von ihnen zählt nur die Berichtigung */
const bringtNichts = ({ zahlung }: Ereignis) => zahlung !== undefined && istAusbuchung(zahlung.kontenrahmen, zahlung.zeilen);

/** Eine Rechnung nach den Ereignissen bis zu einem Tag */
interface Zwischenstand {
  erfasst: Stand;
  /** Davon bezahlt, ohne Skonto und Forderungsausfall */
  bezahlt: number;
  aktiv: Verrechnung[];
  /** Je Gegenrechnung, was ihr erstattet ist */
  erstattet: ReadonlyMap<string, number>;
  /** Je Gegenrechnung, was dann verrechnet ist */
  verrechnet: Verrechnung[];
  /** Zahlungen und Verrechnungen, die dann gelten */
  gelten: Ereignis[];
}

/**
 * Der offene Posten, an dem sich misst, wie weit bezahlt ist, was `gegen` umhängt: nicht der am Tag, sondern der, als die letzte
 * geltende Zahlung oder Verrechnung von `gegen` gebucht wurde (`offenBei`), denn nach ihm verteilt sich die Zahlung. Erlässt danach
 * eine andere Korrektur den Rest, fließt nichts, und nichts zieht um.
 */
function gemessenAn({ gelten }: Zwischenstand, gegen: string, offenBei: ReadonlyMap<string, number>): number {
  const letzte = gelten.filter((e) => e.zahlung || e.gegen === gegen).reduce((a, b) => (b.position > a.position ? b : a));
  return offenBei.get(letzte.id)!;
}

/** `stand` nach dem Ereignis `e`, das selbst `eigen` ausgleicht */
function standNach(stand: Zwischenstand, e: Ereignis, eigen: Stand): Zwischenstand {
  const aktiv = verrechnetNach(stand.aktiv, e);
  const erstattet = e.gegen && e.erstattet ? new Map(stand.erstattet).set(e.gegen, (stand.erstattet.get(e.gegen) ?? 0) + e.erstattet) : stand.erstattet;
  const gilt = (e.zahlung && !bringtNichts(e)) || e.verrechnung ? [e] : [];
  return {
    erfasst: verrechneStand(stand.erfasst, eigen, 1),
    bezahlt: stand.bezahlt + (bringtNichts(e) ? 0 : eigen.betrag),
    aktiv,
    erstattet,
    verrechnet: jeGegenrechnung(aktiv, erstattet),
    gelten: e.hebtAuf ? stand.gelten.filter((g) => g.id !== e.hebtAuf) : [...stand.gelten, ...gilt],
  };
}

/** Was dem Erfassten zum Rest nach den Verrechnungen fehlt, wenn die Rechnung erledigt ist */
function fehlbetrag(kr: Kontenrahmen, rest: Rahmen, erfasst: Stand): Stand | undefined {
  return erfasst.betrag === rest.gesamt ? verrechneStand(standBei(kr, rest, rest.gesamt, "sonst", erfasst.kosten.length > 0), erfasst, -1) : undefined;
}

/**
 * Was die Verrechnungen nur auf andere Kostenstellen hängen, so weit die Rechnung bezahlt ist; je Zeile zusammen null. Gemessen je
 * Gegenrechnung (gemessenAn) oder für alle an `offen`. Nach Datum kann mehr bezahlt als offen sein, wenn die Verrechnung vor die
 * Aufhebung einer Zahlung datiert ist.
 */
function umgehaengt(sicht: Sicht, stand: Zwischenstand, leer: Stand, offenBei: ReadonlyMap<string, number>, offen?: number): Stand {
  const teile = stand.verrechnet.map((v) => ({ kosten: sicht.rest([v]).umgehaengt, gesamt: offen ?? gemessenAn(stand, v.gegen ?? v.id, offenBei) }));
  const kostenDer = (i: number) =>
    teile.reduce<Kostenanteile[number]>(
      (summe, t) => kostenZusammen(summe, saldierterKostenstand(t.kosten?.[i], t.gesamt, Math.min(stand.bezahlt, t.gesamt))),
      undefined,
    );
  return { ...leer, kosten: leer.kosten.map((_, i) => kostenDer(i) ?? []) };
}

/**
 * Je Buchung, was sich mit ihr an der Berichtigung ändert (rechnungsAnteile). Nach Datum, nicht in der Reihenfolge der Buchungen:
 * Hebst du 2026 eine Zahlung zu ihrem Tag in 2025 auf, fiele sonst 2025 eine Berichtigung weg, die es erst 2026 gab.
 */
function berichtigungen(
  ereignisse: readonly Ereignis[],
  eigene: ReadonlyMap<string, Stand>,
  leer: Stand,
  noetigNach: (e: Ereignis, stand: Zwischenstand) => Stand,
) {
  const result = new Map<string, Stand>();
  const anfang: Zwischenstand = { erfasst: leer, bezahlt: 0, aktiv: [], erstattet: new Map(), verrechnet: [], gelten: [] };
  // let: der Stand nach jedem Ereignis, und die Berichtigung, die seitdem gilt; das nächste zählt nur den Unterschied dazu.
  let [stand, gilt] = [anfang, leer];
  for (const e of [...ereignisse].sort((a, b) => a.date.localeCompare(b.date))) {
    stand = standNach(stand, e, eigene.get(e.id)!);
    const noetig = noetigNach(e, stand);
    result.set(e.id, verrechneStand(noetig, gilt, -1));
    gilt = noetig;
  }
  return result;
}

/**
 * Was jede Buchung zu einer Rechnung in der EÜR bewirkt, als Anteil an deren Zeilen. Jede Teilzahlung zählt gegen das bereits
 * Erfasste; eine Gegenbuchung hebt genau ihre ursprünglichen Anteile auf. Verrechnungen wirken wie eine Zahlung ohne Geld: Sie
 * nehmen das Entgelt der Gegenrechnung aus dem Mix, und zwar an ihrer Stelle in der Reihenfolge der Buchungen — eine Zahlung
 * davor verteilt sich über die volle Rechnung, eine danach über den Rest (#877).
 *
 * Sobald die Rechnung eine Korrektur und eine Ausbuchung hat (`korrektur`), zählen Ausbuchungen und Zahlungen, wie sie gebucht
 * sind (#3907): Die Ausbuchung trägt dann nur die Sätze, die nach der Korrektur übrig sind, auch wenn noch nichts verrechnet ist,
 * und der gespeicherte Anteil steht auch in der Voranmeldung.
 *
 * Bei Soll meldet die Voranmeldung Rechnung, Korrektur und Ausbuchung, nicht die Zahlungen. Tragen Zahlungen von vor der
 * Verrechnung noch die Sätze der vollen Rechnung, wichen die Einnahmen davon ab. Solange die Rechnung erledigt ist, gilt deshalb
 * eine Berichtigung: Entgelt gegen Umsatzsteuer, zusammen null. Sie zählt am Tag, an dem die Rechnung erledigt ist, damit ein
 * früheres Jahr bleibt, wie es war, und fällt am Tag der Aufhebung weg, die sie wieder öffnet (berichtigungen). Bei Ist melden
 * die Zahlungen, die EÜR folgt ihnen ohne Berichtigung.
 *
 * Hängt eine verrechnete Korrektur Umsatz nur auf eine andere Kostenstelle um, zieht davon so viel um, wie die Rechnung bezahlt
 * ist, bei Ist und Soll am Tag einer Zahlung oder ihrer eigenen Verrechnung. Bliebe es im Mix der Zahlungen, stünde es nach einer
 * Aufhebung noch dort und käme mit der Erstattung der Korrektur ein zweites Mal.
 *
 * Eine Erstattung auf ein Storno, dessen Rechnung verrechnet war (`unbezahlt`, unbezahlterTeil), nimmt die Sätze der Zahlungen
 * zurück, vor #3862 die des Stornos. Welches von beidem, sagt ihr gespeicherter Anteil. Mit Korrektur und Ausbuchung sind es bei
 * Soll immer die der Zahlungen (`wieGezahlt`): Die Voranmeldung meldet die Erstattung nicht, und am Ende bleibt keine Einnahme.
 */
export function rechnungsAnteile(
  kr: Kontenrahmen,
  zeilen: Zeile[],
  gesamt: number,
  ausgleiche: Buchung[],
  { verrechnungen = [], kosten, unbezahlt, wieGezahlt = false, korrektur }: Umstaende = {},
): Map<string, number[]> {
  const mitKosten = Boolean(
    kosten && [zeilen, ...verrechnungen.map((v) => v.zeilen), unbezahlt?.(Infinity).zeilen ?? []].some((liste) => liste.some((z) => z.kostenanteile)),
  );
  const leer: Stand = { betrag: 0, anteile: zeilen.map(() => 0), kosten: mitKosten ? zeilen.map(() => undefined) : [] };
  /** Was jede Buchung selbst ausgleicht, ohne Berichtigung; genau das nimmt ihre Aufhebung zurück */
  const eigene = new Map<string, Stand>();
  /** Der offene Posten der Rechnung, nachdem sie gebucht ist */
  const offenBei = new Map<string, number>();
  let aktiv: Verrechnung[] = [];
  let erfasst = leer;

  const { jeZeile, jeSchluessel } = sichten(kr, zeilen, gesamt);
  const eigenerAnteil = (b: Buchung, position: number, wieGebucht: boolean, sicht: Sicht) => {
    const betrag = -offenerSaldo(b);
    const restOhne = (weg: readonly Verrechnung[]) => sicht.rest(weg, (satz) => Boolean(b.anteile?.some((s) => s.rate === satz)));
    const verteiltAuf = (rest: Rahmen) => standBei(kr, rest, erfasst.betrag + betrag, b.sourceType === "import" ? "importZahlung" : "sonst", mitKosten);
    const rest = restOhne(aktiv);
    const gezahlt = unbezahlt ? restOhne([unbezahlt(position)]) : undefined;
    if (wieGezahlt && gezahlt?.gesamt) return verrechneStand(verteiltAuf(gezahlt), erfasst, -1);
    const moeglich = [verteiltAuf(rest)];
    // Passen beide je Steuersatz, gilt die Zahlung: Dann weicht nur die Kostenstelle ab. Ohne gespeicherten Anteil gilt das Storno.
    if (gezahlt) moeglich[b.anteile ? "unshift" : "push"](verteiltAuf(gezahlt));
    const vorlagen = vorlagenFuer(rest, sicht.rest([]), erfasst);
    const nachBuchung = wieGebucht ? standWieGebucht(kr, vorlagen, erfasst, betrag, b.anteile) : undefined;
    if (nachBuchung) moeglich.push(nachBuchung);
    const eigen = naechster(
      kr,
      zeilen,
      moeglich.map((stand) => verrechneStand(stand, erfasst, -1)),
      b.anteile,
    );
    if (!mitKosten || !wieGebucht || !istAusbuchung(b.kontenrahmen, b.zeilen)) return eigen;
    // Stehen Zahlungen noch bei der Kostenstelle einer zurückgenommenen Position, verschiebt sie die nächste Zahlung oder die
    // Berichtigung. Eine Ausbuchung nähme die Verschiebung auf sich, und dort zählt sie nicht.
    return { ...eigen, kosten: kostenNachVorlagen(vorlagen, betrag, eigen.anteile) };
  };

  const ereignisse = inReihenfolge(ausgleiche, verrechnungen);
  for (const ereignis of ereignisse) {
    const { id, hebtAuf, position, zahlung } = ereignis;
    // Zahlungen vor einer Aufhebung bleiben beim damaligen Rest
    aktiv = verrechnetNach(aktiv, ereignis);
    const original = hebtAuf ? eigene.get(hebtAuf) : undefined;
    const mitBeidem = korrektur !== undefined && position >= korrektur.ab;
    // Davor bleibt jede Steuerzeile für sich, sonst verschöbe die Ausbuchung Cents früherer Zahlungen
    const sicht = mitBeidem ? jeSchluessel : jeZeile;
    erfasst = sicht.stand(erfasst);
    const eigen = original ? verrechneStand(leer, original, -1) : zahlung ? eigenerAnteil(zahlung, position, mitBeidem, sicht) : leer;
    erfasst = sicht.stand(verrechneStand(erfasst, eigen, 1));
    eigene.set(id, eigen);
    offenBei.set(id, jeZeile.rest(jeGegenrechnung(aktiv, new Map())).gesamt);
  }
  // let: ob die Rechnung bis zu diesem Tag beides hat; davor gibt es keine Berichtigung.
  let gibtBeides = false;
  const berichtigung = berichtigungen(ereignisse, eigene, leer, ({ position, erstattet }, stand) => {
    gibtBeides ||= korrektur !== undefined && erstattet === undefined && position >= korrektur.ab;
    const rest = gibtBeides && !korrektur!.zahlungenMelden ? jeSchluessel.rest(stand.verrechnet) : undefined;
    const fehlt = rest && fehlbetrag(kr, rest, jeSchluessel.stand(stand.erfasst));
    if (!mitKosten) return fehlt ?? leer;
    return verrechneStand(fehlt ?? leer, umgehaengt(gibtBeides ? jeSchluessel : jeZeile, stand, leer, offenBei, fehlt && rest?.gesamt), 1);
  });
  const wirkungen = ereignisse.map((e) => [e.id, verrechneStand(bringtNichts(e) ? leer : eigene.get(e.id)!, berichtigung.get(e.id)!, 1)] as const);
  if (mitKosten) for (const [id, w] of wirkungen) kosten!.set(id, w.kosten);
  return new Map(wirkungen.map(([id, w]) => [id, w.anteile]));
}
