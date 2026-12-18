import { betriebeAktiv, vorsteuerVorgabe, type BasisPoints } from "@haben/core";
import { inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { listBetriebe } from "../kostenstellen/index.ts";
import type { Company } from "../stammdaten/index.ts";
import { istEntnahme, type Belegposition } from "./positionen.ts";
import type { DocumentInput } from "./beleg-schema.ts";

/*
 * Vorsteuerabzug nach Betrieb (#484, § 15 Abs. 4 UStG): Jede betriebliche Position gehört über ihre KOST1 zu einem Betrieb, ohne
 * KOST1 oder mit KOST1 ohne Betrieb zum Rückfall-Betrieb. Der Betrieb sagt, ob seine Positionen Vorsteuer abziehen (vorsteuerVorgabe).
 * Gehören alle Positionen zu einem Betrieb, gilt dessen Abzug für den ganzen Beleg wie bisher die Firmendaten; bei mehreren
 * Betrieben hält Haben den Abzug je Position fest (document_splits.vorsteuer_anteil).
 */

/** Der Betrieb einer Position, so viel der Vorsteuerabzug braucht */
export interface PositionBetrieb {
  id: string;
  ohneVorsteuerabzug: boolean | null;
}

type PositionArt = Pick<Belegposition, "category" | "taxRate">;
export type BetriebeJePosition<P = Belegposition> = ReadonlyMap<P, PositionBetrieb>;

/** Die Betriebe der betrieblichen Positionen; leer, wenn mehrere Betriebe nicht eingeschaltet sind */
export async function betriebeDerPositionen(
  q: Db | Tx,
  positionen: readonly Belegposition[],
  firma: Pick<Company, "rechtsform" | "mehrereBetriebe">,
): Promise<BetriebeJePosition> {
  const betrieb = positionen.filter((p) => !istEntnahme(p));
  if (betrieb.length === 0 || !betriebeAktiv(firma)) return new Map();
  const betriebe = await listBetriebe(q);
  const fallback = betriebe.find((b) => b.isFallback);
  const kennungen = [...new Set(betrieb.flatMap((p) => (p.kost1Id ? [p.kost1Id] : [])))];
  const cc = schema.costCenters;
  const zuordnung = new Map(
    kennungen.length === 0
      ? []
      : (await q.select({ id: cc.id, betriebId: cc.betriebId }).from(cc).where(inArray(cc.id, kennungen))).map((k) => [k.id, k.betriebId]),
  );
  return new Map(
    betrieb.flatMap((p) => {
      const gefunden = betriebe.find((b) => b.id === (p.kost1Id ? zuordnung.get(p.kost1Id) : null)) ?? fallback;
      return gefunden ? [[p, { id: gefunden.id, ohneVorsteuerabzug: gefunden.ohneVorsteuerabzug }] as const] : [];
    }),
  );
}

/** Die Firma mit dem Abzug des einen Betriebs, zu dem alle Positionen gehören (sofern er einen angibt), sonst unverändert */
export function firmaDesBetriebs<F extends { ohneVorsteuerabzug: boolean }>(firma: F, betriebe: BetriebeJePosition<unknown>): F {
  const ids = new Set([...betriebe.values()].map((b) => b.id));
  const abzug = ids.size === 1 ? [...betriebe.values()][0]!.ohneVorsteuerabzug : null;
  return abzug === null ? firma : { ...firma, ohneVorsteuerabzug: abzug };
}

/** Mehr als ein Betrieb unter den Positionen: dann gibt es keinen einheitlichen manuellen Anteil am Beleg (#484) */
export function hatMehrereBetriebe(betriebe: BetriebeJePosition<unknown>): boolean {
  return new Set([...betriebe.values()].map((b) => b.id)).size >= 2;
}

/** Der Abzug jeder betrieblichen Position nach ihrem Betrieb; null, wenn alle zu höchstens einem Betrieb gehören */
export function vorgabenJePosition<P extends PositionArt>(
  firma: { kleinunternehmer: boolean; ohneVorsteuerabzug: boolean },
  betriebe: BetriebeJePosition<P>,
): ReadonlyMap<P, BasisPoints> | null {
  if (!hatMehrereBetriebe(betriebe)) return null;
  return new Map([...betriebe].map(([p, b]) => [p, vorsteuerVorgabe(firma, b)]));
}

/** Wie `vorgaben`, aber 0 in Sätzen ohne Abzug (Geschenke, unter 10 % Nutzung; saetzeOhneVorsteuerabzug): so gilt es beim Buchen */
export function wirksameAnteile<P extends PositionArt>(
  vorgaben: ReadonlyMap<P, BasisPoints>,
  ohneAbzug: ReadonlySet<BasisPoints>,
): ReadonlyMap<P, BasisPoints> {
  return new Map([...vorgaben].map(([p, anteil]) => [p, ohneAbzug.has(p.taxRate) ? 0 : anteil]));
}

/** Die verschiedenen Anteile der Positionen eines Satzes; mehr als einer heißt: gemischter Abzug. Zu 0 % gibt es keine Vorsteuer, also keinen. */
export function anteileDesSatzes<P extends PositionArt>(anteile: ReadonlyMap<P, BasisPoints>, taxRate: BasisPoints): BasisPoints[] {
  if (taxRate === 0) return [];
  return [...new Set([...anteile].flatMap(([p, anteil]) => (p.taxRate === taxRate ? [anteil] : [])))];
}

/**
 * Was bei Positionen in mehreren Betrieben gegen das Buchen spricht (nur mit `anteile`, wirksameAnteile): ein abweichender Anteil am Beleg
 * oder Satz gilt für alle Positionen und damit für alle Betriebe nicht; und ein Satz mit Positionen mit und ohne Abzug
 * trägt jede Zeile einzeln, was § 13b, geparkte Vorsteuer, erstattetes Bezahltes und die Abrechnung nicht können (docs/belege.md).
 */
export function betriebeVorsteuerHinweise(
  doc: { vorsteuerAnteil: number | null; reverseCharge: string | null; erstattetBezahltes: boolean; abrechnung: unknown },
  amounts: readonly { vorsteuerAnteil: number | null }[],
  anteile: ReadonlyMap<PositionArt, BasisPoints> | null,
  /** Die Leistung ist beim Buchen noch nicht ausgeführt (leistungNochNichtAusgefuehrt) */
  spaeter: boolean,
): { text: string; feld?: keyof DocumentInput }[] {
  if (!anteile) return [];
  const hinweise: { text: string; feld?: keyof DocumentInput }[] = [];
  if (doc.vorsteuerAnteil !== null || amounts.some((a) => a.vorsteuerAnteil !== null))
    hinweise.push({ text: "Einen abweichenden Vorsteueranteil gibt es nur, wenn alle Positionen zum selben Betrieb gehören", feld: "vorsteuerAnteil" });
  const gemischt = [...anteile.keys()].some((p) => anteileDesSatzes(anteile, p.taxRate).length > 1);
  if (gemischt && (doc.reverseCharge || doc.erstattetBezahltes || spaeter || doc.abrechnung))
    hinweise.push({
      text: "Positionen mit und ohne Vorsteuerabzug im selben Steuersatz gibt es nicht mit § 13b, erstattetem Bezahltem, noch nicht ausgeführter Leistung oder Abrechnung; teile den Beleg auf",
    });
  return hinweise;
}
