import type { CSSProperties } from "react";
import { Field } from "./Field.tsx";
import type { SelectOption } from "./Select.tsx";

export interface KostenstellenWahlwert {
  id: string;
  dimension: "kost1" | "kost2";
  code: string;
  name: string;
  archivedAt: string | Date | null;
}

export function KostenstelleWahl({
  kostenstellen,
  value,
  onChange,
  label = "Kostenstelle",
  style,
  disabled,
}: {
  kostenstellen: readonly KostenstellenWahlwert[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  style?: CSSProperties;
  disabled?: boolean;
}) {
  const auswahl = kostenstellenAuswahl(kostenstellen, value, "kost1");
  if (auswahl.length === 0) return null;
  return (
    <Field label={label} style={style}>
      {(control) => (
        <select {...control} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Ohne Kostenstelle</option>
          {auswahl.map((k) => (
            <option key={k.id} value={k.id} disabled={Boolean(k.archivedAt)}>
              {k.code} {k.name}
              {k.archivedAt ? " (archiviert)" : ""}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** Kostenstellen eines DATEV-Felds: alle offenen, eine archivierte nur, solange sie gewählt ist */
function kostenstellenAuswahl(kostenstellen: readonly KostenstellenWahlwert[], value: string, dimension: KostenstellenWahlwert["dimension"]) {
  return kostenstellen.filter((k) => k.dimension === dimension && (!k.archivedAt || k.id === value));
}

/**
 * Einträge für eine Auswahl (Select) in einer Zeile, „Ohne Kostenstelle“ zuerst, wie in KostenstelleWahl; eine
 * archivierte ist gesperrt und sagt, was stattdessen geht
 */
export const kostenstellenEintraege = (
  kostenstellen: readonly KostenstellenWahlwert[],
  value: string,
  dimension: KostenstellenWahlwert["dimension"],
): SelectOption[] => [
  { value: "", label: "Ohne Kostenstelle" },
  ...kostenstellenAuswahl(kostenstellen, value, dimension).map((k) => ({
    value: k.id,
    label: `${k.code} ${k.name}`,
    ...(k.archivedAt ? { disabledReason: "Archiviert. Wähle eine andere oder aktiviere sie unter Einstellungen › Eigene Konten › Kostenstellen wieder." } : {}),
  })),
];
