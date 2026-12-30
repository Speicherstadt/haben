import {
  type BasisPoints,
  GEWINNANTEIL_MAX,
  GEWINNANTEIL_NAME_MAX,
  GEWINNANTEILE_MAX,
  type Gewinnanteil,
  inBasisPoints,
  inCents,
  RUECKLAGE_SATZ_MAX,
} from "@haben/core";
import { isValidIdnr } from "@haben/elster";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { loadCompany } from "./company.ts";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import type { TaxpayerData } from "../../db/schema.ts";

const isoDate = z.iso.date("Gültiges Datum im Format JJJJ-MM-TT");

export const personSchema = z.object({
  idnr: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ""))
    .refine(isValidIdnr, "Die Identifikationsnummer ist ungültig (11 Ziffern mit Prüfziffer)"),
  anrede: z.enum(["Herrn", "Frau"]),
  vorname: z.string().trim().min(1, "Vorname fehlt").max(100),
  name: z.string().trim().min(1, "Name fehlt").max(100),
  geburtsdatum: isoDate,
});

export const taxpayerSchema = z.object({
  a: personSchema.optional(),
  /** Keine Vorauszahlungen zur Einkommensteuer (GmbH, UG: Körperschaftsteuer) festgesetzt (#1240) */
  keineVorauszahlungen: z.boolean().optional(),
  /** Keine Vorauszahlungen zur Gewerbesteuer festgesetzt (#4380); fehlt in Einstellungsdateien vor Version 68 */
  keineGewerbesteuerVorauszahlungen: z.boolean().optional(),
});

export type TaxpayerInput = z.input<typeof taxpayerSchema>;

export const ruecklageSatzSchema = inBasisPoints(z.number().int().min(0).max(RUECKLAGE_SATZ_MAX));

export const gewinnanteileSchema = z
  .array(
    z.object({
      bezeichnung: z.string().trim().min(1, "Bezeichnung fehlt").max(GEWINNANTEIL_NAME_MAX),
      betrag: inCents(z.number().int().min(-GEWINNANTEIL_MAX).max(GEWINNANTEIL_MAX)),
    }),
  )
  .max(GEWINNANTEILE_MAX);

/** Alles aus einer Einstellungsdatei, auch was nicht im Formular „Persönliche Angaben“ steht */
export const taxpayerUebernahmeSchema = taxpayerSchema.extend({
  // Fehlt in Dateien vor Version 45
  ruecklageSatz: ruecklageSatzSchema.optional(),
  // Fehlt in Dateien vor Version 67
  gewinnanteile: z.object({ jahr: z.number().int().min(2000).max(2100), zeilen: gewinnanteileSchema.min(1) }).optional(),
});

export async function loadTaxpayer(): Promise<TaxpayerData> {
  return (await loadCompany()).taxpayer;
}

async function aendern(actor: string, neu: (alt: TaxpayerData) => TaxpayerData): Promise<TaxpayerData> {
  await loadCompany();
  return withActor(actor, async (tx) => {
    const [firma] = await tx.select({ taxpayer: schema.company.taxpayer }).from(schema.company).where(eq(schema.company.id, 1)).for("update");
    const taxpayer = neu(firma!.taxpayer);
    await tx.update(schema.company).set({ taxpayer, updatedAt: new Date() }).where(eq(schema.company.id, 1));
    return taxpayer;
  });
}

/** Persönliche Angaben aus den Einstellungen; was die Steuer-Rücklage speichert, hat eigene Formulare und bleibt stehen */
export async function saveTaxpayer(actor: string, input: TaxpayerInput): Promise<TaxpayerData> {
  const data = taxpayerSchema.parse(input);
  return aendern(actor, ({ ruecklageSatz, gewinnanteile }) => ({
    ...data,
    ...(ruecklageSatz === undefined ? {} : { ruecklageSatz }),
    ...(gewinnanteile === undefined ? {} : { gewinnanteile }),
  }));
}

/** Eigener Prozentsatz vom Gewinn für die Steuer-Rücklage (#1629) in Basispunkten; null = keiner */
export async function setRuecklageSatz(actor: string, satz: BasisPoints | null): Promise<void> {
  await aendern(actor, ({ ruecklageSatz: _, ...rest }) => (satz === null ? rest : { ...rest, ruecklageSatz: satz }));
}

/** Geschätzte Gewinnanteile aus Gesellschaften (#4219), gespeichert für `jahr`; ohne Zeile ist der Eintrag weg */
export async function setGewinnanteile(actor: string, jahr: number, zeilen: Gewinnanteil[]): Promise<void> {
  await aendern(actor, ({ gewinnanteile: _, ...rest }) => (zeilen.length === 0 ? rest : { ...rest, gewinnanteile: { jahr, zeilen } }));
}
