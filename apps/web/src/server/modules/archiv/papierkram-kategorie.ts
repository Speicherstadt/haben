import type { LegacyAccountKind } from "@haben/core";
import { papierkramCategoryAccountKind } from "@haben/import";
import type { LegacyCategoryRow, LegacySource } from "../../db/schema.ts";

/**
 * Kontoart je Kategorie eines Belegs aus der Export-ZIP von Papierkram (#3023), zur Laufzeit wie bei sevDesk
 * (sevdesk-kategorie.ts): Die Archivkopie bleibt unverändert, und auch früher importierte Belege werden so eingeordnet.
 * Der Export nennt nur den Namen der Kategorie; er steht in `categoryId`, `name` ist dort leer. Andere Quellen null.
 */
export function papierkramExportAccountKinds(source: LegacySource, categories: readonly LegacyCategoryRow[]): (LegacyAccountKind | null)[] | null {
  if (source !== "papierkram-export" || categories.length === 0) return null;
  return categories.map((category) => papierkramCategoryAccountKind(category.name || category.categoryId));
}
