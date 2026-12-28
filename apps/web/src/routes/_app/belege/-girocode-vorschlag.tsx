import { formatEuro, gruppierteIban } from "@haben/core";
import { useId } from "react";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Der aufgedruckte Code ist ein Vorschlag. Der GiroCode zum Bezahlen entsteht separat aus den geprüften Daten. */
export function GirocodeVorschlag({ code }: { code: Detail["girocodeVorschlag"] }) {
  const titel = useId();
  if (!code) return null;
  const abweichung = code.andererBetrag || code.andereIban;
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
      {code.andererBetrag && <strong>Der Betrag weicht vom Beleg ab. Prüfe das Gesamt und die Währung.</strong>}
      {code.andereIban && (
        <strong>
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
