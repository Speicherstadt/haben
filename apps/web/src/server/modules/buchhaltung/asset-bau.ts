import {
  ASSET_ACCOUNTS,
  ASSET_KIND_KEYS,
  ASSET_METHOD_KEYS,
  AssetError,
  assetAccount,
  assetIssues,
  fertigstellungIssues,
  herstellungskosten,
  iabAnlagenbasis,
  inBasisPoints,
  wirtschaftsjahrNummer,
} from "@haben/core";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { withAdditions } from "./asset-nachtrag.ts";
import { elektroIssues, methodValues } from "./asset-methoden.ts";
import { imBau, scheduleInput } from "./asset-plan.ts";
import { type Asset, AssetUserError, issuesMessage } from "./assets.ts";
import { openBooks, post } from "./ledger.ts";

/*
 * Anlage im Bau (#3466): Belege buchen ihre Kosten auf das Konto im Bau (SKR03 0498, SKR04 0785), bis die Anlage fertig ist;
 * bis dahin keine AfA. Die Fertigstellung bucht die Herstellungskosten ohne Gewinnwirkung auf das Anlagekonto ihrer Art um,
 * die AfA läuft ab dem Monat der Fertigstellung (§ 9a EStDV, § 7 Abs. 1 Satz 4 EStG). Den Rechenweg hält afa-herstellung.ts in
 * @haben/core, den Ausweis in AVEÜR und E-Bilanz docs/anlagen.md („Anlage im Bau“).
 */

export const fertigstellungSchema = z.object({
  /** Tag, ab dem die Anlage ihrer Zweckbestimmung entsprechend genutzt werden kann (H 7.4 „Fertigstellung“ EStH) */
  date: z.iso.date(),
  kind: z.enum(ASSET_KIND_KEYS),
  method: z.enum(ASSET_METHOD_KEYS),
  usefulLifeMonths: z.number().int().min(1).max(600).nullable(),
  degressiveRate: inBasisPoints(z.number().int().min(1).max(3000)).nullable().optional(),
});

export type Fertigstellung = z.infer<typeof fertigstellungSchema>;

/**
 * Was gegen die Hinzurechnung der zugeordneten IAB im Jahr der Fertigstellung spricht (§ 7g Abs. 2 EStG): Erst jetzt stehen
 * Investitionsjahr und Herstellungskosten fest, iabZuordnen prüft bei einer Anlage im Bau nur den Betrag.
 */
async function iabProbleme(tx: Tx, asset: Asset, jahr: number, kosten: number): Promise<string[]> {
  const z = schema.iabZuordnungen;
  const a = schema.iabAbzuege;
  const zuordnungen = await tx
    .select({ iabId: z.iabId, abzugsjahr: a.jahr, hinzurechnung: z.hinzurechnung, herabsetzung: z.herabsetzung })
    .from(z)
    .innerJoin(a, eq(a.id, z.iabId))
    .where(eq(z.assetId, asset.id));
  if (zuordnungen.length === 0) return [];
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
export async function fertigstellen(actor: string, id: string, input: Fertigstellung): Promise<Asset> {
  const data = fertigstellungSchema.parse(input);
  return withActor(actor, async (tx) => {
    const [asset] = await withAdditions(tx, await tx.select().from(schema.assets).where(eq(schema.assets.id, id)).for("update"));
    if (!asset) throw new AssetUserError("Anlage nicht gefunden.");
    if (!imBau(asset)) throw new AssetUserError("Die Anlage ist nicht im Bau.");
    const books = await openBooks(tx);
    const company = await loadCompany(tx);
    const beginnMonat = company.wirtschaftsjahrBeginn;
    const kosten = herstellungskosten(asset.cost, asset.additions);
    const next: Asset = {
      ...asset,
      kind: data.kind,
      method: data.method,
      ...methodValues(data.method, { acquisitionDate: data.date, usefulLifeMonths: data.usefulLifeMonths, degressiveRate: data.degressiveRate ?? null }),
      account: assetAccount(data.kind, data.method, company.kontenrahmen),
      acquisitionDate: data.date,
      // Nur für die Prüfungen; den Verweis setzt die Umbuchung unten
      completionEntryId: asset.id,
    };
    const issues = [
      ...fertigstellungIssues({ datum: data.date, ersteKosten: asset.constructionStart!, additions: asset.additions, method: data.method }),
      ...(data.method === "gwg" || data.method === "sammelposten" ? [] : assetIssues(scheduleInput(next, { beginnMonat }))),
      ...elektroIssues(next, company.rechtsform),
      ...(asset.constructionAccount === ASSET_ACCOUNTS[company.kontenrahmen].imBau
        ? []
        : [`Die Anlage steht auf Konto ${asset.constructionAccount} eines früheren Kontenrahmens`]),
      ...(await iabProbleme(tx, asset, wirtschaftsjahrNummer(data.date, beginnMonat), kosten)),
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
