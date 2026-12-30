import type { listInvoices } from "./invoices.ts";
import { mitRaten, planAus } from "./ratenzahlung.ts";

/**
 * Was der Kunde je Rechnung schuldet: deren offener Betrag abzüglich der noch offenen Korrekturen (Gutschriften).
 * In der Rechnungsliste stehen beide getrennt, gemahnt wird nur der Rest.
 *
 * Die Minderung bleibt hier und wandert nicht in die Anzeige der Liste: Eine festgeschriebene Kundenkorrektur mindert
 * die Forderung, auch bevor jemand sie mit der Rechnung verrechnet; verrechnet wird nur, was ohne Bankumsatz
 * ausgeglichen werden soll. Eine verrechnete Korrektur steht selbst auf 0 und zählt deshalb nicht doppelt (#877,
 * `rechnungen.review.test.ts` und `offene-posten.test.ts` halten das fest).
 */
export function owed(list: Awaited<ReturnType<typeof listInvoices>>) {
  return list.map((invoice) => {
    if (invoice.kind !== "rechnung") return invoice;
    const corrections = list.filter((c) => c.kind === "korrektur" && c.correctsId === invoice.id);
    const open = invoice.open + corrections.reduce((sum, c) => sum + c.open, 0);
    // Die offene Korrektur zählt auch bei den Raten wie eine Zahlung und deckt die ersten
    return { ...invoice, open, ...(invoice.raten && mitRaten(invoice.raten.faelligLautRechnung, planAus(invoice.raten), open)) };
  });
}
