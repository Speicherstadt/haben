import { type AssetMethod, betriebeAktiv, type Cents, ordneBetriebeZu, type PositionBetrieb, vorsteuerVorgabe, wertgrenzenIssues } from "@haben/core";
import { and, eq, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { listBetriebe } from "../kostenstellen/index.ts";
import { type Company, kleinunternehmerHistory } from "../stammdaten/index.ts";

/*
 * Grenzen von GWG und Sammelposten an einer Anlage (wertgrenzenIssues): Sie gelten netto, die Anschaffungskosten enthalten
 * ohne Vorsteuerabzug aber die Umsatzsteuer (#3922). Beim Buchen eines Belegs prüft buchungsreife das Netto der Positionen.
 */

interface GrenzAnlage {
  method: AssetMethod;
  acquisitionDate: string;
  cost: Cents;
  kost1Id?: string | null | undefined;
  documentId?: string | null;
  documentAssetNumber?: number | null;
}

/**
 * Meldungen zur Grenze für `betrag`: die Anschaffungskosten der Anlage, nach einem IAB die geminderten (§ 7g Abs. 2 Satz 3
 * EStG). Mit Beleg zählt sein Netto, anteilig zum Betrag. Ohne Beleg ohne Vorsteuerabzug reicht es, wenn der Betrag selbst
 * oder der Betrag ohne 19 % Umsatzsteuer in die Grenzen passt: Ob er sie enthält, weiß Haben dort nicht.
 */
export async function wertgrenzenDerAnlage(q: Db | Tx, company: Company, anlage: GrenzAnlage, betrag: Cents): Promise<string[]> {
  if (anlage.documentId) {
    const netto = await belegNetto(q, anlage.documentId, anlage.documentAssetNumber ?? 1);
    return wertgrenzenIssues(anlage.method, Math.round((betrag * netto) / anlage.cost));
  }
  const issues = wertgrenzenIssues(anlage.method, betrag);
  if (issues.length === 0 || (await mitVorsteuerabzug(q, company, anlage))) return issues;
  return wertgrenzenIssues(anlage.method, Math.round((betrag * 100) / 119));
}

/** Vorsteuerabzug am Anschaffungstag: nie als Kleinunternehmer, sonst nach dem Betrieb der KOST1, ohne sie dem Rückfall (#484) */
async function mitVorsteuerabzug(q: Db | Tx, company: Company, { acquisitionDate, kost1Id = null }: GrenzAnlage): Promise<boolean> {
  const kleinunternehmer = (await kleinunternehmerHistory(q))(acquisitionDate);
  const betrieb = betriebeAktiv(company) ? await betriebDerKost1(q, kost1Id) : null;
  return vorsteuerVorgabe({ kleinunternehmer, ohneVorsteuerabzug: company.ohneVorsteuerabzug }, betrieb) !== 0;
}

async function betriebDerKost1(q: Db | Tx, kost1Id: string | null): Promise<PositionBetrieb | null> {
  const cc = schema.costCenters;
  const zuordnung = new Map(
    kost1Id ? (await q.select({ id: cc.id, betriebId: cc.betriebId }).from(cc).where(eq(cc.id, kost1Id))).map((k) => [k.id, k.betriebId]) : [],
  );
  const position = { kost1Id };
  return ordneBetriebeZu([position], zuordnung, await listBetriebe(q)).get(position) ?? null;
}

/** Netto der Anlage am Beleg wie beim Buchen (anlagenIssues): bei mehreren Anlagen ihre Positionen, sonst der Beleg */
async function belegNetto(q: Db | Tx, documentId: string, assetNumber: number): Promise<Cents> {
  const d = schema.documents;
  const [doc] = await q.select({ net: d.net, weitere: d.furtherAssets, abrechnung: d.abrechnung }).from(d).where(eq(d.id, documentId));
  if (!doc!.weitere?.length || doc!.abrechnung) return doc!.net;
  const s = schema.documentSplits;
  const positionen = await q
    .select({ net: s.net })
    .from(s)
    .where(and(eq(s.documentId, documentId), sql`coalesce(${s.assetNumber}, 1) = ${assetNumber}`));
  return positionen.reduce((summe, p) => summe + p.net, 0);
}
