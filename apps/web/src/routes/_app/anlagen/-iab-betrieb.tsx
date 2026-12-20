import { Select } from "../../../components/Select.tsx";
import type { Betriebe, Position } from "./-iab.tsx";

/** Betrieb eines IAB; mit Zuordnung zu einer Anlage nur als Text, denn dann lässt er sich nicht mehr ändern */
export function BetriebWahl({
  betriebe,
  row,
  fest,
  busy,
  aendern,
}: {
  betriebe: NonNullable<Betriebe>;
  row: Position;
  fest: boolean;
  busy: boolean;
  aendern: (betriebId: string) => void;
}) {
  const aktuell = row.betriebId ?? betriebe.find((b) => b.isFallback)?.id ?? "";
  if (fest) return betriebe.find((b) => b.id === aktuell)?.name;
  return (
    <Select
      label={`Betrieb, Abzug ${row.jahr}`}
      value={aktuell}
      disabled={busy}
      onChange={aendern}
      options={betriebe.map((b) => ({ value: b.id, label: b.name }))}
    />
  );
}
