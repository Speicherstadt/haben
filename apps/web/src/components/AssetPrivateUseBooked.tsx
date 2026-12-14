import { CAR_DRIVES, type CarPrivateUse, formatEuro, formatPercent, privateUseMonth } from "@haben/core";

/**
 * Gebuchte Privatnutzung als Text statt gesperrter Felder (#3161, DESIGN.md unter Gesperrte Knöpfe): steht im Abschnitt
 * „Privatnutzung“ des Formulars einer Anlage (AssetForm.tsx) an Stelle von `AssetPrivateUse`. Erst die festen Eingaben
 * mit dem Grund, dann was Haben daraus je Monat bucht, aus `privateUseMonth` wie die Vorschau beim Bearbeiten; als
 * Kleinunternehmer ohne Umsatzsteuer, auch wenn sie beim Anlegen anfiel (`privateUseForYear` in buchhaltung/assets.ts).
 * Wie Haben den Listenpreis abrundet, steht in docs/anlagen.md, deshalb keine Formel im Text.
 */
export function AssetPrivateUseBooked({ privateUse, kleinunternehmer }: { privateUse: CarPrivateUse; kleinunternehmer: boolean }) {
  const month = privateUseMonth(privateUse);
  const vat = privateUse.vat && !kleinunternehmer;
  return (
    <p style={{ margin: 0 }}>
      Nach der Listenpreismethode, mit der ersten AfA-Buchung gebucht und deshalb fest: Bruttolistenpreis {formatEuro(privateUse.listPrice)}, Antrieb{" "}
      {CAR_DRIVES[privateUse.drive]}, Satz je Monat {formatPercent(privateUse.rate)}, {privateUse.vat ? "mit" : "ohne"} Umsatzsteuer auf die Privatnutzung.
      Haben bucht daraus je Monat <span className="amount">{formatEuro(month.withdrawal)}</span> Entnahme
      {vat && (
        <>
          {" "}
          und <span className="amount">{formatEuro(month.vat)}</span> Umsatzsteuer
        </>
      )}
      {privateUse.vat && kleinunternehmer && ", als Kleinunternehmer ohne Umsatzsteuer"}.
    </p>
  );
}
