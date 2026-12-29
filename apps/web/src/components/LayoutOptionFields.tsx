import { type LetterheadDesign, optionenZurWahl } from "@haben/core";
import type { WaehlbaresLayout } from "../lib/eigenes-layout.ts";
import { FieldGroup } from "./FieldGroup.tsx";
import { Segmented } from "./Segmented.tsx";

/**
 * Optionen eines Layouts, aus dem Katalog (layout-katalog.ts) oder aus der Angabe eines eigenen (#1472), etwa wo der Fuß steht. Ein Wert, den eine frühere Option
 * ausschließt, ist ausgegraut; das Blatt setzt dann den ersten erlaubten, und der ist gedrückt.
 */
export function LayoutOptionFields({
  layout,
  design,
  onChange,
  disabled,
}: {
  layout: WaehlbaresLayout;
  design: LetterheadDesign;
  /** Die Wahl für dieses Layout, aufgelöst; die anderer Layouts bleibt */
  onChange: (layoutOptions: LetterheadDesign["layoutOptions"]) => void;
  disabled?: boolean;
}) {
  const gewaehlt = design.layoutOptions[layout.id] ?? {};
  const optionen = optionenZurWahl(layout, gewaehlt);
  return (
    <>
      {optionen.map((option) => (
        <FieldGroup key={option.id} label={option.name}>
          <Segmented
            label={`${option.name} (${layout.name})`}
            options={option.werte.map((wert) => ({ value: wert.id, label: wert.name, name: wert.name }))}
            value={option.wert}
            disabled={disabled}
            disabledValues={option.werte.filter((wert) => !wert.erlaubt).map((wert) => wert.id)}
            // Die Wahl, nicht das Aufgelöste: Ein gesperrter Wert bleibt gespeichert und gilt wieder, sobald die Sperre fällt
            onChange={(wert) => onChange({ ...design.layoutOptions, [layout.id]: { ...gewaehlt, [option.id]: wert } })}
          />
        </FieldGroup>
      ))}
    </>
  );
}
