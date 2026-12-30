import { formatEuro, formatRate, kalenderjahr } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef } from "react";
import { formatDate } from "../lib/format.ts";
import type { readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { fieldNotes } from "./Field.tsx";
import { DateiAngaben } from "./ForeignInvoiceParts.tsx";
import { Icon } from "./Icon.tsx";
import { ScrollTable } from "./ScrollTable.tsx";

/* Abschnitte des Formulars „Storno oder Korrektur vor dem Start“ (ForeignCorrectionBeforeStartForm.tsx) */

type VorStart = NonNullable<Awaited<ReturnType<typeof readForeignInvoice>>["proposal"]["vorStart"]>;

/** Kennzahl der Voranmeldung je Steuersatz mit ihrem Namen im Formular */
const KENNZAHL: Record<number, { nummer: string; name: string }> = {
  1900: { nummer: "81", name: "Umsätze zu 19 %" },
  700: { nummer: "86", name: "Umsätze zu 7 %" },
};

/** Was die Datei ist und, wenn etwas gegen die Übernahme spricht, warum; mit den Angaben aus der E-Rechnung */
export function Lage({ vorStart, number, issueDate }: { vorStart: VorStart; number: string; issueDate: string }) {
  return (
    <div className="form-section">
      {vorStart.problem ? (
        <div className="banner banner-danger" role="alert">
          <Icon name="alert" />
          <span>{vorStart.problem}</span>
        </div>
      ) : (
        <div className="banner banner-info">
          <Icon name="info" />
          <span>
            Die Datei mindert die Rechnung {vorStart.number}
            {vorStart.issueDate ? ` vom ${formatDate(vorStart.issueDate)}` : ""}. Diese Rechnung liegt vor dem Start in Haben
            {vorStart.start ? ` (${formatDate(vorStart.start)})` : ""} und steht in den Büchern des alten Programms. Nummer und Original bleiben, wie sie sind.
          </span>
        </div>
      )}
      <DateiAngaben
        angaben={[
          { name: "Nummer der Korrektur", wert: number },
          { name: "Datum", wert: formatDate(issueDate) },
          { name: "Betrag laut Datei", wert: formatEuro(vorStart.gross), betrag: true },
          ...(vorStart.behandlung === "kleinunternehmer" ? [{ name: "Steuer", wert: "nach § 19 UStG, wie die Rechnung" }] : []),
        ]}
      />
    </div>
  );
}

/** Die Frage nach der Zahlung im alten Programm; bei „Nein“ und Soll darunter, was von Hand bleibt */
export function BezahltFrage({
  vorStart,
  issueDate,
  voranmeldung,
  bezahlt,
  onBezahlt,
  error,
}: {
  vorStart: VorStart;
  issueDate: string;
  voranmeldung: string | null;
  bezahlt: boolean | null;
  onBezahlt: (bezahlt: boolean) => void;
  error: string | undefined;
}) {
  const name = useId();
  const notes = fieldNotes(name, { hint: undefined, error, describedBy: undefined, announceError: false, announceHint: false });
  return (
    <div className="form-section">
      {/* Ohne die Klasse `field` von FieldGroup: Deren Regeln für Eingaben gelten nicht für Optionsfelder mit Hinweis */}
      <fieldset className="choice-group" aria-invalid={notes.invalid} aria-describedby={notes.describedBy}>
        <legend>War die Rechnung {vorStart.number} im alten Programm bezahlt?</legend>
        <Wahl
          name={name}
          value="ja"
          checked={bezahlt === true}
          onChange={() => onBezahlt(true)}
          fehler={error !== undefined}
          label="Ja, bezahlt"
          hint="Haben bucht die Korrektur. Die Rückzahlung an den Kunden ordnest du ihr im Bankabgleich zu; erst sie mindert die Umsatzsteuer."
        />
        <Wahl
          name={name}
          value="nein"
          checked={bezahlt === false}
          onChange={() => onBezahlt(false)}
          label="Nein, noch offen"
          hint="Haben bucht nichts und legt das Original im Archiv ab. Die offene Forderung buchst du im alten Programm aus."
        />
        {notes.elements}
      </fieldset>
      {/* Steht bereit, damit der Hinweis bei „Nein“ angesagt wird (DESIGN.md › Felder) */}
      <div aria-live="polite">{bezahlt === false && <UnbezahltSchritte vorStart={vorStart} issueDate={issueDate} voranmeldung={voranmeldung} />}</div>
    </div>
  );
}

/** Nach dem Ablegen: was geschehen ist, der Weg ins Archiv und bei Soll, was von Hand bleibt. Der Fokus geht auf die Meldung. */
export function Abgelegt({
  vorStart,
  issueDate,
  voranmeldung,
  onClose,
}: {
  vorStart: VorStart;
  issueDate: string;
  voranmeldung: string | null;
  onClose: () => void;
}) {
  const meldung = useRef<HTMLDivElement>(null);
  useEffect(() => meldung.current?.focus(), []);
  const jahr = kalenderjahr(issueDate);
  return (
    <>
      <div className="form-section">
        <div ref={meldung} tabIndex={-1} className="banner banner-ok" role="status">
          <Icon name="check" />
          <span>
            Das Original liegt im Archiv unter „Sonstiges“ {jahr}. Gebucht ist nichts.{" "}
            <Link to="/archiv" search={{ ansicht: "dateien", jahr }}>
              Im Archiv öffnen
            </Link>
          </span>
        </div>
        <UnbezahltSchritte vorStart={vorStart} issueDate={issueDate} voranmeldung={voranmeldung} />
      </div>
      <div className="actions form-footer">
        <button type="button" className="btn" onClick={onClose}>
          Schließen
        </button>
      </div>
    </>
  );
}

function Wahl({
  name,
  value,
  checked,
  onChange,
  fehler = false,
  label,
  hint,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  /** Die erste Option trägt den Fehler der Gruppe und bekommt beim Prüfen den Fokus (wie in `Optionsfelder`) */
  fehler?: boolean;
  label: string;
  hint: string;
}) {
  const hintId = `${name}-${value}-hint`;
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input
          type="radio"
          name={name}
          value={value}
          checked={checked}
          onChange={onChange}
          aria-describedby={fehler ? `${name}-error ${hintId}` : hintId}
          aria-invalid={fehler || undefined}
        />
        <span>{label}</span>
      </label>
      <span id={hintId} className="field-hint">
        {hint}
      </span>
    </div>
  );
}

