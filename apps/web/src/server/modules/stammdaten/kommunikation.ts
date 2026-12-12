import {
  KOMMUNIKATION_ZWECKE,
  MAX_KOMMUNIKATION_JE_ART,
  type KommunikationArt,
  type KommunikationEintrag,
  normalizeTelefon,
  telefonProblem,
} from "@haben/core";
import { z } from "zod";

/**
 * Kontaktwege eines Kontakts (#912) für Formular, API und Umzug. Leere Einträge fallen weg; Telefonnummern schreibt
 * Haben wie beim Textfeld (normalizeTelefon). Die Prüfung nennt die Zeile, damit das Formular sie markieren kann.
 */
export const kommunikationSchema = z
  .array(
    z.object({
      art: z.enum(["email", "telefon", "webseite"]),
      zweck: z.string().trim(),
      wert: z.string().trim().max(200, "E-Mail, Telefon oder Webseite darf höchstens 200 Zeichen lang sein."),
    }),
  )
  .transform((liste) =>
    liste
      .filter((eintrag) => eintrag.wert !== "")
      .map(
        (eintrag): KommunikationEintrag => ({
          art: eintrag.art,
          // Webseiten haben nur einen Zweck, Allgemein; bei E-Mail und Telefon bleibt der gewählte
          zweck: eintrag.art === "webseite" ? "allgemein" : eintrag.zweck,
          wert: eintrag.art === "telefon" ? normalizeTelefon(eintrag.wert) : eintrag.wert,
        }),
      ),
  )
  .superRefine((liste, ctx) => {
    liste.forEach((eintrag, zeile) => {
      const problem = eintragProblem(eintrag);
      if (problem) ctx.addIssue({ code: "custom", message: problem, path: [zeile, "wert"] });
    });
    for (const art of Object.keys(KOMMUNIKATION_ZWECKE) as KommunikationArt[]) {
      if (liste.filter((eintrag) => eintrag.art === art).length > MAX_KOMMUNIKATION_JE_ART) {
        ctx.addIssue({ code: "custom", message: `Höchstens ${MAX_KOMMUNIKATION_JE_ART} Einträge je Art sind möglich.` });
      }
    }
  });

function eintragProblem(eintrag: KommunikationEintrag): string | null {
  if (!Object.hasOwn(KOMMUNIKATION_ZWECKE[eintrag.art], eintrag.zweck)) return "Der Zweck passt nicht zur Art.";
  if (eintrag.art === "email" && !z.email().safeParse(eintrag.wert).success) return "E-Mail ist ungültig.";
  if (eintrag.art === "telefon") return telefonProblem(eintrag.wert);
  if (eintrag.art === "webseite" && /\s/.test(eintrag.wert)) return "Webseite darf keine Leerzeichen enthalten.";
  return null;
}
