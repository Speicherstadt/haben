import { formatEuro } from "@haben/core";
import { useState } from "react";
import { Field } from "../../components/Field.tsx";
import { useGbrPartnerFeld } from "../../components/GbrPartnerSelect.tsx";
import { formatDate } from "../../lib/format.ts";
import type { Data, Detail } from "./-bank-daten.ts";

type Gegenbuchung = Detail["freieGegenbuchungen"][number];

const zeile = (g: Gegenbuchung) =>
  [`${formatDate(g.bookingDate)} · ${g.kontoName}`, g.counterpartyName, `${g.amount > 0 ? "+" : "−"}${formatEuro(Math.abs(g.amount))}`, g.purpose]
    .filter(Boolean)
    .join(" · ");

/**
 * Geldtransit mit selbst gewählter Gegenbuchung (#2094): Gibt es keinen Vorschlag, etwa weil ein Konto „Anderer
 * Zahlungsdienstleister“ kein Muster für die Gegenpartei hat, wählt die Person den Umsatz auf dem anderen Konto. Haben
 * prüft dann nur Betrag, fünf Tage und „ganz offen“ (freieGegenbuchungFehler). `key` ist der Umsatz, damit die Wahl mit ihm wechselt.
 */
export function FreieGegenbuchungKarte({
  kandidaten,
  partners,
  eigenPrivat,
  busy,
  onBuchen,
}: {
  kandidaten: Gegenbuchung[];
  /** Gesellschafter der GbR, wenn eine Seite ein Privatkonto ist; sonst null */
  partners: Data["gbrPartners"];
  /** Der Umsatz selbst liegt auf einem Privatkonto */
  eigenPrivat: boolean;
  busy: boolean;
  onBuchen: (gegenbuchungId: string, partnerNumber?: number) => void;
}) {
  const [gewaehlt, setGewaehlt] = useState("");
  const kandidat = kandidaten.find((k) => k.id === gewaehlt);
  const partner = useGbrPartnerFeld(partners && (eigenPrivat || kandidat?.privat) ? partners : null, { feldregeln: true });
  return (
    <form
      ref={partner.form}
      noValidate
      className="stack"
      style={{ gap: 12 }}
      onSubmit={(event) => {
        event.preventDefault();
        if (partner.check() && kandidat) onBuchen(kandidat.id, partner.partnerNumber);
      }}
    >
      <div className="section-label">Geldtransit mit eigenem Konto</div>
      <Field
        label="Gegenbuchung auf einem anderen Konto"
        hint="Du wählst die Gegenbuchung selbst. Haben prüft Betrag, höchstens fünf Tage Abstand und dass beide Umsätze noch ganz offen sind."
      >
        {(control) => (
          <select {...control} required value={gewaehlt} onChange={(e) => setGewaehlt(e.target.value)}>
            <option value="">Bitte wählen</option>
            {kandidaten.map((g) => (
              <option key={g.id} value={g.id}>
                {zeile(g)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {partner.feld}
      <button type="submit" className="btn" disabled={busy}>
        Beide Seiten als Geldtransit buchen
      </button>
    </form>
  );
}
