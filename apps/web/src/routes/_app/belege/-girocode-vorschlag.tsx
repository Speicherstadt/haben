import { formatEuro, gruppierteIban } from "@haben/core";
import { useId } from "react";
import { useNeueAbweichung } from "../../../components/KiIbanHinweis.tsx";
import { useRevealWhen } from "../../../lib/use-page-head.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Der aufgedruckte Code ist ein Vorschlag. Der GiroCode zum Bezahlen entsteht separat aus den geprüften Daten. */
export function GirocodeVorschlag({ code }: { code: Detail["girocodeVorschlag"] }) {
  const titel = useId();
  const abweichung = [code?.andererBetrag && "Betrag", code?.andereIban && "IBAN"].filter(Boolean).join(" und ");
  const neu = useNeueAbweichung(abweichung || null);
  const ref = useRevealWhen<HTMLElement>(neu);
  if (!code) return null;
  return (
    <section
      className={abweichung ? "banner" : "banner banner-info"}
      aria-labelledby={titel}
      style={{ flexDirection: "column", gap: 8, overflowWrap: "anywhere" }}
    >
      <h2 id={titel} style={{ margin: 0, fontSize: 16 }}>
        Vorschlag aus dem GiroCode
      </h2>
      <dl className="facts facts-iban">
        <dt>Empfänger</dt>
        <dd>
          <bdi>{code.name}</bdi>
        </dd>
        <dt>IBAN</dt>
        <dd className="mono" translate="no">
          {gruppierteIban(code.iban)}
        </dd>
        {code.amount !== null && (
          <>
            <dt>Betrag</dt>
            <dd className="amount">{formatEuro(code.amount)}</dd>
          </>
        )}
        {code.text && (
          <>
            <dt>Zweck</dt>
            <dd>
              <bdi>{code.text}</bdi>
            </dd>
          </>
        )}
      </dl>
      <span className="visually-hidden" role="status">
        {neu && `GiroCode prüfen. Abweichung bei ${neu}.`}
      </span>
      {code.andererBetrag && (
        <strong ref={ref}>
          {code.kiBetrag ? (
            <>
              Die KI hat einen anderen Betrag gelesen, <span className="amount">{code.kiBetrag}</span>.
            </>
          ) : (
            "Der Betrag weicht vom Beleg ab."
          )}{" "}
          Prüfe das Gesamt und die Währung.
        </strong>
      )}
      {code.andereIban && (
        <strong ref={code.andererBetrag ? undefined : ref}>
          Die KI hat eine andere IBAN gelesen. Vergleiche beide mit dem Beleg. IBAN laut KI{" "}
          <bdi className="mono" translate="no">
            {gruppierteIban(code.andereIban)}
          </bdi>
        </strong>
      )}
      <p style={{ margin: 0 }}>
        Der Code kann ausgetauscht sein. Prüfe die IBAN beim Lieferanten über einen bekannten Weg. Der Vorschlag ändert keine Überweisung.
      </p>
    </section>
  );
}
