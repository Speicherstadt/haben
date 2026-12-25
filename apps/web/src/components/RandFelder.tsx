import { belegeMitRandspalte, LAYOUT_RAENDER, type LayoutDocumentType, type LetterheadDesign, type LetterheadDesignInput, raenderFehler } from "@haben/core";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { Field } from "./Field.tsx";
import { layoutHint, LayoutHintText, layoutHintId, type LayoutHints } from "./LayoutHint.tsx";

type RandSeite = "links" | "rechts";

const FELDER = [
  { seite: "links", key: "backgroundMarginLeft", label: "Rand links (mm)" },
  { seite: "rechts", key: "backgroundMarginRight", label: "Rand rechts (mm)" },
] as const;

/** Ohne Briefpapier gilt alles wieder wie im Layout; ein neues soll weder Fuß noch Ränder unbemerkt ändern */
export const OHNE_BRIEFPAPIER = { footerHidden: false, backgroundMarginLeft: null, backgroundMarginRight: null } satisfies LetterheadDesignInput;

/** Prüfung der Ränder beim Speichern; `form` gehört an das Element um die Felder */
export const useRaenderPruefung = (design: LetterheadDesign) => useSubmitCheck<RandSeite>(raenderFehler(design));

const BELEGE: Record<LayoutDocumentType, string> = {
  rechnung: "Rechnungen",
  angebot: "Angebote",
  auftragsbestaetigung: "Auftragsbestätigungen",
  lieferschein: "Lieferscheine",
  mahnung: "Mahnungen",
};

/** Belegarten, deren Layout die Angaben in eine Randspalte setzt: Dort wirken eigene Ränder nicht */
function randspaltenHinweis(design: LetterheadDesign, nur: LayoutDocumentType | undefined): string | null {
  const arten = belegeMitRandspalte(design).filter((art) => nur === undefined || art === nur);
  if (arten.length === 0) return null;
  const wo = new Intl.ListFormat("de").format(arten.map((art) => BELEGE[art]));
  return `Wirkt nicht auf ${wo}: Dort steht der Fuß in der Randspalte. Wähle im Layout beim Fuß „Unten“.`;
}

/** Rand links und rechts neben dem Briefpapier (#665): in der Karte „Briefpapier“ und neben der Vorschau */
export function RandFelder({
  design,
  onChange,
  error,
  hints,
  disabled = false,
  art,
}: {
  design: LetterheadDesign;
  onChange: (input: LetterheadDesignInput) => void;
  error: (seite: RandSeite) => string | undefined;
  hints?: LayoutHints | undefined;
  /** Ohne Briefpapier gibt es nichts, neben dem der Inhalt stehen müsste */
  disabled?: boolean;
  /** Belegart der Vorschau; ohne sie nennt der Hinweis alle Belegarten */
  art?: LayoutDocumentType;
}) {
  const hint = layoutHint(hints, "backgroundMargins");
  const randspalte = randspaltenHinweis(design, art);
  return (
    <div className="rand-felder">
      <div className="rand-felder-paar">
        {FELDER.map(({ seite, key, label }) => (
          <Field
            key={key}
            label={label}
            hint={`Leer gelten ${LAYOUT_RAENDER[seite]} mm`}
            error={error(seite)}
            describedBy={layoutHintId("backgroundMargins", hint)}
          >
            {(control) => (
              <input
                {...control}
                inputMode="numeric"
                autoComplete="off"
                value={design[key] ?? ""}
                disabled={disabled || hint?.aus}
                onChange={(event) => {
                  const ziffern = event.target.value.replace(/\D/g, "").slice(0, 3);
                  onChange({ [key]: ziffern === "" ? null : Number(ziffern) });
                }}
              />
            )}
          </Field>
        ))}
      </div>
      <p className="small muted">
        Abstand des Inhalts vom Blattrand, damit er neben einen bedruckten Streifen passt. Das Anschriftfeld bleibt im Fenster des Umschlags.
      </p>
      {randspalte && !disabled && (
        <p className="field-hint" role="status">
          {randspalte}
        </p>
      )}
      <LayoutHintText option="backgroundMargins" hint={hint} />
    </div>
  );
}
