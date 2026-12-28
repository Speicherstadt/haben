import { filingPeriodsOfYear, isKapitalgesellschaft, isZmJahr, monthsOfPeriod, type VatPeriod, ZM_JAHR } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { documentInputVat, kleinunternehmerInYear } from "../buchhaltung/index.ts";
import { listGbrPartners, loadCompany, loadFrequencies } from "../stammdaten/index.ts";
import { daysOfPeriod, periodProblem } from "./private-use.ts";
import { listPrivateUse } from "./private-use-lists.ts";
import { tripLogMethodProblem } from "./private-use-method.ts";
import { tripLogReader } from "./trips.ts";
import type { Vehicle } from "./vehicles.ts";

/* Was die Karte „Privatanteil“ und ihr Formular zu einem Fahrzeug und Jahr zeigen (#1092) */

/** Ob beim Kauf Vorsteuer gezogen wurde, soweit es der Beleg der Anlage sagt; null ohne Beleg */
async function inputVatOfAsset(assetId: string): Promise<boolean | null> {
  const [asset] = await db
    .select({ documentId: schema.assets.documentId, number: schema.assets.documentAssetNumber })
    .from(schema.assets)
    .where(eq(schema.assets.id, assetId));
  return asset?.documentId ? documentInputVat(asset.documentId, asset.number) : null;
}

/** null, wo es keinen Privatanteil gibt: privates Fahrzeug, GmbH und UG */
export async function privateUseOverview(vehicle: Pick<Vehicle, "id" | "assignment" | "assetId" | "leasedVehicleId">, year: number, today: string) {
  const { rechtsform } = await loadCompany();
  if (vehicle.assignment !== "betrieblich" || isKapitalgesellschaft(rechtsform)) return null;
  const [postings, log, frequencies, isSmallBusiness, problem, inputVat, gbrPartners] = await Promise.all([
    listPrivateUse(vehicle.id, year),
    tripLogReader(vehicle.id),
    loadFrequencies(),
    kleinunternehmerInYear(year),
    tripLogMethodProblem(db, vehicle, [year]),
    vehicle.assetId ? inputVatOfAsset(vehicle.assetId) : null,
    rechtsform === "gbr" ? listGbrPartners() : null,
  ]);
  const kmIn = (period: VatPeriod) => log(daysOfPeriod(period)).summary;
  const booked = postings.filter((p) => !p.reversed);
  const yearBooked = booked.some(isZmJahr);
  const worthBooking = (period: VatPeriod) => kmIn(period).total > kmIn(period).business || (isZmJahr(period) && booked.length > 0);
  const periods: VatPeriod[] = [...filingPeriodsOfYear(frequencies, year), { year, month: ZM_JAHR }];
  return {
    year,
    postings: postings.map((p) => {
      const { total, business } = kmIn(p);
      const settledByYear = yearBooked && !isZmJahr(p);
      /** Seit der Buchung kam eine Fahrt dazu oder ist eine storniert; mit dem Jahr zählt nur noch dessen Zeile */
      return { ...p, kmChanged: !p.reversed && !settledByYear && (total !== p.totalKm || business !== p.businessKm) };
    }),
    /** Was sich heute buchen lässt: Voranmeldungszeiträume und das Jahr mit privaten Kilometern, das Jahr auch zum Ausgleich */
    periods: periods.filter((period) => periodProblem(period, booked, today) === null && worthBooking(period)).map((period) => period.month),
    problem,
    /** Nicht das ganze Jahr Kleinunternehmer: Vorsteuer und Umsatzsteuer kommen vor */
    withVat: monthsOfPeriod({ year, month: ZM_JAHR }).some(({ month }) => !isSmallBusiness(month)),
    hasAsset: vehicle.assetId !== null,
    hasReference: vehicle.assetId !== null || vehicle.leasedVehicleId !== null,
    inputVat,
    gbrPartners,
  };
}
export type PrivateUseOverview = NonNullable<Awaited<ReturnType<typeof privateUseOverview>>>;
export type PrivateUseListEntry = PrivateUseOverview["postings"][number];
