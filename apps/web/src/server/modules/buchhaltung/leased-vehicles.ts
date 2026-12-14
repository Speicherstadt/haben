import { isKapitalgesellschaft, privateUseMonth, privateUseMonths, type CarPrivateUse, type PrivateUseMonth } from "@haben/core";
import { asc, eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { kleinunternehmerHistory, lastDayOfMonth, loadCompany } from "../stammdaten/index.ts";
import type { LeasedVehicleInput } from "./leased-vehicle-schema.ts";

/*
 * Gemietete und geleaste Fahrzeuge mit Privatnutzung (#3085): dieselbe Rechnung wie ein Firmenwagen im Anlagenverzeichnis
 * (privateUseMonth), aber ohne Anlage. Kz 81 und EÜR rechnen sie aus diesem Nebenbuch, bis das Jahr mit der AfA gebucht
 * ist (leased-vehicles-buchen.ts); gebucht wird mit der Herkunft „fahrzeug“, die überall wie die einer Anlage zählt.
 */

export type LeasedVehicle = typeof schema.leasedVehicles.$inferSelect;

export class LeasedVehicleUserError extends UserError {}

/** Kleinunternehmer je Monat eines Jahres (Stand am Monatsende, wie die Voranmeldung) */
export type KleinunternehmerImJahr = (year: number) => (month: number) => boolean;

export async function kleinunternehmerImJahr(q: Db | Tx = db): Promise<KleinunternehmerImJahr> {
  const history = await kleinunternehmerHistory(q);
  return (year) => (month) => history(lastDayOfMonth(year, month));
}

export function vehiclePrivateUse(vehicle: LeasedVehicle): CarPrivateUse {
  return { listPrice: vehicle.listPrice, drive: vehicle.drive, rate: vehicle.rate, vat: vehicle.vat };
}

/**
 * Privatnutzung eines Jahres: von „Leasing ab“ bis „Leasing bis“, angefangene Monate voll; in Monaten als Kleinunternehmer
 * ohne Umsatzsteuer (§ 19 UStG), wie bei einer Anlage (privateUseForYear in assets.ts).
 */
export function vehicleUseForYear(vehicle: LeasedVehicle, year: number, kleinunternehmer: (month: number) => boolean = () => false) {
  const months = privateUseMonths({ acquisitionDate: vehicle.leaseStart, disposalDate: vehicle.leaseEnd }, year);
  const use = vehiclePrivateUse(vehicle);
  const regular = privateUseMonth(use);
  const withoutVat = privateUseMonth({ ...use, vat: false });
  const byMonth: PrivateUseMonth[] = months.map((m) => (kleinunternehmer(m) ? withoutVat : regular));
  return {
    months,
    byMonth,
    withdrawal: byMonth.reduce((sum, m) => sum + m.withdrawal, 0),
    vatBase: byMonth.reduce((sum, m) => sum + m.vatBase, 0),
    vat: byMonth.reduce((sum, m) => sum + m.vat, 0),
  };
}

export type VehicleYearUse = ReturnType<typeof vehicleUseForYear>;

/** Gebuchte Jahre je Fahrzeug */
export async function vehicleBookedYears(q: Db | Tx = db): Promise<Map<string, number[]>> {
  const rows = await q.select({ vehicleId: schema.leasedVehicleYears.vehicleId, year: schema.leasedVehicleYears.year }).from(schema.leasedVehicleYears);
  const map = new Map<string, number[]>();
  for (const row of rows)
    map.set(
      row.vehicleId,
      [...(map.get(row.vehicleId) ?? []), row.year].sort((a, b) => a - b),
    );
  return map;
}

/** Fahrzeuge mit ihrer Privatnutzung im Jahr und ob sie noch zu buchen ist */
export async function listLeasedVehicles(year: number, q: Db | Tx = db) {
  const vehicles = await q.select().from(schema.leasedVehicles).orderBy(asc(schema.leasedVehicles.leaseStart), asc(schema.leasedVehicles.name));
  const booked = await vehicleBookedYears(q);
  const kleinunternehmer = (await kleinunternehmerImJahr(q))(year);
  return vehicles.map((vehicle) => {
    const privateUseYear = vehicleUseForYear(vehicle, year, kleinunternehmer);
    const bookedYears = booked.get(vehicle.id) ?? [];
    return { ...vehicle, privateUseYear, bookedYears, pending: privateUseYear.withdrawal !== 0 && !bookedYears.includes(year) };
  });
}

/** Wie viele Fahrzeuge im Jahr noch zu buchen sind */
export async function pendingLeasedVehicles(year: number, q: Db | Tx = db): Promise<number> {
  return (await listLeasedVehicles(year, q)).filter((v) => v.pending).length;
}

/** Ein Fahrzeug mit seinen gebuchten Jahren (Entnahme und Umsatzsteuer, wie gebucht) */
export async function getLeasedVehicle(id: string, q: Db | Tx = db) {
  const [vehicle] = await q.select().from(schema.leasedVehicles).where(eq(schema.leasedVehicles.id, id));
  if (!vehicle) return null;
  const years = await q
    .select({ year: schema.leasedVehicleYears.year, privateUse: schema.leasedVehicleYears.privateUse, privateUseVat: schema.leasedVehicleYears.privateUseVat })
    .from(schema.leasedVehicleYears)
    .where(eq(schema.leasedVehicleYears.vehicleId, id))
    .orderBy(asc(schema.leasedVehicleYears.year));
  return { vehicle, years, bookedYears: years.map((y) => y.year), kleinunternehmer: (await loadCompany(q)).kleinunternehmer };
}

/** Was das Formular für ein neues Fahrzeug wissen muss: als Kleinunternehmer keine Umsatzsteuer auf die Privatnutzung */
export async function leasedVehicleDefaults(q: Db | Tx = db): Promise<{ kleinunternehmer: boolean }> {
  return { kleinunternehmer: (await loadCompany(q)).kleinunternehmer };
}

/** Privatnutzung als Entnahme nur im Einzelunternehmen und in der GbR; Kleinunternehmer zahlen keine Umsatzsteuer darauf */
async function vehicleValues(tx: Tx, input: LeasedVehicleInput) {
  const company = await loadCompany(tx);
  if (isKapitalgesellschaft(company.rechtsform)) {
    throw new LeasedVehicleUserError("Privatnutzung als Entnahme gibt es nur im Einzelunternehmen und in der GbR; in GmbH und UG ist sie Arbeitslohn.");
  }
  return { ...input, vat: input.vat && !company.kleinunternehmer };
}

export async function createLeasedVehicle(actor: string, input: LeasedVehicleInput): Promise<LeasedVehicle> {
  return withActor(actor, async (tx) => {
    const [created] = await tx
      .insert(schema.leasedVehicles)
      .values(await vehicleValues(tx, input))
      .returning();
    return created!;
  });
}

/**
 * Ändert ein Fahrzeug. Ist schon gebucht, gehen nur Bezeichnung, Notiz und das Ende, dieses nur in ein Jahr nach dem
 * letzten gebuchten (der Trigger haben_reject_booked_vehicle prüft dasselbe).
 */
export async function updateLeasedVehicle(actor: string, id: string, input: LeasedVehicleInput): Promise<LeasedVehicle> {
  return withActor(actor, async (tx) => {
    const [vehicle] = await tx.select().from(schema.leasedVehicles).where(eq(schema.leasedVehicles.id, id)).for("update");
    if (!vehicle) throw new LeasedVehicleUserError("Fahrzeug nicht gefunden.");
    const years = (await vehicleBookedYears(tx)).get(id) ?? [];
    const lastBooked = years.length ? Math.max(...years) : null;
    const values = lastBooked === null ? await vehicleValues(tx, input) : bookedValues(vehicle, input, lastBooked);
    const [updated] = await tx
      .update(schema.leasedVehicles)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(schema.leasedVehicles.id, id))
      .returning();
    return updated!;
  });
}

