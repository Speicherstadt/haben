import { z } from "zod";

/** Tag des Versands. Das Jahr 0000 ist für Zod ein Datum, für die Datenbank nicht (#4536) */
export const versandDatumSchema = z.iso.date().refine((tag) => !tag.startsWith("0000-"), "Das Jahr 0000 gibt es nicht.");
