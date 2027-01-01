import {
  firmaBeimBezug,
  firmaDesBetriebs,
  hatMehrereBetriebe,
  istGegenstand,
  ordneBetriebeZu,
  positionenInEuro,
  PRIVATENTNAHME,
  privatSatz,
  saetzeOhneVorsteuerabzug,
  steuerDerBelegpositionen,
  unterMindestnutzung,
  wirksameVorsteuer,
  type BasisPoints,
  type DocumentRateAmount,
  type NettoSteuer,
} from "@haben/core";
import { vorsteuerAnteilWeichtAb } from "../../../components/VorsteuerAnteil.tsx";
import { mitGeltenderSteuer, mitSteuerLautBeleg, steuerJeZeile } from "./-beleg-entnahme-steuer.ts";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { type Basis, istAnteil, speicherzeilen, type PositionState } from "./-beleg-positionen.ts";
import { entnahmenJeSatz, entnahmenVon } from "./-beleg-privatanteil.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

export const RUNDUNG_MINDESTNUTZUNG =
  "Die Rundung auf Cent würde den Vorsteuerabzug ändern. Prüfe Betrag und Steuer laut Beleg oder wähle Privatentnahme für die ganze Position.";

/** Die Firma, wie sie am eingegebenen Tag der Leistung besteuert war, wie beim Buchen (firmaDesBelegs) */
export const firmaImFormular = (data: Detail, f: Pick<Detail["document"], "documentDate" | "serviceFrom" | "serviceTo">) =>
  firmaBeimBezug({ kleinunternehmer: data.kleinunternehmer, ohneVorsteuerabzug: data.ohneVorsteuerabzug }, data.kleinunternehmerStand, f);

/**
 * Beim Öffnen: Weicht der Abzug von dem ab, was heute für die Firma gilt? Durch einen Anteil am Beleg oder, im Entwurf, weil
 * die Firma am Tag der Leistung anders besteuert war
 */
export const vorsteuerWeichtAb = (data: Detail) =>
  (data.document.status !== "gebucht" && firmaImFormular(data, data.document).kleinunternehmer !== data.kleinunternehmer) ||
  vorsteuerAnteilWeichtAb(data.ohneVorsteuerabzug, [data.document.vorsteuerAnteil, ...data.amounts.map((a) => a.vorsteuerAnteil)]);

/** Derselbe Privatanteil für die Vorsteuervorschau und den Hinweis an der einzelnen Position. */
export function vorsteuerVorschau(
  f: DocumentFields,
  rowState: DocumentRows,
  data: Detail,
  locked: boolean,
  foreign: boolean,
  belegt: PositionState[],
  parsed: readonly DocumentRateAmount[],
  euroRows: readonly DocumentRateAmount[] | null,
) {
  const basis = f.reverseCharge ? "netto" : rowState.basis;
  // Gebucht gelten die gespeicherten Beträge; bei einer Abrechnung wie in documentInput
  const verteilen = !locked && !data.document.abrechnung;
  const gezeigt = verteilen ? mitGeltenderSteuer(rowState.positionen, parsed, basis) : rowState.positionen;
  // Am gebuchten Altbeleg rechnet der Prozentsatz am Beleg; seine Unterzeilen (anteilAmBeleg) zählten den Anteil ein zweites Mal
  const positionen = locked && data.privatanteilAmBeleg ? gezeigt.filter((p) => !istAnteil(p)) : gezeigt;
  const schluessel = new Set(belegt.map((p) => p.key));
  const zaehlt = (p: PositionState) => schluessel.has(p.key);
  const teile = entnahmenVon(positionen, basis, zaehlt);
  const zeilen = teile.size && (euroRows || belegt.some((p) => istGegenstand(p.category))) ? speicherzeilen(positionen, basis, teile) : [];
  const { unterGrenze, rundungsfehler } = mindestnutzungImFormular(positionen, zeilen, foreign, parsed);
  const euro = euroRows?.map((row, i) => ({ ...row, originalTax: f.reverseCharge ? 0 : parsed[i]!.tax }));
  const saetze = [...new Set(unterGrenze.values())];
  const betriebe = betriebeDerVorschau(positionen, basis, data, firmaImFormular(data, f), foreign, belegt, parsed, euroRows, teile, saetze);
  const verteilt = verteilen ? steuerJeZeile(positionen, basis, teile, parsed) : undefined;
  return {
    /** Womit die Unterzeilen „davon privat“ rechnen: Positionen mit ihrer Steuer laut Beleg */
    geltendePositionen: locked && !data.document.abrechnung ? mitSteuerLautBeleg(gezeigt, parsed, basis) : gezeigt,
    /**
     * Steuer je Zeile, wie sie gespeichert wird, für „betrieblich“ brutto. Netto zählt sie dort nicht mit, und ihr
     * Rundungscent machte aus 50 % 50,03 %. In Belegwährung ist sie nicht gespeichert.
     */
    gespeicherteSteuer: foreign || basis === "netto" ? undefined : verteilt,
    entnahmen: entnahmenJeSatz(positionen, basis, zaehlt, teile, verteilt),
    entnahmenInEuro: euro && zeilen.length ? verknuepfteEntnahmen(zeilen, locked ? data.positionen : positionenInEuro(zeilen, euro)) : null,
    unterGrenze,
    rundungsfehler,
    privateShareAmBeleg: data.privatanteilAmBeleg ? data.document.privateShare : 0,
    vorsteuerBeleg: {
      value: f.vorsteuerAnteil,
      company: locked ? data : betriebe.firma,
      heuteKleinunternehmer: data.kleinunternehmer,
      booked: locked,
      storedDeduction: data.document.vorsteuerAbzug,
      prozentAmBeleg: data.privatanteilAmBeleg,
      saetzeOhneAbzug: [...saetzeOhneVorsteuerabzug(belegt), ...saetze],
      unterGrenze: saetze,
      positionen: locked ? data.positionen : betriebe.positionen,
      ...(locked ? {} : { satzAnteile: betriebe.satzAnteile, vorgabeVon: betriebe.vorgabeVon }),
    },
  };
}

