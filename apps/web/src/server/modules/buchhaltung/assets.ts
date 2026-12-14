import { scheduleInput } from "./asset-plan.ts";
import { UserError } from "../../errors.ts";
import { today } from "../../today.ts";
import {
  currentYear,
  assetAccount,
  assetIssues,
  AssetError,
  depreciationSchedule,
  privateUseMonth,
  privateUseMonths,
  type CarPrivateUse,
  type EuerWithdrawals,
  type ScheduleYear,
  iabAbgangZuFrueh,
  nutztHandelsplan,
  isKapitalgesellschaft,
} from "@haben/core";
import { asc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { kleinunternehmerHistory, lastDayOfMonth, loadCompany, type Company } from "../stammdaten/index.ts";
import { loadCostCenterCodes, type CostCenterAssignment } from "../kostenstellen/index.ts";
import { iabHerabsetzungen } from "./iab.ts";
import { vehicleWithdrawalsForEuer } from "./leased-vehicles.ts";
import { withActor } from "../../db/actor.ts";
// Für Aufrufer, die das Buchen hier suchen (Tests); gebucht wird in assets-buchen.ts
export { bookDepreciation } from "./assets-buchen.ts";
import { elektroIssues, methodValues, switchToLinearProblem } from "./asset-methoden.ts";
import { assetOpeningIssue } from "./asset-opening.ts";
import { documentInputVat, sameWithdrawal, withdrawalForYear, withdrawalProblem } from "./asset-entnahme.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

import type { AssetInput, assetUpdateSchema } from "./asset-schema.ts";
export { assetInputSchema, assetUpdateSchema, type AssetInput } from "./asset-schema.ts";

export type Asset = typeof schema.assets.$inferSelect;

export class AssetUserError extends UserError {}

const issuesMessage = (issues: readonly string[]) => `${issues.map((issue) => issue.replace(/\.$/, "")).join(", ")}.`;

/** Plan bis mindestens untilYear: Mit Erinnerungswert hat jedes Jahr bis dahin seine Zeile mit 1 € Buchwert */
export function scheduleOf(asset: Asset, untilYear: number, tax = false, herabsetzung = 0): ScheduleYear[] {
  try {
    return depreciationSchedule(
      { ...scheduleInput(asset, tax ? herabsetzung : 0), specialDepreciation: tax ? asset.specialDepreciation : undefined },
      untilYear,
    );
  } catch {
    return [];
  }
}

/** Kleinunternehmer je Monat (Stand am Monatsende, wie die Voranmeldung) */
type KleinunternehmerInMonth = (month: number) => boolean;

export async function kleinunternehmerInYear(year: number, q: Db | Tx = db): Promise<KleinunternehmerInMonth> {
  const history = await kleinunternehmerHistory(q);
  return (month) => history(lastDayOfMonth(year, month));
}

/**
 * Kleinunternehmer im letzten Monat mit Privatnutzung bis heute, also im laufenden Monat oder im Monat eines früheren Abgangs
 * (privateUseMonths): Die Seite einer Anlage nennt die Privatnutzung dann ohne Umsatzsteuer wie privateUseForYear
 */
async function kleinunternehmerLastUseMonth(disposalDate: string | null): Promise<boolean> {
  const day = disposalDate !== null && disposalDate < today() ? disposalDate : today();
  const [year, month] = day.split("-").map(Number) as [number, number];
  return (await kleinunternehmerInYear(year))(month);
}

/**
 * Privatnutzung eines Jahres: Monate, Entnahme und Umsatzsteuer je Monat; in Monaten als Kleinunternehmer ohne
 * Umsatzsteuer (§ 19 UStG). privateUse.vat steht seit dem Anlegen fest, ein späterer Wechsel gilt trotzdem. Auch für
 * gemietete und geleaste Fahrzeuge (vehicleUseForYear, #3085).
 */
export function privateUseForYear(
  asset: Pick<Asset, "privateUse" | "acquisitionDate" | "openingDate" | "disposalDate">,
  year: number,
  kleinunternehmer: KleinunternehmerInMonth = () => false,
) {
  if (!asset.privateUse) return null;
  const months = privateUseMonths(asset, year);
  const regular = privateUseMonth(asset.privateUse);
  const withoutVat = privateUseMonth({ ...asset.privateUse, vat: false });
  const byMonth = months.map((m) => (kleinunternehmer(m) ? withoutVat : regular));
  return {
    months,
    byMonth,
    withdrawal: byMonth.reduce((sum, m) => sum + m.withdrawal, 0),
    vatBase: byMonth.reduce((sum, m) => sum + m.vatBase, 0),
    vat: byMonth.reduce((sum, m) => sum + m.vat, 0),
  };
}

/** Was im Jahr zu buchen ist: AfA laut Plan, Privatnutzung und Entnahme der Anlage */
export function yearPlan(asset: Asset, year: number, kleinunternehmer: KleinunternehmerInMonth = () => false, tax = false, herabsetzung = 0) {
  const minderung = tax && asset.acquisitionDate.slice(0, 4) === String(year) ? herabsetzung : 0;
  const row = scheduleOf(asset, year, tax, herabsetzung).find((r) => r.year === year) ?? null;
  const privateUse = privateUseForYear(asset, year, kleinunternehmer);
  const withdrawal = withdrawalForYear(asset, year, kleinunternehmer);
  const hasWork =
    minderung > 0 ||
    Boolean(
      (row && (row.depreciation !== 0 || (row.specialDepreciation ?? 0) !== 0 || row.disposal !== 0)) ||
        (privateUse && privateUse.withdrawal !== 0) ||
        (withdrawal && withdrawal.value !== 0),
    );
  return { row, privateUse, withdrawal, hasWork, minderung };
}

export async function bookedYears(ids: string[], q: Db | Tx = db): Promise<Map<string, number[]>> {
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({
      assetId: schema.assetDepreciations.assetId,
      year: schema.assetDepreciations.year,
    })
    .from(schema.assetDepreciations)
    .where(inArray(schema.assetDepreciations.assetId, ids));
  const map = new Map<string, number[]>();
  for (const row of rows) map.set(row.assetId, [...(map.get(row.assetId) ?? []), row.year]);
  return map;
}

/** Anlagenverzeichnis zum Jahr: Plan des Jahres und ob die AfA schon gebucht ist */
export async function listAssets(year: number, q: Db | Tx = db, ansatz: "standard" | "steuerlich" = "standard") {
  const assets = await q.select().from(schema.assets).orderBy(asc(schema.assets.acquisitionDate), asc(schema.assets.name));
  const booked = await bookedYears(
    assets.map((a) => a.id),
    q,
  );
  const kleinunternehmer = await kleinunternehmerInYear(year, q);
  const tax = ansatz === "steuerlich" || !nutztHandelsplan((await loadCompany(q)).rechtsform);
  const minderungen = tax
    ? await iabHerabsetzungen(
        assets.map((asset) => asset.id),
        q,
      )
    : new Map<string, number>();
  return assets.map((asset) => {
    const minderung = minderungen.get(asset.id) ?? 0;
    const schedule = scheduleOf(asset, year, tax, minderung);
    const row = schedule.find((r) => r.year === year) ?? null;
    const first = schedule[0]?.year ?? Number(asset.acquisitionDate.slice(0, 4));
    // Nach dem Plan: Buchwert 0 bzw. vor Beginn kein Eintrag; zur Anzeige den Stand am Jahresende
    const closing = row?.closing ?? (year < first ? null : 0);
    const years = booked.get(asset.id) ?? [];
    const plan = yearPlan(asset, year, kleinunternehmer, tax, minderung);
    return {
      ...asset,
      steuerlicheAnschaffungskosten: asset.cost - minderung,
      schedule,
      year: row,
      privateUseYear: plan.privateUse,
      pending: plan.hasWork && !years.includes(year),
      closing,
      bookedYears: years.sort((a, b) => a - b),
      editable: years.length === 0 && asset.openingEntryId === null,
    };
  });
}

export async function getAsset(id: string) {
  const [asset] = await db.select().from(schema.assets).where(eq(schema.assets.id, id));
  if (!asset) return null;
  const booked = (await bookedYears([id])).get(id) ?? [];
  return {
    asset,
    schedule: scheduleOf(asset, currentYear(), !nutztHandelsplan((await loadCompany()).rechtsform), (await iabHerabsetzungen([id])).get(id)),
    bookedYears: booked.sort((a, b) => a - b),
    documentInputVat: asset.documentId ? await documentInputVat(asset.documentId) : null,
    kleinunternehmer: asset.privateUse ? await kleinunternehmerLastUseMonth(asset.disposalDate) : false,
  };
}

/** Übernimmt eine Anlage mit Restbuchwert zum Vortag des ersten Tages in Haben. */
export async function createAsset(actor: string, input: AssetInput): Promise<Asset> {
  return withActor(actor, (tx) => insertAsset(tx, input));
}

/** Übernimmt eine Anlage in der laufenden Transaktion; auch für den CSV-Import, der alle Zeilen in einer Transaktion anlegt */
export async function insertAsset(tx: Tx, input: AssetInput): Promise<Asset> {
  // Anlagekonto und Umsatzsteuer auf die Privatnutzung nach den Firmendaten in derselben Transaktion
  const company = await loadCompany(tx);
  await loadCostCenterCodes(tx, input);
  const values = {
    ...input,
    ...methodValues(input.method, input),
    privateUse: privateUseValue(input.kind, input.privateUse ?? null, company),
    disposalWithdrawal: input.disposalWithdrawal ?? null,
    account: assetAccount(input.kind, input.method, company.kontenrahmen),
  };
  const withdrawal = withdrawalProblem({ disposalDate: input.disposalDate, disposalWithdrawal: values.disposalWithdrawal }, company.rechtsform);
  if (withdrawal) throw new AssetUserError(withdrawal);
  const openingIssue = assetOpeningIssue(values.openingDate, values.acquisitionDate);
  if (openingIssue) throw new AssetUserError(openingIssue);
  const issues = [...assetIssues(scheduleInput({ ...values, openingEntryId: null } as Asset)), ...elektroIssues(values, company.rechtsform)];
  if (issues.length > 0) throw new AssetUserError(issuesMessage(issues));
  const [created] = await tx.insert(schema.assets).values(values).returning();
  return created!;
}

/**
 * Ändert eine Anlage. Ist schon etwas gebucht, gehen nur Bezeichnung, Notiz, der Abgang und bei degressiver AfA der
 * Wechsel zur linearen, beide nur in ein Jahr, für das noch keine AfA gebucht ist.
 */
export async function updateAsset(actor: string, id: string, input: z.infer<typeof assetUpdateSchema>): Promise<Asset> {
  return withActor(actor, async (tx) => {
    const [asset] = await tx.select().from(schema.assets).where(eq(schema.assets.id, id)).for("update");
    if (!asset) throw new AssetUserError("Anlage nicht gefunden.");
    const company = await loadCompany(tx);
    const years = (
      await tx.select({ year: schema.assetDepreciations.year }).from(schema.assetDepreciations).where(eq(schema.assetDepreciations.assetId, id))
    ).map((r) => r.year);
    const booked = years.length > 0 || asset.openingEntryId !== null;
    const lastBooked = years.length ? Math.max(...years) : null;

    const next: Asset = {
      ...asset,
      ...(await updatedCostCenters(tx, asset, input, booked)),
      name: input.name,
      note: input.note ?? asset.note,
    };
    applyDisposal(next, input, lastBooked);
    const withdrawal = withdrawalProblem(next, company.rechtsform);
    if (withdrawal) throw new AssetUserError(withdrawal);

    if (!booked) {
      // Grundlagen: bei Belegen stehen Art, Methode, Datum und Kosten durch die Belegbuchung fest
      const fromDocument = asset.documentId !== null;
      if (input.usefulLifeMonths !== undefined) next.usefulLifeMonths = input.usefulLifeMonths;
      if (!fromDocument) {
        for (const key of ["kind", "method", "acquisitionDate", "cost", "openingDate", "openingBookValue"] as const) {
          if (input[key] !== undefined) (next as Record<string, unknown>)[key] = input[key];
        }
        next.account = assetAccount(next.kind, next.method, company.kontenrahmen);
      } else if (input.method !== undefined && input.method !== asset.method) {
        const same = assetAccount(asset.kind, input.method, company.kontenrahmen) === asset.account;
        if (!same) throw new AssetUserError("GWG und Sammelposten werden schon bei der Belegbuchung festgelegt.");
        next.method = input.method;
      }
      for (const key of ["degressiveRate", "linearFromYear", "memoValue"] as const) {
        if (input[key] !== undefined) (next as Record<string, unknown>)[key] = input[key];
      }
      Object.assign(next, methodValues(next.method, next));
      if (input.privateUse !== undefined) next.privateUse = privateUseValue(next.kind, input.privateUse, company);
    } else {
      if (input.privateUse !== undefined && !samePrivateUse(input.privateUse, asset.privateUse)) {
        throw new AssetUserError("Für die Anlage ist schon gebucht; die Privatnutzung lässt sich nicht mehr ändern.");
      }
      if (input.linearFromYear !== undefined && input.linearFromYear !== asset.linearFromYear) {
        const problem = switchToLinearProblem(asset, input.linearFromYear, lastBooked);
        if (problem) throw new AssetUserError(problem);
        next.linearFromYear = input.linearFromYear;
      }
    }

    if (input.specialDepreciation !== undefined) {
      const amounts = [...input.specialDepreciation].sort((a, b) => a.year - b.year);
      const locked = (entries: typeof amounts) => entries.filter(({ year }) => lastBooked !== null && year <= lastBooked);
      if (JSON.stringify(locked(amounts)) !== JSON.stringify(locked(asset.specialDepreciation))) {
        throw new AssetUserError("Sonder-AfA für bereits gebuchte Jahre lässt sich nicht mehr ändern.");
      }
      next.specialDepreciation = amounts;
    }
    const iab = (await iabHerabsetzungen([id], tx)).get(id);
    if (iab !== undefined && iabAbgangZuFrueh(next.acquisitionDate, next.disposalDate)) {
      throw new AssetUserError("Nimm vor einem Abgang innerhalb der Nutzungsfrist zuerst die IAB-Zuordnung zurück.");
    }
    if (iab !== undefined && (next.cost !== asset.cost || next.acquisitionDate !== asset.acquisitionDate || next.openingDate !== asset.openingDate)) {
      throw new AssetUserError("Anschaffungskosten, Anschaffungsdatum und Eröffnungswert sind durch die IAB-Zuordnung gebunden.");
    }
    if (next.specialDepreciation.length > 0) {
      try {
        const taxSchedule = depreciationSchedule({
          ...scheduleInput(next, iab),
          specialDepreciation: next.specialDepreciation,
        });
        if (next.openingDate && !nutztHandelsplan(company.rechtsform) && (taxSchedule[0]?.opening ?? 0) !== next.openingBookValue) {
          throw new AssetUserError("Der übernommene Buchwert muss zum steuerlichen Plan einschließlich der bisherigen Sonder-AfA passen.");
        }
      } catch (error) {
        if (error instanceof AssetError) throw new AssetUserError(error.message);
        throw error;
      }
    }

    const bookInput = {
      ...scheduleInput(next, nutztHandelsplan(company.rechtsform) ? 0 : iab),
      specialDepreciation: nutztHandelsplan(company.rechtsform) ? undefined : next.specialDepreciation,
    };
    const openingIssue = assetOpeningIssue(next.openingDate, next.acquisitionDate, !booked);
    const issues = [...(openingIssue ? [openingIssue] : []), ...assetIssues(bookInput), ...elektroIssues(next, company.rechtsform)];
    if (issues.length > 0) throw new AssetUserError(issuesMessage(issues));
    const { id: _id, createdAt: _createdAt, ...values } = next;
    const [updated] = await tx
      .update(schema.assets)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(schema.assets.id, id))
      .returning();
    return updated!;
  });
}

