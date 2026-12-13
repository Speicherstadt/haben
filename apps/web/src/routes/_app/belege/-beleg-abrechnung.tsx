import { formatEuro } from "@haben/core";
import { Icon } from "../../../components/Icon.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Die zwei Blöcke einer Abrechnung über einen Zeitraum (#3005): Die Positionen darüber sind die **Kosten des Zeitraums**,
 * der Betrag des Belegs ist die **Differenz** aus Aufwand und Zahlungen. Beide stehen gegen ihre eigene Zahl aus dem Beleg:
 * die Kosten gegen die Kostensumme, der Betrag gegen den Saldo. Keiner der beiden Blöcke verlangt, den Betrag auf die
 * Kostensumme zu setzen — genau dieser Handeingriff war der Anlass von #3005.
 */

/** Eine Zeile „Name — Betrag“ der Abrechnung */
function Zeile({ name, wert }: { name: string; wert: string }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className="num">{wert}</td>
    </tr>
  );
}

/** Der Betrag des Belegs mit seinen drei Zeilen: Aufwand, Zahlungen und Saldo, dazu das Feld für den Betrag */
export function AbrechnungBetrag({ f }: { f: DocumentFormState }) {
  const { abrechnung, gesamt, setGesamt, setDirty, foreign, error, readOnly } = f;
  if (!abrechnung) return null;
  const fehler = error("gesamt") ?? error("abrechnung");
  const zahlt = abrechnung.zahlungen.reduce((summe, z) => summe + z, 0);
  return (
    <div className="beleg-abrechnung">
      <h3 className="small">Betrag laut Abrechnung</h3>
      <table className="summen-tabelle">
        <tbody>
          <Zeile name="Aufwand des Zeitraums" wert={formatEuro(abrechnung.aufwand)} />
          <Zeile name="Vorauszahlungen" wert={formatEuro(zahlt)} />
          <Zeile name="Saldo laut Beleg" wert={abrechnung.saldo === null ? "nennt der Beleg nicht" : formatEuro(abrechnung.saldo)} />
          <tr className="summen-gesamt">
            {/* Was der Beleg trägt: Aufwand minus Zahlungen, negativ als Guthaben. Dagegen steht der eingetragene Betrag. */}
            <th scope="row">Betrag (Aufwand − Zahlungen)</th>
            <td className="num">{formatEuro(abrechnung.betrag)}</td>
            <td className="num">
              <input
                className="zeilen-feld num summen-feld"
                inputMode="decimal"
                autoComplete="off"
                data-fund="gesamt"
                aria-label={`Betrag laut Abrechnung${foreign ? ` in ${f.currencyCode}` : " in Euro"}`}
                value={gesamt}
                placeholder="–"
                readOnly={readOnly}
                aria-invalid={fehler ? true : undefined}
                aria-describedby={fehler ? "beleg-abrechnung-fehler" : undefined}
                onChange={(e) => {
                  setGesamt(e.target.value);
                  setDirty(true);
                }}
              />
            </td>
          </tr>
        </tbody>
      </table>
      {fehler && (
        <p id="beleg-abrechnung-fehler" className="field-error">
          {fehler}
        </p>
      )}
    </div>
  );
}

/**
 * Die Summenzeile einer Abrechnung: Die Positionen sind die Kosten des Zeitraums, und die Zahl daneben nennt der Beleg. Der
 * Betrag steht darunter in seinem eigenen Block — hier wäre es die Kostensumme und damit der Handeingriff aus #3005.
 */
export function KostenZeile({ f }: { f: DocumentFormState }) {
  const { abrechnung, gross } = f;
  if (!abrechnung) return null;
  return (
    <tr className="summen-gesamt">
      <th scope="row">Kosten des Zeitraums</th>
      <td className="num">{gross === null ? "–" : formatEuro(gross)}</td>
      <td className="num">{formatEuro(abrechnung.kostensumme)}</td>
    </tr>
  );
}

/**
 * Die zwei Proben als Meldung: die Positionen gegen die Kosten des Zeitraums, der Betrag gegen den Saldo. Getrennt, weil
 * „zu viel verteilt“ allein offenließ, wogegen geprüft wurde — und weil der Betrag nicht auf die Kostensumme gehört.
 */
export function AbrechnungProben({ f }: { f: DocumentFormState }) {
  const { abrechnung, error, readOnly } = f;
  if (!abrechnung) return null;
  const kosten = error("rest");
  const betrag = error("abrechnung");
  const hinweis = (text: string | undefined, satz: string) => (text ? `${text} Beim Buchen hält Haben hier an.` : satz);
  return (
    <>
      <div id="beleg-rest" className={kosten ? "banner" : "banner banner-ok"}>
        <Icon name={kosten ? "alert" : "check"} size={16} />
        <span>
          <strong>Kosten des Zeitraums</strong>
          <br />
          {hinweis(
            kosten,
            readOnly
              ? `Der Beleg nennt ${formatEuro(abrechnung.kostensumme)} Kosten.`
              : `Die Positionen ergeben ${formatEuro(abrechnung.kostensumme)} wie der Beleg.`,
          )}
        </span>
      </div>
      <div id="beleg-abrechnung" className={betrag ? "banner" : "banner banner-ok"}>
        <Icon name={betrag ? "alert" : "check"} size={16} />
        <span>
          <strong>Betrag laut Abrechnung</strong>
          <br />
          {hinweis(
            betrag,
            abrechnung.saldo === null
              ? `Der Beleg nennt keinen Saldo; die Differenz beträgt ${formatEuro(Math.abs(abrechnung.betrag))}.`
              : `Der Betrag ist der Saldo von ${formatEuro(abrechnung.saldo)}.`,
          )}
        </span>
      </div>
    </>
  );
}
