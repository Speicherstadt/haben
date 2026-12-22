// Haken am Konto für das, was Haben ohne Klick bucht („Name und Zweck“)

/**
 * Haken der Zuordnung ohne Klick (auto-zuordnung.ts) mit dem Hinweis, wann sie bucht. Am Zahlungsdienstleister gelten eigene
 * Regeln: Es zählen nur Zahlungen von Kunden, die Bestellnummer reicht, und die Gebühr bleibt offen (#3714).
 */
export function AutomatikFeld({ dienstleister, checked, onChange }: { dienstleister: boolean; checked: boolean; onChange: (ein: boolean) => void }) {
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby="auto-zuordnung-hinweis" />
        <span>Eindeutige Zahlungseingänge automatisch zuordnen</span>
      </label>
      <span id="auto-zuordnung-hinweis" className="field-hint">
        {dienstleister ? (
          <>
            Haben bucht die Zahlung eines Kunden in Euro ohne Klick brutto auf ihre Rechnung, wenn der Betrag genau dem offenen Betrag entspricht, die Zahlung
            die vollständige Rechnungsnummer, den Verwendungszweck oder die Bestellnummer der Rechnung nennt, keine andere Rechnung in Frage kommt und ihr
            Zeitraum noch nicht gemeldet ist. Eine Bestellnummer zählt nur, wenn sie an keiner anderen Rechnung steht. Die Gebühr bleibt offen. Erstattungen,
            Rückbuchungen und Auszahlungen bucht Haben so nicht, ebenso von Hand eingetragene Umsätze, Umsätze aus einer externen Quelle der REST-API und alles
            nach dem Stilllegen des Kontos.
          </>
        ) : (
          <>
            Haben bucht einen Eingang in Euro ohne Klick auf seine Rechnung, wenn der Betrag genau dem offenen Betrag entspricht, der Verwendungszweck die
            vollständige Rechnungsnummer oder den Verwendungszweck der Rechnung nennt, keine andere Rechnung in Frage kommt und sein Zeitraum noch nicht
            gemeldet ist. Alles andere bleibt ein Vorschlag, ebenso Umsätze aus einer externen Quelle der REST-API und alles nach dem Stilllegen des Kontos. Die
            IBAN des Zahlers hinterlegt Haben dabei nicht am Kontakt.
          </>
        )}{" "}
        Jede Zuordnung steht im Änderungsprotokoll und lässt sich aufheben.
      </span>
    </div>
  );
}
