import { periodLabel } from "@haben/core";
import type { FormEvent } from "react";
import { formatDate } from "../../lib/format.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { Field } from "../Field.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { Select } from "../Select.tsx";
import { BETRAG_NAME, betragFehler, type DauerfristFormular, type Overview } from "./dauerfrist-formular.ts";

/** Was der gewählte Beginn für die Zeiträume davor und die Sondervorauszahlung heißt */
function folge({ fromMonth, termin }: Overview["zeitraeume"][number], year: number): string {
  const davor =
    fromMonth === null
      ? `Die Verlängerung gilt dann für alle Voranmeldungen ${year}.`
      : "Die Voranmeldungen davor bleiben am 10. nach Ablauf des Zeitraums fällig.";
  return `${davor} ${termin ? `Termin der Sondervorauszahlung: ${formatDate(termin)}.` : "Ohne Sondervorauszahlung."}`;
}

/**
 * Eintrag von Hand, wenn der Antrag außerhalb von Haben gestellt wurde oder die Verlängerung endet. Die Sondervorauszahlung
 * steht hier, wenn nur er sie braucht: Es ist zu spät für einen Antrag, oder der geht ohne sie. Sonst gilt das Feld über dem Antrag.
 */
export function DauerfristVonHand({ overview: { year, zeitraeume }, formular }: { overview: Overview; formular: DauerfristFormular }) {
  const { busy, manual, antragMitBetrag, amount, setAmount, betrag, hand, setHand, handMitBetrag, speichern } = formular;
  const eigenerBetrag = handMitBetrag && !antragMitBetrag;
  const { form, error, check } = useSubmitCheck({ betrag: eigenerBetrag ? betragFehler(amount) : null });
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (check()) void speichern();
  }
  const gewaehlt = zeitraeume.find((z) => z.fromMonth === hand.fromMonth);
  const waehle = (month: string) => setHand({ ...hand, fromMonth: zeitraeume.find((z) => String(z.period.month) === month)?.fromMonth ?? null });
  return (
    <form ref={form} noValidate className="stack" onSubmit={onSubmit} aria-labelledby="dauerfrist-manual-heading">
      <h3 id="dauerfrist-manual-heading">Außerhalb von Haben</h3>
      <fieldset className="stack fieldset-plain" disabled={busy}>
        <label className="checkbox">
          <input type="checkbox" checked={hand.active} onChange={(e) => setHand({ ...hand, active: e.target.checked })} />
          Dauerfristverlängerung besteht für {year}
        </label>
        {hand.active && (
          <Field label="Gilt ab der Voranmeldung für" hint={gewaehlt && folge(gewaehlt, year)} announceHint>
            {(control) => (
              <Select
                {...control}
                value={gewaehlt ? String(gewaehlt.period.month) : null}
                onChange={waehle}
                options={zeitraeume.map(({ period }) => ({ value: String(period.month), label: periodLabel(period) }))}
              />
            )}
          </Field>
        )}
        {eigenerBetrag && (
          <Field
            label={BETRAG_NAME}
            error={error("betrag")}
            hint="Der Betrag, den du beim Finanzamt angemeldet hast. Haben zieht ihn in der letzten Voranmeldung des Jahres ab (Kz 39)."
          >
            {(control) => <input {...control} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
        )}
        <div className="actions">
          {/* Ein unlesbarer Betrag über dem Antrag steht nicht in diesem Formular; seinen Fehler zeigt das Feld dort */}
          <button type="submit" className="btn" disabled={busy || (handMitBetrag && antragMitBetrag && betrag === null)}>
            Stand speichern
          </button>
        </div>
      </fieldset>
      <NoticeBanner notice={manual.notice} />
    </form>
  );
}
