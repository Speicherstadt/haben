import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { istAnzahlung, kostenNachWechsel, OHNE_KOSTENSTELLEN } from "../../../lib/marken-kostenstellen.ts";
import { schema, type Tx } from "../../db/index.ts";
import { markenprofilKostenstellen } from "../stammdaten/index.ts";
import type { DraftInput } from "./draft-schema.ts";
import type { Invoice } from "./invoices.ts";

/*
 * Kostenstellen des Markenprofils (#245) als Vorgabe eines Rechnungsentwurfs: Sie werden zu dessen KOST1 und KOST2 für neue
 * Positionen (defaultKost1Id, defaultKost2Id), ab da gelten die Regeln aus rechnungs-kostenstellen.ts. So zeigt die
 * Auswertung nach Kostenstellen den Umsatz je Marke, ohne eigene Buchungslogik.
 */

type Rechnungsart = Pick<DraftInput, "variant" | "advanceType">;

const kostenstellenFuer = async (tx: Tx, profil: string | null, art: Rechnungsart) =>
  istAnzahlung(art) ? OHNE_KOSTENSTELLEN : markenprofilKostenstellen(tx, profil);

/**
 * Neuer Entwurf ohne Angabe zur Kostenstelle, etwa aus Angebot, Vorlage, Zeiteinträgen oder über die API: die seines
 * Markenprofils. Der Editor schickt seine Vorgabe mit, auch „keine“ (null). Storno, Korrektur und Ersatzrechnung
 * übernehmen die Zuordnung der Rechnung, zu der sie gehören.
 */
export async function mitMarkenKostenstellen(tx: Tx, input: DraftInput, profil: string | null, correctsId?: string | null): Promise<DraftInput> {
  const { defaultKost1Id, defaultKost2Id } = input;
  if ((defaultKost1Id !== undefined && defaultKost2Id !== undefined) || correctsId || input.replacesInvoiceId) return input;
  const vorgabe = await kostenstellenFuer(tx, profil, input);
  return {
    ...input,
    defaultKost1Id: defaultKost1Id === undefined ? vorgabe.defaultKost1Id : defaultKost1Id,
    defaultKost2Id: defaultKost2Id === undefined ? vorgabe.defaultKost2Id : defaultKost2Id,
  };
}

/**
 * Ändert die API Kunde und damit Markenprofil oder die Rechnungsart, wechseln die Kostenstellen mit, wie im Editor.
 * `bisher` ist der gespeicherte Entwurf, `neuesProfil` das Profil danach.
 */
export async function kostenstellenNachApiAenderung(
  tx: Tx,
  input: DraftInput,
  bisher: Pick<Invoice, "letterheadProfileId" | "variant" | "advanceType">,
  neuesProfil: string | null,
): Promise<DraftInput> {
  if (input.replacesInvoiceId) return input;
  const rechnung = { defaultKost1Id: input.defaultKost1Id ?? null, defaultKost2Id: input.defaultKost2Id ?? null, lines: input.lines };
  const vorher = await kostenstellenFuer(tx, bisher.letterheadProfileId, bisher);
  return { ...input, ...kostenNachWechsel(rechnung, vorher, await kostenstellenFuer(tx, neuesProfil, input)) };
}

/**
 * Ginge eine Zuordnung verloren, wenn die REST-API die Positionen ersetzt? Sie kennt keine Kostenstellen, die neuen
 * Positionen bekommen die Vorgabe des Entwurfs: Jede andere Zuordnung fiele weg, ebenso eine inzwischen archivierte, denn
 * die belegt neue Positionen nicht mehr vor (positionenMitVorgabe).
 */
export async function hatEigeneKostenstellen(tx: Tx, draft: Pick<Invoice, "id" | "defaultKost1Id" | "defaultKost2Id">): Promise<boolean> {
  const t = schema.invoiceLines;
  const k = schema.costCenters;
  const lines = await tx
    .select({ kost1Id: t.kost1Id, kost2Id: t.kost2Id, archiviert: isNotNull(k.archivedAt) })
    .from(t)
    .leftJoin(k, and(or(eq(k.id, t.kost1Id), eq(k.id, t.kost2Id)), isNotNull(k.archivedAt)))
    .where(and(eq(t.invoiceId, draft.id), isNull(t.deductionOf)));
  return lines.some((line) => line.archiviert || line.kost1Id !== draft.defaultKost1Id || line.kost2Id !== draft.defaultKost2Id);
}
