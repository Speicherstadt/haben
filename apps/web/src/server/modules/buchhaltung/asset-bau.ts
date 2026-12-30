import {
  ASSET_KIND_KEYS,
  ASSET_METHOD_KEYS,
  AssetError,
  asCompleted,
  assetAccount,
  assetIssues,
  completionIssues,
  constructionCost,
  germanDay,
  iabAnlagenbasis,
  inBasisPoints,
  wirtschaftsjahrNummer,
  isUnderConstruction,
  constructionAccountIssues,
} from "@haben/core";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { withAdditions } from "./asset-nachtrag.ts";
import { elektroIssues, methodValues } from "./asset-methoden.ts";
import { scheduleInput } from "./asset-plan.ts";
import { iabFristAbgelaufen, iabSperre } from "./iab-pruefungen.ts";
import { type Asset, AssetUserError, issuesMessage } from "./assets.ts";
import { openBooks, post } from "./ledger.ts";

/*
 * Anlage im Bau (#3466): Belege buchen ihre Kosten auf das Konto im Bau (SKR03 0498, SKR04 0785), bis die Anlage fertig ist;
 * bis dahin keine AfA. Die Fertigstellung bucht die Herstellungskosten ohne Gewinnwirkung auf das Anlagekonto ihrer Art um,
 * die AfA läuft ab dem Monat der Fertigstellung (§ 9a EStDV, § 7 Abs. 1 Satz 4 EStG). Den Rechenweg hält afa-herstellung.ts in
 * @haben/core, den Ausweis in AVEÜR und E-Bilanz docs/anlagen.md („Anlage im Bau“).
 */

export const assetCompletionSchema = z.object({
  /** Tag, ab dem die Anlage ihrer Zweckbestimmung entsprechend genutzt werden kann (H 7.4 „Fertigstellung“ EStH) */
  date: z.iso.date(),
  kind: z.enum(ASSET_KIND_KEYS),
  method: z.enum(ASSET_METHOD_KEYS),
  usefulLifeMonths: z.number().int().min(1).max(600).nullable(),
  degressiveRate: inBasisPoints(z.number().int().min(1).max(3000)).nullable().optional(),
});

export type AssetCompletion = z.infer<typeof assetCompletionSchema>;

/**
 * Was gegen die Hinzurechnung der zugeordneten IAB im Jahr der Fertigstellung spricht (§ 7g Abs. 2 EStG): Erst jetzt stehen
 * Investitionsjahr und Herstellungskosten fest, iabZuordnen prüft bei einer Anlage im Bau nur den Betrag. Je IAB dürfen alle
 * Zuordnungen zusammen nicht mehr hinzurechnen als abgezogen (#3466).
 */
async function iabProblems(tx: Tx, asset: Asset, jahr: number, kosten: number, beginnMonat: number, heute: string): Promise<string[]> {
  const z = schema.iabZuordnungen;
  const a = schema.iabAbzuege;
  const zuordnungen = await tx
    .select({ iabId: z.iabId, abzugsjahr: a.jahr, hinzurechnung: z.hinzurechnung, herabsetzung: z.herabsetzung })
    .from(z)
    .innerJoin(a, eq(a.id, z.iabId))
    .where(eq(z.assetId, asset.id));
  if (zuordnungen.length === 0) return [];
  await tx.execute(iabSperre);
  // Nach der Frist hat die Zuordnung nichts mehr gebunden (iabBestand), ihr Betrag ist als offener Rest gemeldet und vielleicht
  // schon anders vergeben; ein Fertigstellungstag in der Frist käme zu spät (§ 7g Abs. 3 EStG)
  const abgelaufen = zuordnungen.filter((row) => iabFristAbgelaufen(row.abzugsjahr, beginnMonat, heute));
  if (abgelaufen.length > 0) {
    const jahre = abgelaufen.map((row) => row.abzugsjahr).join(" und ");
    return [
      `Die Frist des Investitionsabzugsbetrags ${jahre} ist abgelaufen, als die Anlage noch im Bau war; nimm die IAB-Zuordnung zurück, bevor du fertigstellst`,
    ];
  }
  const summen = await tx
    .select({ iabId: z.iabId, hinzurechnung: z.hinzurechnung, betrag: a.betrag, korrektur: a.korrektur })
    .from(z)
    .innerJoin(a, eq(a.id, z.iabId))
    .where(
      inArray(
        z.iabId,
        zuordnungen.map((row) => row.iabId),
      ),
    );
  for (const { iabId, abzugsjahr } of zuordnungen) {
    const alle = summen.filter((row) => row.iabId === iabId);
    if (alle.reduce((summe, row) => summe + row.hinzurechnung, 0) > alle[0]!.betrag - alle[0]!.korrektur) {
      return [`Die Zuordnungen des Investitionsabzugsbetrags ${abzugsjahr} rechnen zusammen mehr hinzu als abgezogen; nimm eine IAB-Zuordnung zurück`];
    }
  }
  const [abschluss] = await tx.select({ jahr: schema.yearClosings.year }).from(schema.yearClosings).where(eq(schema.yearClosings.year, jahr));
  if (abschluss) return [`Das Jahr ${jahr} ist abgeschlossen; die Hinzurechnung des Investitionsabzugsbetrags ginge nicht mehr`];
  try {
    iabAnlagenbasis(
      jahr,
      kosten,
      zuordnungen.map((row) => ({ ...row, verfuegbar: row.hinzurechnung })),
    );
    return [];
  } catch (error) {
    if (!(error instanceof RangeError || error instanceof AssetError)) throw error;
    return [`${error.message.replace(/\.$/, "")}; nimm die IAB-Zuordnung zurück oder wähle ein anderes Datum`];
  }
}

