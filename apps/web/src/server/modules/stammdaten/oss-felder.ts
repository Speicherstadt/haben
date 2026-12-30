import { z } from "zod";

/** Firmendaten zum One-Stop-Shop (#3657), Teil von companySchema; fehlt ein Feld, bleibt es unverändert */
export const ossFelder = {
  /** Teilnahme seit; das Verfahren gibt es seit dem 1. Juli 2021 (§ 18j Abs. 1 UStG); null = keine */
  ossSeit: z.iso
    .date()
    .refine((date) => date >= "2021-07-01", "Den One-Stop-Shop gibt es seit dem 1. Juli 2021.")
    .nullable()
    .optional(),
  /** Steuer des Verbrauchslands auch unter der Schwelle, nach einem Verzicht */
  ossOhneSchwelle: z.boolean().optional(),
};
