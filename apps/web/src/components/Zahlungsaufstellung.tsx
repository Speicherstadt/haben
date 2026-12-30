import { formatEuro } from "@haben/core";

interface Props {
  gesamt: number;
  gezahlt: number | null;
  rest: number;
  /** Für Screenreader, in einer Liste mit dem Beleg */
  name?: string;
}

/** Beträge einer E-Rechnung, die weniger fordert, als am Beleg offen ist: Der Restbetrag wird überwiesen (#4349) */
export function Zahlungsaufstellung({ gesamt, gezahlt, rest, name = "Beträge der Rechnung" }: Props) {
  return (
    <div role="group" aria-label={name}>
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
