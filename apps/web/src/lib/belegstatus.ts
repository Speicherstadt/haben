/*
 * Belegstatus archivierter Belege (lexoffice_vouchers.status) auf Deutsch. Gespeichert bleibt der Wert der Quelle, weil ein
 * weiterer Abruf damit vergleicht; übersetzt wird nur die Anzeige. Ein unbekannter Wert steht unverändert da, etwa ein
 * Zahlencode von sevDesk oder der freie Text eines JSON-Imports.
 *
 * Quellen: Lexware Office https://developers.lexware.io/docs/#filter-parameter-voucherstatus und (blank)
 * #vouchers-endpoint-voucher-properties, FastBill https://apidocs.fastbill.com/fastbill/de/invoice.html, MOCO
 * https://everii-group.github.io/mocoapp-api-docs/sections/invoices.html. Die übrigen Werte setzen die Importe selbst.
 */
const BELEG_STATUSES: Record<string, string> = {
  // Lexware Office
  draft: "Entwurf",
  open: "Offen",
  overdue: "Überfällig",
  paid: "Bezahlt",
  // Gutschrift, voll ausgezahlt oder verrechnet
  paidoff: "Bezahlt",
  voided: "Storniert",
  // Über das Online-Banking beauftragt, bis die Bank ausgeführt hat
  transferred: "Überweisung beauftragt",
  sepadebit: "Einzug per Lastschrift",
  unchecked: "Ungeprüft",
  // Hochgeladene Datei, die Lexware Office noch liest
  blank: "Noch nicht erfasst",
  // FastBill
  unpaid: "Offen",
  issued: "Erstellt",
  teilstorniert: "Teilstorniert",
  // MOCO
  created: "Erstellt",
  sent: "Versendet",
  partially_paid: "Teilweise bezahlt",
  ausgebucht: "Ausgebucht",
  // Papierkram
  unknown: "Unbekannt",
  // BuchhaltungsButler, WISO
  archiviert: "Archiviert",
};

export function belegStatus(status: string): string {
  // hasOwn: Der freie Text eines JSON-Imports darf auch „constructor“ heißen
  return Object.hasOwn(BELEG_STATUSES, status) ? BELEG_STATUSES[status]! : status || "–";
}
