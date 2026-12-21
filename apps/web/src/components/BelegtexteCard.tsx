import { BELEGTEXT_PLATZHALTER, BELEGTEXT_VORLAGEN, belegtextBeispiel, type BelegtextSlug, type BelegtextSprache } from "@haben/dokumente/belegtexte";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import type { PlaceholderGroup } from "../lib/placeholders.ts";
import { resetBelegtextSetting, saveBelegtext } from "../server/functions/company.ts";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { PlaceholderField } from "./PlaceholderField.tsx";

type Ueberschreibungen = Record<string, Partial<Record<BelegtextSprache, string>>>;
const SPRACHEN: { id: BelegtextSprache; label: string; kuerzel: string }[] = [
  { id: "de", label: "Deutsch", kuerzel: "DEU" },
  { id: "en", label: "Englisch", kuerzel: "ENG" },
];

const belegtextPlatzhalter: (namen: readonly string[]) => PlaceholderGroup[] = (namen) =>
  namen.length ? [{ label: "Belegtext", items: namen.map((key) => ({ key, label: BELEGTEXT_PLATZHALTER[key]?.label ?? key })) }] : [];

export function BelegtexteCard({ texte }: { texte: Ueberschreibungen }) {
  const [offen, setOffen] = useState<BelegtextSlug | null>(null);
  const vorlage = BELEGTEXT_VORLAGEN.find((eintrag) => eintrag.slug === offen);
  return (
    <section className="card" aria-labelledby="belegtexte-heading">
      <h2 id="belegtexte-heading">Belegtexte</h2>
      <p className="small muted">Ein Text wird nur gespeichert, wenn alle für seinen Slug aufgeführten Platzhalter mindestens einmal vorkommen.</p>
      {BELEGTEXT_VORLAGEN.map((eintrag) => (
        <section className="belegtext-eintrag" key={eintrag.slug} aria-labelledby={`belegtext-${eintrag.slug}`}>
          <header className="belegtext-kopf">
            <h3 id={`belegtext-${eintrag.slug}`}>{eintrag.label}</h3>
            <code className="belegtext-slug">{eintrag.slug}</code>
          </header>
          <div className="belegtext-sprachen">
            {SPRACHEN.map(({ id, kuerzel }) => (
              <div className="belegtext-sprache" key={id}>
                <span className="small muted">{kuerzel}</span>
                <span className="belegtext-vorschau">{texte[eintrag.slug]?.[id] ?? eintrag.standard[id]}</span>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-sm belegtext-bearbeiten" onClick={() => setOffen(eintrag.slug)}>
            Text bearbeiten
          </button>
        </section>
      ))}
      {vorlage && (
        <FormDialog open title={vorlage.label} onClose={() => setOffen(null)}>
          <BelegtextDialog vorlage={vorlage} texte={texte[vorlage.slug]} onClose={() => setOffen(null)} />
        </FormDialog>
      )}
    </section>
  );
}

function BelegtextDialog({
  vorlage,
  texte,
  onClose,
}: {
  vorlage: (typeof BELEGTEXT_VORLAGEN)[number];
  texte?: Partial<Record<BelegtextSprache, string>>;
  onClose: () => void;
}) {
  const router = useRouter();
  const speichern = useServerFn(saveBelegtext);
  const zuruecksetzen = useServerFn(resetBelegtextSetting);
  const { busy, notice, run } = useAction();
  const [werte, setWerte] = useState<Record<BelegtextSprache, string>>({ de: texte?.de ?? "", en: texte?.en ?? "" });
  const platzhalter = belegtextPlatzhalter(vorlage.platzhalter);
  const speichernUndSchliessen = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      for (const { id } of SPRACHEN) {
        const text = werte[id];
        if (!text.trim()) {
          if (texte?.[id] !== undefined) await zuruecksetzen({ data: { slug: vorlage.slug, sprache: id } });
          continue;
        }
        await speichern({ data: { slug: vorlage.slug, sprache: id, text } });
      }
      await router.invalidate();
      onClose();
    }, "Belegtexte gespeichert.");
  };
  return (
    <form noValidate onSubmit={speichernUndSchliessen}>
      <p className="small muted">
        Slug: <code>{vorlage.slug}</code>
      </p>
      <div className="belegtext-platzhalterhinweis">
        <p className="small muted">
          {vorlage.platzhalter.length
            ? "Für diesen Belegtext sind folgende Platzhalter verpflichtend:"
            : "Für diesen Belegtext sind keine Platzhalter erforderlich."}
        </p>
        {vorlage.platzhalter.length > 0 && (
          <p className="small">
            {vorlage.platzhalter.map((name) => (
              <code key={name}>{`{${name}} `}</code>
            ))}
          </p>
        )}
      </div>
      {SPRACHEN.map(({ id, label }) => (
        <BelegtextSpracheFeld
          key={`${vorlage.slug}:${id}`}
          label={label}
          standard={vorlage.standard[id]}
          text={werte[id]}
          onChange={(text) => setWerte((aktuell) => ({ ...aktuell, [id]: text }))}
          platzhalter={platzhalter}
          beispiel={belegtextBeispiel(werte[id] || vorlage.standard[id], id)}
        />
      ))}
      <NoticeBanner notice={notice} />
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Speichern und schließen
        </button>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}

function BelegtextSpracheFeld({
  label,
  standard,
  text,
  onChange,
  platzhalter,
  beispiel,
}: {
  label: string;
  standard: string;
  text: string;
  onChange: (text: string) => void;
  platzhalter: PlaceholderGroup[];
  beispiel: string;
}) {
  return (
    <section className="belegtext-sprache-editor" aria-label={label}>
      <PlaceholderField
        label={label}
        placeholders={platzhalter}
        value={text}
        hint={
          <>
            Beispiel: <span className="mono">{beispiel}</span>
          </>
        }
      >
        {(control) => <textarea {...control} rows={3} value={text} maxLength={300} placeholder={standard} onChange={(event) => onChange(event.target.value)} />}
      </PlaceholderField>
    </section>
  );
}
