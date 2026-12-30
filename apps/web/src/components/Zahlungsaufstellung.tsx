import { formatEuro } from "@haben/core";

/** Beträge einer E-Rechnung, die weniger fordert, als am Beleg offen ist: Der Restbetrag wird überwiesen (#4349) */
export function Zahlungsaufstellung({ gesamt, gezahlt, rest }: { gesamt: number; gezahlt: number | null; rest: number }) {
  return (
    <div role="group" aria-label="Beträge laut E-Rechnung">
      <dl className="facts" style={{ gridTemplateColumns: "auto auto", justifyContent: "start", rowGap: 4 }}>
        <dt>Gesamtbetrag</dt>
        <dd className="amount">{formatEuro(gesamt)}</dd>
        {gezahlt !== null && (
          <>
            <dt>Bereits gezahlt</dt>
            <dd className="amount">{formatEuro(gezahlt)}</dd>
          </>
        )}
        <dt>Restbetrag</dt>
        <dd className="amount">
          <strong>{formatEuro(rest)}</strong>
        </dd>
      </dl>
    </div>
  );
}
