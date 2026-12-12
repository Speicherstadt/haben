import { BELEG_PLATZHALTER } from "@haben/core";
import { type ReactNode, useId, useState } from "react";
import type { PlaceholderGroup } from "../lib/placeholders.ts";
import { AddButton } from "./AddButton.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { TextBlockField, type TextBlockOption } from "./TextBlockField.tsx";

/**
 * Kopftext über den Positionen oder Fußtext unter den Summen (DESIGN.md, Beleg-Editoren). Ohne Text ein leiser Knopf, bis er
 * gebraucht wird; was einen Wert hat oder einmal geöffnet wurde, bleibt als Feld stehen. Für Rechnung, Angebot,
 * Auftragsbestätigung und Serie gleich.
 */
export function BelegText(props: {
  art: "kopf" | "fuss";
  offen: boolean;
  onOeffnen: () => void;
  value: string;
  onChange: (value: string) => void;
  blocks: TextBlockOption[];
  contactId: string | null;
  /** Hinweis am Feld, etwa welche Platzhalter gelten */
  hint?: string;
  /** Platzhalter wie {nummer}, die der Beleg ersetzt: Knopf am Feldnamen und Liste nach „{“ (PlaceholderField) */
  placeholders?: readonly PlaceholderGroup[];
  /** Was die Ersetzung darüber hinaus kennt (PlaceholderField) */
  known?: readonly string[];
}) {
  const { art, offen, onOeffnen, value, onChange, blocks, contactId, hint, placeholders, known } = props;
  const name = art === "kopf" ? "Kopftext" : "Fußtext";
  if (!offen) {
    return (
      <AddButton flush onClick={onOeffnen}>
        {`${name} hinzufügen`}
      </AddButton>
    );
  }
  return (
    <TextBlockField
      label={art === "kopf" ? "Kopftext über den Positionen" : "Fußtext unter den Summen"}
      kind={art}
      hint={hint}
      value={value}
      onChange={onChange}
      blocks={blocks}
      contactId={contactId}
      placeholders={placeholders}
      known={known}
    />
  );
}

/** Platzhalter des Belegs wie `{nummer}`, für die Liste unter Kopf- und Fußtext */
export const BELEG_PLATZHALTER_LISTE = Object.entries(BELEG_PLATZHALTER).map(([key, label]) => [`{${key}}`, label] as const);

/** Am Feld selbst, damit Screenreader ihn mit Kopf- und Fußtext vorlesen; die Liste steht unter den Positionen */
export const PLATZHALTER_HINWEIS = "Platzhalter wie {nummer} oder {betrag} setzt Haben in der Vorschau und beim Festschreiben ein.";

/** Eingeklappte Liste der Platzhalter unter Kopf- und Fußtext (Serie und Auftragsbestätigung, bis Platzhalter am Feld nachziehen) */
export function PlatzhalterListe(props: { titel: string; eintraege: readonly (readonly [string, string])[]; children?: ReactNode }) {
  const { titel, eintraege, children } = props;
  const id = useId();
  const [offen, setOffen] = useState(false);
  return (
    <EinklappAbschnitt id={id} titel={titel} offen={offen} onOffen={setOffen}>
      <dl className="platzhalter-liste">
        {eintraege.map(([code, label]) => (
          <div key={code}>
            <dt>
              <code>{code}</code>
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
      {children && <p className="small muted">{children}</p>}
    </EinklappAbschnitt>
  );
}