async function updatedCostCenters(tx: Tx, asset: Asset, input: CostCenterAssignment, booked: boolean): Promise<CostCenterAssignment> {
  const { kost1Id = asset.kost1Id, kost2Id = asset.kost2Id } = input;
  if (kost1Id === asset.kost1Id && kost2Id === asset.kost2Id) return {};
  if (booked) throw new AssetUserError("Für die Anlage ist schon gebucht; die Kostenstelle lässt sich nicht mehr ändern.");
  const zuordnung = { kost1Id, kost2Id };
  await loadCostCenterCodes(tx, zuordnung, { previous: asset });
  return zuordnung;
}

/**
 * Abgang mit Datum und Entnahme: nur in ein Jahr, für das noch keine AfA gebucht ist (der Trigger haben_reject_booked_asset
 * prüft dasselbe). Ohne Abgangsdatum fällt die Entnahme weg.
 */
function applyDisposal(next: Asset, input: z.infer<typeof assetUpdateSchema>, lastBooked: number | null): void {
  const date = input.disposalDate !== undefined ? input.disposalDate : next.disposalDate;
  const withdrawal = date === null ? null : input.disposalWithdrawal !== undefined ? input.disposalWithdrawal : next.disposalWithdrawal;
  const changed = date !== next.disposalDate || !sameWithdrawal(withdrawal, next.disposalWithdrawal);
  if (changed && lastBooked !== null) {
    const changedYear = Math.min(...[date, next.disposalDate].filter((d): d is string => d !== null).map((d) => Number(d.slice(0, 4))));
    if (changedYear <= lastBooked) throw new AssetUserError(`Für ${lastBooked} ist die AfA schon gebucht; der Abgang kann nur in einem späteren Jahr liegen.`);
  }
  next.disposalDate = date;
  next.disposalWithdrawal = withdrawal;
}

