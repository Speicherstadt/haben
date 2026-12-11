import { notFound } from "@tanstack/react-router";
import { z } from "zod";
import { ERSTES_JAHR, LETZTES_JAHR } from "../../lib/jahre.ts";

/** Geschäftsjahr in Eingaben der Server Functions und Download-Routen */
export const yearSchema = z.number().int().min(ERSTES_JAHR).max(LETZTES_JAHR);

/** Höchstens so viele Jahre rechnet ein freier Zeitraum der BWA; jedes Jahr ist eine ganze EÜR aus dem Journal */
const HOECHSTENS_JAHRE = 3;

const datum = z.iso
  .date()
  .refine(
    (d) => Number(d.slice(0, 4)) >= ERSTES_JAHR && Number(d.slice(0, 4)) <= LETZTES_JAHR,
    `Jahr muss zwischen ${ERSTES_JAHR} und ${LETZTES_JAHR} liegen.`,
  );

/** Zeitraum der BWA in den Server Functions und im Export (/api/auswertungen/bwa/<format>) */
export const zeitraumSchema = z
  .object({ von: datum, bis: datum })
  .refine((z) => z.von <= z.bis, "Bis darf nicht vor Von liegen.")
  .refine(
    (z) => Number(z.bis.slice(0, 4)) - Number(z.von.slice(0, 4)) < HOECHSTENS_JAHRE,
    `Zeitraum darf höchstens ${HOECHSTENS_JAHRE} Kalenderjahre umfassen.`,
  );

/** Id aus der Adresse einer Detailseite: Eine kaputte Adresse ist eine Seite, die es nicht gibt, kein Eingabefehler */
export function detailId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw notFound();
  return id;
}

/** Suche einer Liste in Positionen und Texten (#2075); so lang wie das Suchfeld der Belegliste annimmt */
export const textSucheSchema = z.object({ suche: z.string().max(200) });
