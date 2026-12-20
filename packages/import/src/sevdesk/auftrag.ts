import type { SevOrder } from "./types.ts";

/** Arten von Auftragsdokumenten, die der Umzug ins Archiv übernimmt: Angebot, Auftragsbestätigung, Lieferschein */
export const SEV_ORDER_TYPES = ["AN", "AB", "LI"] as const;

/** Auftragsdokument zum Übernehmen: bekannte Art, kein Entwurf in einem unbekannten Status */
export function isSevOrderImportable(order: SevOrder): order is SevOrder & { orderType: (typeof SEV_ORDER_TYPES)[number] } {
  return (SEV_ORDER_TYPES as readonly string[]).includes(order.orderType ?? "") && [100, 200, 300, 500, 750, 1000].includes(Number(order.status));
}
