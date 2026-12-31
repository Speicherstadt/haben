import type { ManualLine } from "@haben/core";
import { kostenstellenEintraege, type KostenstellenWahlwert } from "../../../components/KostenstelleWahl.tsx";
import { Select } from "../../../components/Select.tsx";
import type { Row } from "./-buchungs-zeile.tsx";

// KOST1 und KOST2 je Zeile der manuellen Buchung (#4521), beides freiwillig und ohne Vorbelegung

type Wahl = Pick<Row, "kost1Id" | "kost2Id">;

/** Die Kostenstellen für die Spalte; null, wenn es keine offene gibt */
export const kostenstellenZurWahl = <K extends KostenstellenWahlwert>(kostenstellen: K[]): K[] | null =>
  kostenstellen.some((k) => !k.archivedAt) ? kostenstellen : null;

/** Kennungen der gewählten Kostenstellen, wie sie im Journal stehen, für Prüfung und Vorschau */
export function gewaehlteKennungen({ kost1Id, kost2Id }: Wahl, kostenstellen: readonly KostenstellenWahlwert[]): Pick<ManualLine, "kost1" | "kost2"> {
  const code = (id: string) => kostenstellen.find((k) => k.id === id)?.code ?? null;
  return { kost1: code(kost1Id), kost2: code(kost2Id) };
}

/** Beide Felder stehen wie an der Belegposition in einer Spalte, „KOST2“ zwischen ihnen; gibt es nur eines zur Wahl, steht nur dieses da */
export function KostenstellenZelle({
  r,
  index,
  kostenstellen,
  onChange,
}: {
  r: Wahl;
  index: number;
  kostenstellen: readonly KostenstellenWahlwert[];
  onChange: (patch: Partial<Wahl>) => void;
}) {
  const kost1 = kostenstellenEintraege(kostenstellen, r.kost1Id, "kost1");
  const kost2 = kostenstellenEintraege(kostenstellen, r.kost2Id, "kost2");
  const beide = kost1.length > 1 && kost2.length > 1;
  return (
    <td data-label="Kostenstelle" className="buchung-kost">
      {kost1.length > 1 && (
        <Select
          label={`Kostenstelle${beide ? " KOST1" : ""} Zeile ${index + 1}`}
          value={r.kost1Id}
          options={kost1}
          onChange={(kost1Id) => onChange({ kost1Id })}
        />
      )}
      {beide && (
        <span className="kost2-name" aria-hidden="true">
          KOST2
        </span>
      )}
      {kost2.length > 1 && (
        <Select
          label={beide ? `KOST2 Zeile ${index + 1}` : `Kostenstelle KOST2 Zeile ${index + 1}`}
          value={r.kost2Id}
          options={kost2}
          onChange={(kost2Id) => onChange({ kost2Id })}
        />
      )}
    </td>
  );
}