function samePrivateUse(a: CarPrivateUse | null, b: CarPrivateUse | null): boolean {
  if (!a || !b) return a === b;
  return a.listPrice === b.listPrice && a.drive === b.drive && a.rate === b.rate && a.vat === b.vat;
}

/**
 * Privatnutzung nur bei Fahrzeugen und nur im Einzelunternehmen; Kleinunternehmer zahlen keine Umsatzsteuer darauf.
 * Fährt der Gesellschafter einen Wagen der GmbH privat, ist das Arbeitslohn (Sachbezug), keine Entnahme.
 */
function privateUseValue(kind: Asset["kind"], value: CarPrivateUse | null, company: Pick<Company, "kleinunternehmer" | "rechtsform">): CarPrivateUse | null {
  if (!value) return null;
  if (isKapitalgesellschaft(company.rechtsform)) throw new AssetUserError("Privatnutzung als Entnahme gibt es nur im Einzelunternehmen.");
  if (kind !== "kfz") throw new AssetUserError("Privatnutzung nach der Listenpreismethode gibt es nur für Fahrzeuge.");
  return { ...value, vat: value.vat && !company.kleinunternehmer };
}

/** Nur übernommene Anlagen ohne Buchung lassen sich löschen */
export async function deleteAsset(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [asset] = await tx.select().from(schema.assets).where(eq(schema.assets.id, id)).for("update");
    if (!asset) throw new AssetUserError("Anlage nicht gefunden.");
    if (asset.documentId) throw new AssetUserError("Die Anlage gehört zu einem gebuchten Beleg und bleibt im Verzeichnis.");
    const [booked] = await tx
      .select({ id: schema.assetDepreciations.id })
      .from(schema.assetDepreciations)
      .where(eq(schema.assetDepreciations.assetId, id))
      .limit(1);
    if (booked || asset.openingEntryId) throw new AssetUserError("Für die Anlage ist schon gebucht; sie kann nicht mehr gelöscht werden.");
    if ((await iabHerabsetzungen([id], tx)).has(id)) {
      throw new AssetUserError("Nimm zuerst die IAB-Zuordnung zurück.");
    }
    await tx.delete(schema.assets).where(eq(schema.assets.id, id));
  });
}

