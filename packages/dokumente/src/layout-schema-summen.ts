import { z } from "zod";
import { row, text } from "./layout-schema-text.ts";

/** Feldvertrag: die Summenblöcke. Summenblock der laufenden Positionen im Angebot (#4218) */
export const laufendBlock = z
  .strictObject({
    title: text("Überschrift mit dem Intervall, z. B. „Laufende Leistungen, monatlich“"),
    rows: z.array(row).describe("Netto und Umsatzsteuer je Satz, bei Bruttopreisen die enthaltenen Beträge; leer ohne Umsatzsteuer"),
    gross: row.describe("Gesamtbetrag je Intervall"),
    term: text("Mindestlaufzeit und Kündigungsfrist; null ohne").nullable(),
  })
  .nullable()
  .optional()
  .describe("Angebot: eigener Summenblock der laufenden Positionen, nicht Teil von totals; null oder fehlt ohne");

export const totalsBlock = z
  .strictObject({
    rows: z
      .array(row)
      .describe(
        "Zeilen über dem Gesamtbetrag: Rabatt, Summe netto, Umsatzsteuer je Satz, ggf. Kaution; leer, wenn nur der Gesamtbetrag bleibt (ohne Umsatzsteuer, bei Bruttopreisen ohne Rabatt)",
      ),
    gross: row.describe("Gesamtbetrag"),
    included: z
      .strictObject({
        label: text("Überschrift, z. B. „darin enthalten“"),
        rows: z.array(row).describe("Enthaltenes Netto und Umsatzsteuer je Satz, ggf. Kaution"),
      })
      .nullable()
      .optional()
      .describe("Bruttopreise: enthaltenes Netto und Umsatzsteuer je Satz; null bei Nettopreisen"),
    euroTax: z
      .strictObject({ label: text("Überschrift mit dem Kurs"), rows: z.array(row).describe("Umsatzsteuer in Euro je Satz, bei mehreren Sätzen auch gesamt") })
      .nullable()
      .optional()
      .describe("Fremdwährung: Umsatzsteuer in Euro (§ 14 Abs. 4 Nr. 8 UStG); null in Euro"),
  })
  .describe("Summenblock");
