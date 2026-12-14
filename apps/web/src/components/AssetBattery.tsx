import type { Cents } from "@haben/core";
import { Field } from "./Field.tsx";
import type { AssetErrorKey, AssetState } from "./asset-form-lesen.ts";

/** Batterie für den Abschlag (#3132), nur wo er gilt (`batteryOffered`) */
export type BatteryView = { offered: boolean; deduction: Cents | null; firstRegistration: string };

/**
 * Batteriefelder nur, wo der Abschlag gilt; bei gesperrter (gebuchter) Privatnutzung nur mit gespeicherter Kapazität:
 * Leer und gesperrt verspräche das Feld einen Abschlag, der sich nicht mehr eintragen lässt (DESIGN.md, Sprache und
 * Umfang, Regel 2). Die Vorschau sagt dann „ohne Batterieabschlag“.
 */
export function batteryShown(battery: BatteryView, locked: boolean, capacity: string): boolean {
  return battery.offered && (!locked || capacity.trim() !== "");
}

type BatteryProps = {
  v: AssetState;
  set: (patch: Partial<AssetState>) => void;
  error: (key: AssetErrorKey) => string | undefined;
  firstRegistration: string;
};

/** Kapazität und Erstzulassung für den Batterieabschlag (BMF vom 05.11.2021, Rdnr. 7, 9 und 10) */
export function AssetBattery({ v, set, firstRegistration, error }: BatteryProps) {
  return (
    <>
      <Field
        label="Batteriekapazität (kWh)"
        hint={
          "Mindert den Listenpreis für die Entnahme. Steht in Feld\u00a022 der Zulassungsbescheinigung Teil\u00a01; leer lassen, wenn der Listenpreis die Batterie nicht enthält, etwa bei gemieteter Batterie."
        }
        // Eigene Zeile: Im dreispaltigen Raster stünde sonst das Kästchen zur Umsatzsteuer (alignSelf end) neben den Feldern und unter ihren Eingaben
        style={{ gridColumnStart: 1 }}
        error={error("batteryCapacity")}
      >
        {(control) => <input {...control} inputMode="decimal" value={v.batteryCapacity} onChange={(e) => set({ batteryCapacity: e.target.value })} />}
      </Field>
      <Field
        label="Jahr der Erstzulassung"
        hint="Bestimmt den Abschlag je kWh: beim Neuwagen das Jahr der Anschaffung (vorbelegt), beim Gebrauchtwagen das der Erstzulassung."
        error={error("firstRegistration")}
      >
        {(control) => (
          <input
            {...control}
            inputMode="numeric"
            value={firstRegistration}
            onChange={(e) => set({ firstRegistration: e.target.value, firstRegistrationTouched: true })}
          />
        )}
      </Field>
    </>
  );
}
