import { FORM01, FORM43, PLAN_HERKUENFTE, PLAN_KOSTENARTEN } from "@haben/core";
import { z } from "zod/mini";
import { ERSTES_JAHR, LETZTES_JAHR } from "./jahre.ts";

/*
 * Auswahl der Planung (#1611) in der Adresse, für die Seite und den Export (/api/auswertungen/planung/<format>) gleich: Jahr,
 * Vorgaben und Übernommenes des Vorschlags, dazu die geöffnete Zeile. So zeigen Seite und Datei denselben Vorschlag.
 */

/** Ein Schlüssel hat bis zu 70 Zeichen; Proxys nehmen oft nur Adressen bis 8 KB an */
export const MAX_UEBERNOMMEN = 50;
/** `planZeileSchluessel` */
const SCHLUESSEL = new RegExp(`^(${PLAN_KOSTENARTEN.join("|")})\\|(${PLAN_HERKUENFTE.join("|")})\\|[0-9a-f-]{0,36}$`);

export const planSuche = z.object({
  jahr: z.optional(z.int().check(z.minimum(ERSTES_JAHR), z.maximum(LETZTES_JAHR))),
  /** Veränderung in Basispunkten, nur für den Vorschlag */
  regler: z.optional(z.int().check(z.minimum(-10_000), z.maximum(100_000))),
  verteilung: z.optional(z.enum(["saisonal", "gleichmaessig"])),
  /** Im Vorschlag aus „Nicht eingeplant“ übernommen */
  uebernommen: z.optional(z.array(z.string().check(z.regex(SCHLUESSEL))).check(z.maxLength(MAX_UEBERNOMMEN))),
  zeile: z.optional(z.enum([...new Set([...[...FORM43, ...FORM01].map((d) => d.key), "ergebnis"])] as [string, ...string[]])),
});

export type PlanSuche = z.infer<typeof planSuche>;

/** Adresse des Exports für genau den gezeigten Stand, ohne geöffnete Zeile; am gespeicherten Plan zählen die Vorgaben nicht */
export function planExportAdresse(format: "csv" | "pdf", jahr: number, { regler, verteilung, uebernommen = [] }: PlanSuche): string {
  const params = new URLSearchParams({ jahr: String(jahr) });
  if (regler) params.set("regler", String(regler));
  if (verteilung) params.set("verteilung", verteilung);
  for (const schluessel of uebernommen) params.append("uebernommen", schluessel);
  return `/api/auswertungen/planung/${format}?${params}`;
}

/** Die Auswahl aus der Abfrage einer Adresse von `planExportAdresse`; null, wenn sie nicht passt oder das Jahr fehlt */
export function planSucheAusAbfrage(abfrage: URLSearchParams): (PlanSuche & { jahr: number }) | null {
  const zahl = (name: string) => {
    const text = abfrage.get(name);
    return text === null ? undefined : /^-?\d+$/.test(text) ? Number(text) : text;
  };
  const s = planSuche.safeParse({
    jahr: zahl("jahr"),
    regler: zahl("regler"),
    verteilung: abfrage.get("verteilung") ?? undefined,
    uebernommen: abfrage.getAll("uebernommen"),
  });
  return s.success && s.data.jahr !== undefined ? { ...s.data, jahr: s.data.jahr } : null;
}
