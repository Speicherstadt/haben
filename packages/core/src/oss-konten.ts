/**
 * Konten der Rechnungen im One-Stop-Shop (#3657), Erlöse und Steuer des Verbrauchslands je Art. DATEV-Kontenrahmen 2026,
 * SKR03 (Art.-Nr. 11174): 8320 (S. 27) mit 1767 (S. 11) für Lieferungen, 8331 (S. 27) mit 1728 (S. 10) für elektronische
 * Dienstleistungen; SKR04 (Art.-Nr. 11175): 4320 (S. 15) mit 3817 (S. 13), 4331 (S. 15) mit 3798 (S. 13). Keine
 * Automatikkonten. 1798 bzw. 3831 „…, nur OSS“ gilt für im Inland steuerpflichtige EU-Lieferungen, also nicht hier.
 */
export const OSS_KONTEN = {
  SKR03: { erloese: { oss_lieferung: "8320", oss_leistung: "8331" }, ust: { oss_lieferung: "1767", oss_leistung: "1728" } },
  SKR04: { erloese: { oss_lieferung: "4320", oss_leistung: "4331" }, ust: { oss_lieferung: "3817", oss_leistung: "3798" } },
} as const;
