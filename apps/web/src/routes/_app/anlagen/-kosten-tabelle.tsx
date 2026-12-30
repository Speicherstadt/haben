import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { ScrollBox } from "../../../components/ScrollTable.tsx";
import { formatDate } from "../../../lib/format.ts";

/** Ein Betrag einer Anlage mit seinem Beleg: Herstellungskosten im Bau (#3466) oder nachträgliche Anschaffungskosten (#3938) */
export type KostenZeile = { date: string; amount: number; documentId: string | null; documentAssetNumber?: number };

/**
 * Kosten einer Anlage als Tabelle wie die Auswertungen (`.report-table`): Datum, Beleg, Betrag rechtsbündig, auf Wunsch mit
 * Summenzeile. Drei schmale Spalten passen auch am Handy (375 px). Der Rahmen (ScrollBox) hält die Tabelle in voller Breite;
 * eine ScrollTable würde am Handy als Block nur so breit wie ihr Inhalt. Was doch zu breit ist, scrollt im Rahmen.
 * Feste Spaltenbreiten (`.kosten-tabelle` in anlagen.css), damit zwei Tabellen untereinander bündig stehen.
 */
export function KostenTabelle({ label, kosten, summe }: { label: string; kosten: readonly KostenZeile[]; summe?: string }) {
  return (
    <ScrollBox label={label}>
      <table className="report-table kosten-tabelle" aria-label={label}>
        <colgroup>
          <col className="spalte-datum" />
          <col className="spalte-beleg" />
          <col className="spalte-betrag" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Datum</th>
            <th scope="col">Beleg</th>
            <th scope="col" className="num">
              Betrag
            </th>
          </tr>
        </thead>
        <tbody>
          {kosten.map((k) => (
            <tr key={`${k.documentId}-${k.documentAssetNumber ?? 0}-${k.date}`}>
              <td>{formatDate(k.date)}</td>
              <td>
                {k.documentId ? (
                  <Link to="/belege/$id" params={{ id: k.documentId }} aria-label={`Beleg vom ${formatDate(k.date)}`}>
                    Beleg
                  </Link>
                ) : (
                  "—"
                )}
              </td>
              <td className="num">{formatEuro(k.amount)}</td>
            </tr>
          ))}
        </tbody>
        {summe && (
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                {summe}
              </th>
              <td className="num">{formatEuro(kosten.reduce((s, k) => s + k.amount, 0))}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </ScrollBox>
  );
}
