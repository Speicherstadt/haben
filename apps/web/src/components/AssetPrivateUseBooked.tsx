import { type BikePrivateUse, CAR_DRIVES, type CarPrivateUse, formatEuro, formatPercent, type PrivateUse, privateUseMonth } from "@haben/core";

/**
 * Gebuchte Privatnutzung als Liste statt gesperrter Felder (#3161, DESIGN.md unter Gesperrte Knöpfe): steht im Abschnitt
 * „Privatnutzung“ des Formulars einer Anlage (AssetForm.tsx) an Stelle von `AssetPrivateUse` bzw. beim Fahrrad (#530)
 * `AssetBikePrivateUse`. Als Liste aus Name und Wert (`dl.facts`) erst die festen Eingaben unter den Namen ihrer Felder,
 * dann was Haben daraus je Monat bucht, aus `privateUseMonth` wie die Vorschau beim Bearbeiten, ein Betrag je Zeile; als
 * Kleinunternehmer ohne Umsatzsteuer, auch wenn sie eingetragen ist (`privateUseForYear` in buchhaltung/assets.ts).
 * Darunter der Grund. Wie Haben den Listenpreis abrundet, steht in docs/anlagen.md, deshalb keine Formel.
 */
export function AssetPrivateUseBooked({ privateUse, kleinunternehmer }: { privateUse: PrivateUse; kleinunternehmer: boolean }) {
  const month = privateUseMonth(privateUse);
  const vat = privateUse.vat && !kleinunternehmer;
  const fahrrad = privateUse.vehicle === "fahrrad";
  return (
    <>
      <dl className="facts">
        {fahrrad ? <BikeInputs privateUse={privateUse} vat={vat} /> : <CarInputs privateUse={privateUse} withdrawal={month.withdrawal} />}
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
        {fahrrad
          ? "Lässt sich nicht mehr ändern, weil für die Anlage schon gebucht ist; beim Fahrrad keine Entnahme, nur Umsatzsteuer nach der 1-%-Regelung."
          : "Lässt sich nicht mehr ändern, weil für die Anlage schon gebucht ist; gerechnet nach der Listenpreismethode (ohne Fahrtenbuch)."}
      </p>
    </>
  );
}

function CarInputs({ privateUse, withdrawal }: { privateUse: CarPrivateUse; withdrawal: number }) {
  return (
    <>
      <dt>Bruttolistenpreis</dt>
      <dd className="amount">{formatEuro(privateUse.listPrice)}</dd>
      <dt>Antrieb</dt>
      <dd>{CAR_DRIVES[privateUse.drive]}</dd>
      <dt>Satz je Monat</dt>
      <dd>{formatPercent(privateUse.rate)}</dd>
      <dt>Entnahme je Monat</dt>
      <dd className="amount">{formatEuro(withdrawal)}</dd>
    </>
  );
}

/** Fahrrad: keine Entnahme (§ 6 Abs. 1 Nr. 4 Satz 6 EStG); der Abschlag zählt nur, wenn Umsatzsteuer anfällt */
function BikeInputs({ privateUse, vat }: { privateUse: BikePrivateUse; vat: boolean }) {
  return (
    <>
      <dt>Unverbindliche Preisempfehlung</dt>
      <dd className="amount">{formatEuro(privateUse.listPrice)}</dd>
      <dt>Entnahme je Monat</dt>
      <dd>keine</dd>
      {vat && (
        <>
          <dt>Abschlag für Kosten ohne Vorsteuer</dt>
          <dd>{privateUse.withCostDeduction ? "20 %" : "keiner"}</dd>
        </>
      )}
    </>
  );
}
