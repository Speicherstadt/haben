import { z } from "zod";

/**
 * Anteil in Prozent mit höchstens zwei Nachkommastellen (#2623): Haben nimmt zwei Stellen an und rundet nicht selbst — die
 * Zusage aus docs/einrichtung-vorgaben.md gilt auch für die API. 81,639 wird abgelehnt, nicht zu 81,64.
 */
export const prozentZweiStellen = z
  .number()
  .min(0)
  .max(100)
  .refine((wert) => Math.abs(wert * 100 - Math.round(wert * 100)) < 1e-9, {
    message: "Höchstens zwei Nachkommastellen; Haben rundet eine Vorgabe nicht selbst.",
  });