/** Stellt eine Anlage im Bau fertig: Umbuchung auf das Anlagekonto der Art, Art, Methode und Nutzungsdauer stehen ab dann */
export async function completeAsset(actor: string, id: string, input: AssetCompletion, today: string = germanDay()): Promise<Asset> {
  const data = assetCompletionSchema.parse(input);
  return withActor(actor, async (tx) => {
    const [asset] = await withAdditions(tx, await tx.select().from(schema.assets).where(eq(schema.assets.id, id)).for("update"));
    if (!asset) throw new AssetUserError("Anlage nicht gefunden.");
    if (!isUnderConstruction(asset)) throw new AssetUserError("Die Anlage ist nicht im Bau.");
    const books = await openBooks(tx);
    const company = await loadCompany(tx);
    const beginnMonat = company.wirtschaftsjahrBeginn;
    const kosten = constructionCost(asset.cost, asset.additions);
    const next: Asset = {
      ...asset,
      kind: data.kind,
      method: data.method,
      ...methodValues(data.method, { acquisitionDate: data.date, usefulLifeMonths: data.usefulLifeMonths, degressiveRate: data.degressiveRate ?? null }),
      account: assetAccount(data.kind, data.method, company.kontenrahmen),
      acquisitionDate: data.date,
    };
    const issues = [
      ...completionIssues({ datum: data.date, heute: today, ersteKosten: asset.constructionStart!, additions: asset.additions, method: data.method }),
      ...(data.method === "gwg" || data.method === "sammelposten" ? [] : assetIssues(asCompleted(scheduleInput(next, { beginnMonat })))),
      ...elektroIssues(next, company.rechtsform),
      ...constructionAccountIssues(asset.constructionAccount!, company.kontenrahmen),
      ...(await iabProblems(tx, asset, wirtschaftsjahrNummer(data.date, beginnMonat), kosten, beginnMonat, today)),
    ];
    if (issues.length > 0) throw new AssetUserError(issuesMessage(issues));
    // Aktivtausch ohne Gewinnwirkung: Anlagekonto der Art an Konto im Bau, zum Tag der Fertigstellung
    const completionEntryId = await post(tx, books, {
      date: data.date,
      description: `Fertigstellung Anlage · ${asset.name}`,
      sourceType: "asset",
      sourceId: asset.id,
      lines: [
        { account: next.account, debit: kosten, credit: 0, taxCode: null },
        { account: asset.constructionAccount!, debit: 0, credit: kosten, taxCode: null },
      ],
    });
    const { kind, method, account, acquisitionDate, usefulLifeMonths, degressiveRate, linearFromYear } = next;
    const [updated] = await tx
      .update(schema.assets)
      .set({ kind, method, account, acquisitionDate, usefulLifeMonths, degressiveRate, linearFromYear, completionEntryId, updatedAt: new Date() })
      .where(eq(schema.assets.id, id))
      .returning();
    return { ...updated!, additions: asset.additions };
  });
}