/**
 * Bei Soll mindert die unbezahlte Korrektur die Steuer im Zeitraum ihres Datums, ohne Buchung in Haben: Um die Minderung ändert
 * man die berechneten Werte der Voranmeldung über „Werte von Hand ändern“, die ganze Kennzahl ersetzt (Entscheidung in #2911).
 */
function UnbezahltSchritte({ vorStart, issueDate, voranmeldung }: { vorStart: VorStart; issueDate: string; voranmeldung: string | null }) {
  if (vorStart.versteuerung !== "soll" || vorStart.minderung.length === 0) return null;
  const jahr = kalenderjahr(issueDate);
  return (
    <div className="banner banner-warn">
      <Icon name="alert" />
      <div className="stack" style={{ gap: 8 }}>
        <span>
          Bei Soll-Versteuerung mindert die Korrektur die Umsatzsteuer {voranmeldung ? `der Voranmeldung ${voranmeldung}` : `des Jahres ${jahr}`}. Haben bucht
          sie nicht
          {voranmeldung ? <>: Ändere dort über „Werte von Hand ändern“ die berechneten Werte um diese Beträge.</> : "."} Die Umsatzsteuererklärung {jahr}{" "}
          rechnet Haben aus den Buchungen, ohne diese Minderung: Gib sie mit der Minderung über Mein ELSTER ab und vermerke die Abgabe in Haben.
        </span>
        <ScrollTable className="report-table" aria-label="Minderung je Kennzahl">
          <thead>
            <tr>
              <th scope="col">Kennzahl</th>
              <th scope="col" className="num">
                Bemessungsgrundlage
              </th>
              <th scope="col" className="num">
                Steuer
              </th>
            </tr>
          </thead>
          <tbody>
            {vorStart.minderung.map((t) => (
              <tr key={t.rate}>
                <td>
                  {KENNZAHL[t.rate] ? (
                    <>
                      <span className="mono">{KENNZAHL[t.rate]!.nummer}</span> {KENNZAHL[t.rate]!.name}
                    </>
                  ) : (
                    `Umsätze zu ${formatRate(t.rate)}`
                  )}
                </td>
                <td className="num amount">{formatEuro(t.net)}</td>
                <td className="num amount">{formatEuro(t.tax)}</td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      </div>
    </div>
  );
}
