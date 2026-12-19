import type { ReactNode } from "react";
import { formatEuro } from "@haben/core";
import { ScrollTable } from "../ScrollTable.tsx";
import { Block } from "./Block.tsx";
import { Row } from "./Row.tsx";
import type { Data } from "./typen.ts";

type Zeilen = Data["euerRows"]["einnahmen"] | Data["euerRows"]["korrekturen"];

function Posten({ zeilen }: { zeilen: Zeilen }) {
  return zeilen.map((r) => <Row key={r.key} label={r.label} kz={r.kz} value={formatEuro(r.key === "iabAbzug" ? -r.amount : r.amount)} />);
}

/** Eine Summe, die ihre Zeilen mit Feldkennung aufklappt */
function Summe({ id, title, summary, zeilen }: { id: string; title: string; summary: ReactNode; zeilen: Zeilen }) {
  return (
    <Block id={id} title={title} summary={summary}>
      <ScrollTable className="report-table">
        <tbody>
          <Posten zeilen={zeilen} />
        </tbody>
      </ScrollTable>
    </Block>
  );
}

/**
 * Habens Rechnung zur Anlage EÜR: Einnahmen und Ausgaben klappen ihre Einzelposten auf, zuletzt der Gewinn (#1253).
 * Entnahmen und Einlagen zählen nicht zum Gewinn, das sagt ihre Zeile.
 * Habens Rechnung bleibt stehen, auch wenn erklärte Zeilen vorliegen: was fehlt, kommt von hier (#869, #997).
 */
export function EuerTabelle({ data }: { data: Data }) {
  const { euer, euerRows } = data;
  return (
    <div>
      {Object.keys(euer.erklaert).length > 0 && <div className="section-label">Habens Rechnung aus den Buchungen, zum Vergleich mit den erklärten Zeilen</div>}
      <Summe id="euer-einnahmen" title="Betriebseinnahmen" summary={<span className="amount">{formatEuro(euer.einnahmen)}</span>} zeilen={euerRows.einnahmen} />
      <Summe id="euer-ausgaben" title="Betriebsausgaben" summary={<span className="amount">{formatEuro(euer.ausgaben)}</span>} zeilen={euerRows.ausgaben} />
      <Summe id="euer-privat" title="Entnahmen und Einlagen" summary="Nicht im Gewinn" zeilen={euerRows.privat} />
      <ScrollTable className="report-table">
        <tbody>
          <Posten zeilen={euerRows.korrekturen} />
          <Row label={euer.gewinn >= 0 ? "Gewinn" : "Verlust"} value={formatEuro(euer.gewinn)} total />
        </tbody>
      </ScrollTable>
    </div>
  );
}