function bookedValues(vehicle: LeasedVehicle, input: LeasedVehicleInput, lastBooked: number) {
  const fixed = ["listPrice", "drive", "rate", "vat", "leaseStart"] as const;
  if (fixed.some((key) => input[key] !== vehicle[key])) {
    throw new LeasedVehicleUserError("Für das Fahrzeug ist schon gebucht; Listenpreis, Antrieb, Satz, Umsatzsteuer und Beginn lassen sich nicht mehr ändern.");
  }
  if (input.leaseEnd !== vehicle.leaseEnd) {
    const changedYear = Math.min(...[input.leaseEnd, vehicle.leaseEnd].filter((d): d is string => d !== null).map((d) => Number(d.slice(0, 4))));
    if (changedYear <= lastBooked) {
      throw new LeasedVehicleUserError(`Für ${lastBooked} ist die Privatnutzung schon gebucht; das Ende kann nur in einem späteren Jahr liegen.`);
    }
  }
  return { name: input.name, note: input.note, leaseEnd: input.leaseEnd };
}

/** Nur ein Fahrzeug ohne Buchung lässt sich löschen */
export async function deleteLeasedVehicle(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [vehicle] = await tx.select().from(schema.leasedVehicles).where(eq(schema.leasedVehicles.id, id)).for("update");
    if (!vehicle) throw new LeasedVehicleUserError("Fahrzeug nicht gefunden.");
    if (((await vehicleBookedYears(tx)).get(id) ?? []).length > 0) {
      throw new LeasedVehicleUserError("Für das Fahrzeug ist schon gebucht; es kann nicht mehr gelöscht werden.");
    }
    await tx.delete(schema.leasedVehicles).where(eq(schema.leasedVehicles.id, id));
  });
}

/** Privatnutzung der Fahrzeuge in einem Monat für die Voranmeldung (Kz 81), je Fahrzeug */
export async function vehiclePrivateUseForMonth(year: number, month: number, q: Db | Tx = db) {
  return (await listLeasedVehicles(year, q)).flatMap((vehicle) => {
    const index = vehicle.privateUseYear.months.indexOf(month);
    const used = index >= 0 ? vehicle.privateUseYear.byMonth[index]! : null;
    return used && used.vatBase !== 0 ? [{ vehicleId: vehicle.id, name: vehicle.name, base: used.vatBase, tax: used.vat }] : [];
  });
}

/** Privatnutzung der Fahrzeuge im Jahr für die EÜR: Entnahme und Umsatzsteuer darauf */
export async function vehicleWithdrawalsForEuer(year: number, q: Db | Tx = db): Promise<{ privateKfz: number; ustEntnahmen: number }> {
  const vehicles = await listLeasedVehicles(year, q);
  return {
    privateKfz: vehicles.reduce((sum, v) => sum + v.privateUseYear.withdrawal, 0),
    ustEntnahmen: vehicles.reduce((sum, v) => sum + v.privateUseYear.vat, 0),
  };
}