/**
 * Der Vorsteuerabzug des Entwurfs nach den Betrieben der Positionen (#484): dieselbe Auflösung wie beim Buchen
 * (ordneBetriebeZu, wirksameVorsteuer). Ohne eingeschaltete Betriebe gelten die Firmendaten wie bisher.
 */
function betriebeDerVorschau(
  positionen: readonly PositionState[],
  basis: Basis,
  data: Detail,
  firma: ReturnType<typeof firmaImFormular>,
  foreign: boolean,
  belegt: PositionState[],
  parsed: readonly DocumentRateAmount[],
  euroRows: readonly DocumentRateAmount[] | null,
  teile: Parameters<typeof speicherzeilen>[2],
  unterGrenze: readonly BasisPoints[],
) {
  const ohne = { firma, positionen: [], satzAnteile: undefined, vorgabeVon: "firma" } as const;
  if (!data.betriebe) return ohne;
  const betriebe = ordneBetriebeZu(
    belegt.filter((p) => p.category !== PRIVATENTNAHME),
    new Map(data.kostenstellen.map((k) => [k.id, k.betriebId])),
    data.betriebe,
  );
  if (!hatMehrereBetriebe(betriebe)) return { ...ohne, firma: firmaDesBetriebs(firma, betriebe), vorgabeVon: "betrieb" } as const;
  const wirksam = wirksameVorsteuer(firma, { vorsteuerAnteil: null }, parsed, belegt, betriebe);
  // Die Steuer je Position, nur um die abziehbare Steuer eines gemischten Satzes zu teilen
  const saetze = foreign ? euroRows : parsed;
  const zeilen = speicherzeilen(positionen, basis, teile);
  const steuern = saetze ? steuerDerBelegpositionen(zeilen, saetze) : [];
  return {
    firma: wirksam.vorsteuerAnteil === null ? firma : { ...firma, ohneVorsteuerabzug: wirksam.vorsteuerAnteil === 0 },
    positionen: zeilen.flatMap((z, i) => {
      const anteil = wirksam.anteile.get(belegt.find((p) => p.key === z.key)!);
      return z.category === PRIVATENTNAHME || anteil === undefined || steuern[i] === undefined
        ? []
        : [{ category: z.category, taxRate: z.taxRate, tax: steuern[i]!, vorsteuerAnteil: unterGrenze.includes(z.taxRate) ? 0 : anteil }];
    }),
    satzAnteile: new Map(wirksam.wirksameBetraege.map((a) => [a.taxRate, a.vorsteuerAnteil])),
    vorgabeVon: "betriebe",
  } as const;
}

/** Wie beim Buchen wird die verknüpfte Entnahme vom Euro-Brutto abgespalten. Gebucht zählen die gespeicherten Eurobeträge. */
function verknuepfteEntnahmen(zeilen: ReturnType<typeof speicherzeilen>, euro: readonly (NettoSteuer & { category: string | null; taxRate: BasisPoints })[]) {
  const saetze = new Set(zeilen.filter((p) => p.parentId).map((p) => p.taxRate));
  const entnahmen = new Map<BasisPoints, NettoSteuer>();
  for (const p of euro) {
    if (p.category !== PRIVATENTNAHME || !saetze.has(p.taxRate)) continue;
    const bisher = entnahmen.get(p.taxRate) ?? { net: 0, tax: 0 };
    entnahmen.set(p.taxRate, { net: bisher.net + p.net, tax: bisher.tax + p.tax });
  }
  return entnahmen;
}

/**
 * Die eingegebene Nutzung entscheidet. Ergäben die gespeicherten Cent nach dem Öffnen die andere Seite der Grenze,
 * hält Speichern an. Bei 34,99 € etwa runden 90 % und 90,01 % auf dieselben 31,49 €. Auch die Steuer laut Beleg kann
 * die Grenze um einen Cent verschieben, daher wie beim Speichern auf die Positionen verteilen.
 */
function mindestnutzungImFormular(
  positionen: readonly PositionState[],
  zeilen: ReturnType<typeof speicherzeilen>,
  fremd: boolean,
  saetze: readonly DocumentRateAmount[],
) {
  const unterGrenze = new Map<number, BasisPoints>();
  const rundungsfehler = new Set<number>();
  if (!zeilen.length) return { unterGrenze, rundungsfehler };
  const steuern = fremd ? [] : steuerDerBelegpositionen(zeilen, saetze);
  const betrag = (i: number) => zeilen[i]!.net + (steuern[i] ?? 0);
  for (const [i, zeile] of zeilen.entries()) {
    if (!zeile.parentId || !zeile.taxRate) continue;
    const kategorie = zeilen[zeile.parentId - 1]!.category;
    if (!istGegenstand(kategorie)) continue;
    const anteil = positionen.find((p) => p.key === zeile.key)!;
    const nachBetrag = unterMindestnutzung(kategorie, betrag(zeile.parentId - 1) + betrag(i), betrag(i), fremd ? zeile.taxRate : undefined);
    const prozent = anteil.fest ? null : privatSatz(anteil.prozent);
    const ausgeschlossen = prozent === null ? nachBetrag : prozent > 90;
    if (ausgeschlossen) unterGrenze.set(anteil.key, zeile.taxRate);
    if (ausgeschlossen !== nachBetrag) rundungsfehler.add(anteil.key);
  }
  return { unterGrenze, rundungsfehler };
}
