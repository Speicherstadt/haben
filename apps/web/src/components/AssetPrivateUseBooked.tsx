import { CAR_DRIVES, type CarPrivateUse, formatEuro, formatPercent, privateUseMonth } from "@haben/core";

/**
 * Gebuchte Privatnutzung als Auskunft statt gesperrter Felder (#3161, DESIGN.md unter Gesperrte Knöpfe): steht im
 * Abschnitt „Privatnutzung“ des Formulars einer Anlage (AssetForm.tsx) an Stelle von `AssetPrivateUse`, mit den Werten
 * aus derselben Rechnung wie die Vorschau beim Bearbeiten (`privateUseMonth`) und dem Grund, warum sie fest sind
 */
export function AssetPrivateUseBooked({ privateUse }: { privateUse: CarPrivateUse }) {
  return <p style={{ margin: 0 }}>{bookedPrivateUseText(privateUse)}</p>;
}

function bookedPrivateUseText(use: CarPrivateUse): string {
  const month = privateUseMonth(use);
  const vat = use.vat
    ? `dazu ${formatEuro(month.vat)} Umsatzsteuer auf ${formatEuro(month.vatBase)} (1\u00a0% des Listenpreises abzüglich 20\u00a0%)`
    : "ohne Umsatzsteuer";
  // Der Listenpreis wie eingetragen; wie privateUseMonth rundet, steht in docs/anlagen.md
  return (
    `Privat genutzt nach der Listenpreismethode: Bruttolistenpreis ${formatEuro(use.listPrice)}, Antrieb ${CAR_DRIVES[use.drive]}, ` +
    `Satz ${formatPercent(use.rate)}. Das sind ${formatEuro(month.withdrawal)} Entnahme je Monat, ${vat}. ` +
    "Die Werte stehen fest, weil mit der ersten AfA-Buchung auch die Privatnutzung gebucht ist."
  );
}
