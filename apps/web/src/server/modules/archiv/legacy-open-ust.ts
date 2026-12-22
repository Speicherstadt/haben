import { DIRECT_BOOKINGS, isLegacyVatPayment, type LegacyAccountKind } from "@haben/core";
import type { schema } from "../../db/index.ts";
import { papierkramExportAccountKinds } from "./papierkram-kategorie.ts";
import { loadSevdeskAccountKinds, sevdeskAccountKinds, sevdeskPositionAccountsOf } from "./sevdesk-kategorie.ts";

type LegacyVoucher = typeof schema.lexofficeVouchers.$inferSelect;
type AccountKinds = (LegacyAccountKind | null)[] | null;

const grund = (zuordnung: string) => `Umsatzsteuer an das Finanzamt – kein Beleg in Haben; die Zahlung im Bankabgleich als ${zuordnung}`;

/**
 * Grund für die Umsatzsteuer ohne Sondervorauszahlung. Ob eine Zahlung zur Voranmeldung oder zu einem Vorjahr gehört, sagen
 * Kontoart und Belegnummer nicht sicher, deshalb nennt er beide Wege wie UST_VORANMELDUNG_HINT (-bank-daten.ts): Umsatzsteuer
 * aus Jahreserklärung oder Bescheid bucht „Steuerzahlung“ auf Vorjahr bzw. frühere Jahre (SKR03 1790, 1791; SKR04 3841, 3845).
 */
export const UST_GRUND = grund(`„${DIRECT_BOOKINGS.ustVorauszahlung}“ zuordnen, aus Jahreserklärung oder Bescheid als „Steuerzahlung“`);

/**
 * Zahllast an das Finanzamt (#269): als Beleg zählte die Zahlung in der EÜR als Ausgabe ihrer Kategorie. Im Bankabgleich
 * als „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ zugeordnet, bucht sie auf die Vorauszahlungen (SKR03 1780, SKR04 3820) und steht in
 * der EÜR unter der gezahlten Umsatzsteuer, wie die Zahllast für Dezember nach dem Jahreswechsel. Aus sevDesk erkannt am
 * Buchungskonto je Position; die Sondervorauszahlung bucht der Bankabgleich auf ihr eigenes Konto (SKR03 1781, SKR04 3830).
 */
export function vatPaymentBlocker(voucher: LegacyVoucher, accountKinds: AccountKinds): string | null {
  if (!isLegacyVatPayment({ ...voucher, categories: voucher.categories.map((c) => c.name), accountKinds })) return null;
  const nurSondervorauszahlung = accountKinds && accountKinds.length > 0 && accountKinds.every((k) => k === "sondervorauszahlung");
  return nurSondervorauszahlung ? grund(`„${DIRECT_BOOKINGS.sondervorauszahlung}“ zuordnen`) : UST_GRUND;
}

/** Kontoart je Position für Belege aus sevDesk und der Export-ZIP von Papierkram; der Kontostamm wird nur gelesen, wenn sevDesk dabei ist */
export async function accountKindsLookup(vouchers: readonly LegacyVoucher[]): Promise<(v: LegacyVoucher) => AccountKinds> {
  if (!vouchers.some((v) => v.source === "sevdesk")) return papierkramExportAccountKinds;
  const kinds = await loadSevdeskAccountKinds();
  return (v) => (v.source === "sevdesk" ? sevdeskAccountKinds(v.categories, sevdeskPositionAccountsOf(v.raw), kinds) : papierkramExportAccountKinds(v));
}
