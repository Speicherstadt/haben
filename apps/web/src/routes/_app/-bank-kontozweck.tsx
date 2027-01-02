import type { AccountPurpose } from "@haben/core";
import { Field } from "../../components/Field.tsx";

type Zweckwahl<Zweck extends AccountPurpose> = {
  wert: Zweck;
  purposes: readonly { value: string; label: string }[];
  onChange: (purpose: Zweck) => void;
};

/** Zweck eines Kontos bei einem Zahlungsdienstleister (#2864): betrieblich oder Privatkonto, fest ab der ersten Buchung */
export function ZweckBeimAnbieterFeld({
  fest = false,
  ...wahl
}: {
  wert: AccountPurpose;
  onChange: (purpose: "zahlungsdienstleister" | "privat") => void;
  fest?: boolean;
}) {
  return (
    <ZweckFeld
      wert={wahl.wert === "privat" ? "privat" : "zahlungsdienstleister"}
      onChange={wahl.onChange}
      purposes={[
        { value: "zahlungsdienstleister", label: "Zahlungsdienstleister" },
        { value: "privat", label: "Privatkonto" },
      ]}
      fest={fest}
      hint={
        fest
          ? "Fest, weil schon einmal ein Umsatz des Kontos zugeordnet war oder es einen Anfangsbestand hat."
          : "Nutzt du das Konto auch privat, wähle Privatkonto. Haben führt dann kein Guthaben und bucht nichts von selbst. Ab der ersten Zuordnung oder mit Anfangsbestand steht der Zweck fest."
      }
    />
  );
}

/** Zweck eines Bankkontos */
export function ZweckFeld<Zweck extends AccountPurpose>({
  wert,
  purposes,
  onChange,
  fest = false,
  hint,
}: Zweckwahl<Zweck> & { fest?: boolean; hint?: string }) {
  return (
    <Field label="Zweck" hint={hint}>
      {(control) => (
        <select {...control} value={wert} disabled={fest} onChange={(e) => onChange(e.target.value as typeof wert)}>
          {purposes.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
