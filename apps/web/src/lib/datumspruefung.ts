import { addDays, addMonths } from "./date-input.ts";
import { formatLongDate } from "./format.ts";
import { datumImBereich } from "./jahre.ts";

const gueltigerTag = datumImBereich();

export type Datumsstand = { heute: string; beginn: string | null };

/** Hinweis vor dem Buchen (#4416). Die Grenzen selbst sind unauffällig. Ungültige Tage prüft das Formular. */
export function datumsfrage(tag: string | null, { heute, beginn }: Datumsstand): string | null {
  if (!tag || !gueltigerTag.safeParse(tag).success) return null;
  const grund =
    tag > addDays(heute, 31)
      ? "mehr als 31 Tage in der Zukunft"
      : tag < addMonths(heute, -12)
        ? "mehr als zwölf Monate zurück"
        : beginn && tag < beginn
          ? "vor dem Beginn der Bücher"
          : null;
  return grund ? `Stimmt das Datum? ${formatLongDate(tag)} liegt ${grund}.` : null;
}
