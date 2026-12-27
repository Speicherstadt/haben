import type { GruendungEingabe } from "../lib/gruendung.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";

/** Nach „Ich fange neu an“ in einer GmbH oder UG ohne Buchung (#4172): Stammkapital und Gründungstag; leer überspringt die Buchung */
export function GruendungFrage({
  eingabe,
  setzen,
  rechtsform,
  heute,
  error,
}: {
  eingabe: GruendungEingabe;
  setzen: (eingabe: GruendungEingabe) => void;
  rechtsform: "gmbh" | "ug";
  heute: string;
  error: (feld: keyof GruendungEingabe) => string | undefined;
}) {
  return (
    <>
      <Field
        label="Stammkapital (€)"
        hint={`Haben bucht es nach einer Rückfrage und schlägt später die Einzahlung in der Bank vor. Leer, wenn du es nicht jetzt buchen willst${rechtsform === "gmbh" ? " oder Sachen statt Geld eingebracht werden" : ""}.`}
        error={error("stammkapital")}
      >
        {(control) => (
          <input
            {...control}
            inputMode="decimal"
            value={eingabe.stammkapital}
            placeholder={rechtsform === "gmbh" ? "25.000,00" : "1.000,00"}
            onChange={(e) => setzen({ ...eingabe, stammkapital: e.target.value })}
          />
        )}
      </Field>
      {rechtsform === "gmbh" && (
        <Field
          label="Davon sofort einzuzahlen (€)"
          hint="Leer, wenn alles. Was die Gesellschafter erst später einzahlen müssen, zieht die Bilanz vom Stammkapital ab (§ 272 Abs. 1 HGB)."
          error={error("eingefordert")}
        >
          {(control) => (
            <input {...control} inputMode="decimal" value={eingabe.eingefordert} onChange={(e) => setzen({ ...eingabe, eingefordert: e.target.value })} />
          )}
        </Field>
      )}
      <Field
        label="Gründungstag"
        hint="Meist der Tag beim Notar. Zu ihm bucht Haben das Stammkapital und erstellt die Eröffnungsbilanz; er wird das Gründungsdatum der Firmendaten, das auch für Kleinunternehmergrenze und Voranmeldung zählt."
        error={error("tag")}
      >
        {(control) => <DatumFeld {...control} value={eingabe.tag} max={heute} onChange={(tag) => setzen({ ...eingabe, tag })} />}
      </Field>
    </>
  );
}
