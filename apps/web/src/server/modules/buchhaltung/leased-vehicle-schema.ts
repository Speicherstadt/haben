import { CAR_DRIVE_KEYS, inBasisPoints, inCents } from "@haben/core";
import { z } from "zod";

const isoDate = z.iso.date();

/**
 * Gemietetes oder geleastes Fahrzeug mit Privatnutzung nach der Listenpreismethode (#3085). Der Satz hängt am Beginn des
 * Leasings (BMF-Schreiben vom 05.11.2021, BStBl I S. 2205, Rdnr. 23), das Formular schlägt ihn daraus vor.
 */
export const leasedVehicleInputSchema = z
  .object({
    name: z.string().trim().min(1, "Bezeichnung fehlt").max(200),
    listPrice: inCents(z.number().int().min(100).max(100_000_000_00)),
    drive: z.enum(CAR_DRIVE_KEYS),
    rate: inBasisPoints(z.union([z.literal(100), z.literal(50), z.literal(25)])),
    vat: z.boolean(),
    leaseStart: isoDate,
    leaseEnd: isoDate.nullable(),
    note: z.string().max(2000),
  })
  .refine((v) => v.leaseEnd === null || v.leaseEnd >= v.leaseStart, { message: "Das Ende liegt vor dem Beginn.", path: ["leaseEnd"] });

export type LeasedVehicleInput = z.input<typeof leasedVehicleInputSchema>;
