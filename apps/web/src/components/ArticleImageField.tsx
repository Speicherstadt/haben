import { useRef, useState } from "react";
import { artikelbildAusDatei, artikelbildUrl } from "../lib/artikelbild.ts";
import { errorMessage } from "../lib/format.ts";
import { Field } from "./Field.tsx";
import { FilePicker } from "./FilePicker.tsx";

/** Was mit dem Bild beim Speichern geschieht: `neu` ist die `data:`-Adresse des verkleinerten Bilds, null = löschen, undefined = bleibt */
export interface ArticleImageDraft {
  neu?: string | null;
  /** Hält das Speichern auf: Das Bild wird noch verkleinert oder ließ sich nicht lesen */
  fehler: string | null;
}

/** Inhalt für saveArticle, Base64 ohne das Präfix der `data:`-Adresse */
export const imageInput = ({ neu }: ArticleImageDraft) => (neu ? neu.slice(neu.indexOf(",") + 1) : neu);

/** Bild des Artikels für Angebote (#3342): wählen, ansehen, entfernen; gespeichert wird es mit dem Formular */
export function ArticleImageField({
  sha256,
  draft,
  onChange,
  error,
}: {
  sha256: string | null;
  draft: ArticleImageDraft;
  onChange: (draft: ArticleImageDraft) => void;
  /** Fehler nach dem Druck auf Speichern */
  error: string | undefined;
}) {
  const eingabe = useRef<HTMLInputElement>(null);
  // Ein neuer Schlüssel leert die Dateiauswahl samt Namen; die Nummer sagt auch, ob ein langsames Verkleinern noch zählt
  const [auswahl, setAuswahl] = useState(0);
  const laufend = useRef(0);
  const [unlesbar, setUnlesbar] = useState<string>();
  const url = draft.neu ?? (draft.neu === undefined && sha256 ? artikelbildUrl(sha256) : null);

  async function waehlen(datei: File | undefined) {
    laufend.current += 1;
    const lauf = laufend.current;
    setUnlesbar(undefined);
    if (!datei) return onChange({ fehler: null });
    onChange({ fehler: "Das Bild wird noch verkleinert, gleich noch einmal speichern." });
    const fertig = await artikelbildAusDatei(datei).then(
      (neu) => ({ neu, fehler: null }),
      (e: unknown) => ({ fehler: errorMessage(e) }),
    );
    if (lauf !== laufend.current) return;
    if (fertig.fehler) setUnlesbar(fertig.fehler);
    onChange(fertig);
  }

  function entfernen() {
    laufend.current += 1;
    setUnlesbar(undefined);
    setAuswahl((n) => n + 1);
    onChange({ ...(sha256 ? { neu: null } : {}), fehler: null });
    // Der Knopf verschwindet mit dem Bild
    requestAnimationFrame(() => eingabe.current?.focus());
  }

  return (
    <Field
      label="Bild für Angebote (optional)"
      hint="PNG oder JPEG, Haben verkleinert es. Im Angebot steht es unter der Bezeichnung, auf Rechnungen nicht."
      error={unlesbar ?? error}
      announceError
      style={{ gridColumn: "1 / -1" }}
    >
      {(control) => (
        <div className="artikelbild-feld">
          {url && <img className="artikelbild" src={url} alt="Bild des Artikels" />}
          <FilePicker key={auswahl} {...control} inputRef={eingabe} accept="image/png,image/jpeg" onChange={(event) => void waehlen(event.target.files?.[0])} />
          {url && (
            <button type="button" className="btn btn-sm" onClick={entfernen}>
              Bild entfernen
            </button>
          )}
        </div>
      )}
    </Field>
  );
}
