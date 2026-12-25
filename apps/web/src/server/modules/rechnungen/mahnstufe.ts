import { belegartWorte, DUNNING_LEVELS, type DunningLevel, type InvoiceDocumentType } from "@haben/core";
import type { schema } from "../../db/index.ts";
import type { ImportedDunning } from "./mahnung-altbestand.ts";
import type { RatenStand } from "./ratenzahlung.ts";

/* Welche Stufe als nächste dran ist, aus den Mahnungen in Haben und denen der bisherigen Buchhaltung (mahnung-altbestand.ts) */

type Stufe = Pick<typeof schema.dunnings.$inferSelect, "level">;
type Mahnfall = { id: string; dueDate: string; raten: RatenStand | null };

/**
 * Mahnungen, die für die nächste Stufe zählen. Bei einer Ratenzahlung (#4065) ist jede verpasste Rate eine neue Forderung:
 * Es zählt nur, was nach dem Termin der ersten fehlenden Rate (`dueDate`) kam. Die nächste verpasste beginnt so wieder mit
 * der Zahlungserinnerung.
 */
export function geltendeMahnungen<T extends { date: string }>(invoice: Omit<Mahnfall, "id">, mahnungen: readonly T[]): T[] {
  return mahnungen.filter((m) => !invoice.raten || m.date > invoice.dueDate);
}

/** Letzte Mahnung aus Haben, die zählt, und die Stufe aus der bisherigen Buchhaltung; `mahnungen` neueste zuerst (dunningsFor) */
export function letzteStufe<T extends { invoiceId: string; date: string }>(
  invoice: Mahnfall,
  mahnungen: readonly T[],
  imported: ReadonlyMap<string, ImportedDunning>,
): { last: T | undefined; before: ImportedDunning | undefined } {
  const eigene = mahnungen.filter((m) => m.invoiceId === invoice.id);
  return { last: geltendeMahnungen(invoice, eigene)[0], before: invoice.raten ? undefined : imported.get(invoice.id) };
}

/** Bisher höchste Stufe, auch aus der bisherigen Buchhaltung; 0 = noch nicht gemahnt */
const previousLevel = (last: Stufe | undefined, imported: ImportedDunning | undefined): number => Math.max(last?.level ?? 0, imported?.level ?? 0);
export const nextLevel = (last: Stufe | undefined, imported?: ImportedDunning): DunningLevel => Math.min(previousLevel(last, imported) + 1, 3) as DunningLevel;

/**
 * Warum eine Stufe vor der nächsten nicht mehr geht; null, solange noch nicht gemahnt ist. Derselbe Satz am gesperrten
 * Eintrag der Auswahl und als Fehler beim Erstellen (DESIGN.md, Felder)
 */
export function earlierLevelReason(last: Stufe | undefined, imported: ImportedDunning | undefined, documentType: InvoiceDocumentType | null): string | null {
  const previous = previousLevel(last, imported);
  if (previous === 0) return null;
  const source = last || !imported ? "" : ` (in ${imported.source === "sevdesk" ? "sevDesk" : imported.source})`;
  // Nach der letzten Stufe folgt keine höhere, nur sie selbst noch einmal
  const next = previous === 3 ? "Möglich ist nur noch eine weitere" : "Als Nächstes folgt";
  return `Die ${belegartWorte(documentType).wort} ist schon mit „${DUNNING_LEVELS[previous as DunningLevel].label}“ gemahnt${source}. ${next} „${DUNNING_LEVELS[nextLevel(last, imported)].label}“.`;
}
