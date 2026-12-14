import { CAR_DRIVE_KEYS, inBasisPoints, inCents, vehicleOpeningDateIssue } from "@haben/core";
import { z } from "zod";

const isoDate = z.iso.date();

/**
 * Gemietetes oder geleastes Fahrzeug mit Privatnutzung nach der Listenpreismethode (#3085). Der Satz hängt am Beginn des
 * Leasings (BMF-Schreiben vom 05.11.2021, BStBl I S. 2205, Rdnr. 21), das Formular schlägt ihn daraus vor. „In Haben ab“
 * lässt die Monate davor weg, etwa bei einem Leasing aus der Zeit vor Haben; dieselben Regeln prüft die Datenbank
 * (leased_vehicles_opening_date) und das Formular (leased-vehicle-form-lesen.ts).
 */
export const leasedVehicleInputSchema = z
  .object({
    name: z.string().trim().min(1, "Bezeichnung fehlt").max(200),
    listPrice: inCents(z.number().int().min(100).max(100_000_000_00)),
    drive: z.enum(CAR_DRIVE_KEYS),
    rate: inBasisPoints(z.union([z.literal(100), z.literal(50), z.literal(25)])),
    vat: z.boolean(),
    leaseStart: isoDate,
    openingDate: isoDate.nullable(),
    leaseEnd: isoDate.nullable(),
    note: z.string().max(2000),
  })
  .superRefine((v, ctx) => {
    const issue = (path: "openingDate" | "leaseEnd", message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.leaseEnd !== null && v.leaseEnd < v.leaseStart) issue("leaseEnd", "Das Ende liegt vor dem Beginn.");
    const opening = vehicleOpeningDateIssue(v.openingDate, v.leaseStart);
    if (opening) issue("openingDate", opening);
    else if (v.openingDate !== null && v.leaseEnd !== null && v.leaseEnd >= v.leaseStart && v.leaseEnd < v.openingDate)
      issue("leaseEnd", "Das Ende liegt vor „In Haben ab“.");
  });

export type LeasedVehicleInput = z.input<typeof leasedVehicleInputSchema>;
