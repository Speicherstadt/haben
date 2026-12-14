import { CAR_DRIVES, type CarPrivateUse, formatEuro, formatPercent, privateUseMonth } from "@haben/core";

/**
 * Gebuchte Privatnutzung als Angaben statt gesperrter Felder (#3161, DESIGN.md unter Gesperrte Knöpfe): steht im Abschnitt
 * „Privatnutzung“ des Formulars einer Anlage (AssetForm.tsx) an Stelle von `AssetPrivateUse`. Als Liste aus Name und Wert
 * (`dl.facts`) erst die festen Eingaben mit den Namen aus dem Bearbeiten, dann was Haben daraus je Monat bucht, aus
 * `privateUseMonth` wie die Vorschau beim Bearbeiten; als Kleinunternehmer ohne Umsatzsteuer, auch wenn sie eingetragen
 * ist (`privateUseForYear` in buchhaltung/assets.ts). Darunter der Grund. Wie Haben den Listenpreis abrundet, steht in
 * docs/anlagen.md, deshalb keine Formel.
 */
export function AssetPrivateUseBooked({ privateUse, kleinunternehmer }: { privateUse: CarPrivateUse; kleinunternehmer: boolean }) {
  const month = privateUseMonth(privateUse);
  return (
    <>
      <dl className="facts">
        <dt>Bruttolistenpreis</dt>
        <dd className="amount">{formatEuro(privateUse.listPrice)}</dd>
        <dt>Antrieb</dt>
        <dd>{CAR_DRIVES[privateUse.drive]}</dd>
        <dt>Satz je Monat</dt>
        <dd>{formatPercent(privateUse.rate)}</dd>
        <dt>Entnahme je Monat</dt>
        <dd className="amount">{formatEuro(month.withdrawal)}</dd>
        <dt>Umsatzsteuer je Monat</dt>
        {!privateUse.vat ? (
          <dd>keine</dd>
        ) : kleinunternehmer ? (
          <dd>keine, als Kleinunternehmer</dd>
        ) : (
          <dd className="amount">{`${formatEuro(month.vat)} auf ${formatEuro(month.vatBase)}`}</dd>
        )}
      </dl>
      <p className="small muted" style={{ margin: 0 }}>
        Nach der Listenpreismethode, mit der ersten AfA-Buchung gebucht und deshalb fest.
      </p>
    </>
  );
}
