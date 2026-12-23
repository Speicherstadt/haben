import { germanDay, kalenderjahr } from "@haben/core";
import { useState } from "react";
import type { loadCompany } from "../../server/modules/stammdaten/index.ts";
import { Field } from "../Field.tsx";
import { MonthPicker } from "../MonthPicker.tsx";

type Firma = Pick<Awaited<ReturnType<typeof loadCompany>>, "ersteVoranmeldung" | "ersteJahreserklaerung">;

const OHNE = "Ab der ersten Buchung";

/** Jahre zur Auswahl: das nächste bis zehn zurück, dazu das gespeicherte */
export function erklaerungsjahre(heute: number, gespeichert: number | null): number[] {
  const jahre = Array.from({ length: 12 }, (_, i) => heute + 1 - i);
  return gespeichert === null || jahre.includes(gespeichert) ? jahre : [...jahre, gespeichert].sort((a, b) => b - a);
}

/** Ab wann Haben meldet (#3662): Was davor lag, hat jemand anderes abgegeben, etwa vor dem Umzug das Steuerbüro. Beides freiwillig */
export function ErsteMeldungen({ company }: { company: Firma }) {
  const [voranmeldung, setVoranmeldung] = useState(company.ersteVoranmeldung ?? "");
  const jahr = kalenderjahr(germanDay());
  return (
    // Sprungziel des Hinweises auf der Seite Fristen
    <div className="form-row cols-2" id="company-erste-meldungen">
      <Field label="Erste Voranmeldung aus Haben" hint="Nach einem Umzug: Frühere hat jemand anderes abgegeben, sie stehen nicht in den Fristen.">
        {(control) => (
          <MonthPicker
            {...control}
            name="ersteVoranmeldung"
            value={voranmeldung}
            onChange={setVoranmeldung}
            min="2000-01"
            max={`${jahr + 1}-12`}
            placeholder={OHNE}
            leeren={OHNE}
          />
        )}
      </Field>
      <Field label="Erste Jahreserklärung aus Haben" hint="Das Jahr, für das du die Erklärungen selbst abgibst, nicht das Jahr der Abgabe.">
        {(control) => (
          <select {...control} name="ersteJahreserklaerung" defaultValue={company.ersteJahreserklaerung ?? ""}>
            <option value="">{OHNE}</option>
            {erklaerungsjahre(jahr, company.ersteJahreserklaerung).map((j) => (
              <option key={j} value={j}>
                {j}
              </option>
            ))}
          </select>
        )}
      </Field>
    </div>
  );
}