/** Ab wann sich die AfA eines Jahres buchen lässt: im Dezember oder danach */
export function canBookYear(year: number, today: string): boolean {
  return today >= `${year}-12-01`;
}

/** Private Kfz-Nutzung und entnommene Anlagen eines Jahres für die EÜR, je mit der Umsatzsteuer darauf */
export async function withdrawalsForEuer(year: number, q: Db | Tx = db): Promise<EuerWithdrawals> {
  const assets = await q.select().from(schema.assets);
  // Gemietete und geleaste Fahrzeuge (#3085) zählen wie ein Firmenwagen im Anlagenverzeichnis
  const fahrzeuge = await vehicleWithdrawalsForEuer(year, q);
  const result: EuerWithdrawals = { privateKfz: fahrzeuge.privateKfz, anlagenabgang: 0, ustEntnahmen: fahrzeuge.ustEntnahmen };
  const kleinunternehmer = await kleinunternehmerInYear(year, q);
  for (const asset of assets) {
    const use = privateUseForYear(asset, year, kleinunternehmer);
    const withdrawal = withdrawalForYear(asset, year, kleinunternehmer);
    result.privateKfz += use?.withdrawal ?? 0;
    result.anlagenabgang += withdrawal?.value ?? 0;
    result.ustEntnahmen += (use?.vat ?? 0) + (withdrawal?.umsatz.vat ?? 0);
  }
  return result;
}

/** Private Kfz-Nutzung eines Monats für die Voranmeldung (Kz 81), je Fahrzeug */
export async function privateUseForMonth(year: number, month: number, q: Db | Tx = db) {
  const assets = await q.select().from(schema.assets);
  const kleinunternehmer = await kleinunternehmerInYear(year, q);
  return assets.flatMap((asset) => {
    const use = privateUseForYear(asset, year, kleinunternehmer);
    const index = use?.months.indexOf(month) ?? -1;
    const used = index >= 0 ? use!.byMonth[index]! : null;
    if (!used || used.vatBase === 0) return [];
    return [
      {
        assetId: asset.id,
        name: asset.name,
        base: used.vatBase,
        tax: used.vat,
      },
    ];
  });
}
