import { batteryDeduction, CAR_DRIVES, type CarPrivateUse, formatEuro, formatPercent, formatQuantity, privateUseMonth } from "@haben/core";

/**
 * Gebuchte Privatnutzung als Liste statt gesperrter Felder (#3161, DESIGN.md unter Gesperrte Knöpfe): steht im Abschnitt
 * „Privatnutzung“ des Formulars einer Anlage (AssetForm.tsx) an Stelle von `AssetPrivateUse`. Als Liste aus Name und Wert
 * (`dl.facts`) erst die festen Eingaben unter den Namen ihrer Felder, dann was Haben daraus je Monat bucht, aus
 * `privateUseMonth` wie die Vorschau beim Bearbeiten, ein Betrag je Zeile; als Kleinunternehmer ohne Umsatzsteuer, auch
 * wenn sie eingetragen ist (`privateUseForYear` in buchhaltung/assets.ts). Darunter der Grund. Wie Haben den Listenpreis
 * abrundet, steht in docs/anlagen.md, deshalb keine Formel. Mit Batterie (#3132) stehen Kapazität und Jahr der
 * Erstzulassung bei den Eingaben und der Abschlag vor der Entnahme, die er mindert.
 */
export function AssetPrivateUseBooked({ privateUse, kleinunternehmer }: { privateUse: CarPrivateUse; kleinunternehmer: boolean }) {
  const month = privateUseMonth(privateUse);
  const vat = privateUse.vat && !kleinunternehmer;
  return (
    <>
      <dl className="facts">
        <dt>Bruttolistenpreis</dt>
        <dd className="amount">{formatEuro(privateUse.listPrice)}</dd>
        <dt>Antrieb</dt>
        <dd>{CAR_DRIVES[privateUse.drive]}</dd>
        <dt>Satz je Monat</dt>
        <dd>{formatPercent(privateUse.rate)}</dd>
        {privateUse.battery && (
          <>
            <dt>Batteriekapazität</dt>
            <dd>{`${formatQuantity(privateUse.battery.capacity)}\u00a0kWh`}</dd>
            <dt>Jahr der Erstzulassung</dt>
            <dd>{privateUse.battery.firstRegistrationYear}</dd>
            <dt>Batterieabschlag</dt>
            <dd className="amount">{formatEuro(batteryDeduction(privateUse.battery))}</dd>
          </>
        )}
        <dt>Entnahme je Monat</dt>
        <dd className="amount">{formatEuro(month.withdrawal)}</dd>
        {vat ? (
          <>
            <dt>Bemessung je Monat</dt>
            <dd className="amount">{formatEuro(month.vatBase)}</dd>
            <dt>Umsatzsteuer je Monat</dt>
            <dd className="amount">{formatEuro(month.vat)}</dd>
          </>
        ) : (
          <>
            <dt>Umsatzsteuer je Monat</dt>
            <dd>{privateUse.vat ? "keine, als Kleinunternehmer" : "keine"}</dd>
          </>
        )}
      </dl>
      <p className="small muted" style={{ margin: 0 }}>
        Lässt sich nicht mehr ändern, weil für die Anlage schon gebucht ist; gerechnet nach der Listenpreismethode (ohne Fahrtenbuch).
      </p>
    </>
  );
}
