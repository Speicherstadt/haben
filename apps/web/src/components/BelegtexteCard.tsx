import { BELEGTEXT_VORLAGEN, type BelegtextSlug, type BelegtextSprache } from "@haben/dokumente";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { resetBelegtextSetting, saveBelegtext } from "../server/functions/company.ts";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Ueberschreibungen = Record<string, Partial<Record<BelegtextSprache, string>>>;
const SPRACHEN: { id: BelegtextSprache; label: string }[] = [
  { id: "de", label: "Deutsch" },
  { id: "en", label: "Englisch" },
];

export function BelegtexteCard({ texte }: { texte: Ueberschreibungen }) {
  const [offen, setOffen] = useState<BelegtextSlug | null>(null);
  const vorlage = BELEGTEXT_VORLAGEN.find((eintrag) => eintrag.slug === offen);
  return (
    <section className="card" aria-labelledby="belegtexte-heading">
      <h2 id="belegtexte-heading">Belegtexte</h2>
      <p className="small muted">Ein Text wird nur gespeichert, wenn alle für seinen Slug aufgeführten Platzhalter mindestens einmal vorkommen.</p>
      <div className="stack">
        {BELEGTEXT_VORLAGEN.map((eintrag) => (
          <article className="choice-group" key={eintrag.slug}>
            <h3>{eintrag.label}</h3>
            <p className="small muted" style={{ overflowWrap: "anywhere" }}>
              <code>{eintrag.slug}</code>
            </p>
            {SPRACHEN.map(({ id, label }) => (
              <p className="small" key={id}>
                <strong>{label}:</strong> {texte[eintrag.slug]?.[id] || eintrag.standard[id]}
                {texte[eintrag.slug]?.[id] && <span className="muted"> (eigener Text)</span>}
              </p>
            ))}
            <button type="button" className="btn btn-sm" onClick={() => setOffen(eintrag.slug)}>
              Text bearbeiten
            </button>
          </article>
        ))}
      </div>
      {vorlage && (
        <FormDialog open title={vorlage.label} onClose={() => setOffen(null)}>
          <p className="small muted">
            Gültige Platzhalter für <code>{vorlage.slug}</code>:
          </p>
          <p className="small">
            {vorlage.platzhalter.length ? vorlage.platzhalter.map((name) => <code key={name}>{`{${name}} `}</code>) : "Dieser Text hat keine Platzhalter."}
          </p>
          {SPRACHEN.map(({ id, label }) => (
            <BelegtextSpracheFeld key={id} slug={vorlage.slug} sprache={id} label={label} standard={vorlage.standard[id]} wert={texte[vorlage.slug]?.[id]} />
          ))}
          <div className="actions">
            <button type="button" className="btn" onClick={() => setOffen(null)}>
              Schließen
            </button>
          </div>
        </FormDialog>
      )}
    </section>
  );
}

function BelegtextSpracheFeld({
  slug,
  sprache,
  label,
  standard,
  wert,
}: {
  slug: BelegtextSlug;
  sprache: BelegtextSprache;
  label: string;
  standard: string;
  wert?: string;
}) {
  const router = useRouter();
  const speichern = useServerFn(saveBelegtext);
  const zuruecksetzen = useServerFn(resetBelegtextSetting);
  const { busy, notice, run } = useAction();
  const [text, setText] = useState(wert ?? standard);
  const speichernText = () =>
    void run(async () => {
      await speichern({ data: { slug, sprache, text } });
      await router.invalidate();
    }, `${label}: Text gespeichert.`);
  const standardWiederherstellen = () =>
    void run(async () => {
      await zuruecksetzen({ data: { slug, sprache } });
      await router.invalidate();
      setText(standard);
    }, `${label}: Standardtext wiederhergestellt.`);
  return (
    <fieldset className="choice-group">
      <legend>{label}</legend>
      <p className="small muted">Standard: {standard}</p>
      <Field label={`Eigener Text auf ${label}`}>
        {(control) => <textarea {...control} rows={3} value={text} maxLength={300} onChange={(event) => setText(event.target.value)} />}
      </Field>
      <NoticeBanner notice={notice} />
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={speichernText} disabled={busy}>
          Speichern
        </button>
        {wert !== undefined && (
          <button type="button" className="btn" onClick={standardWiederherstellen} disabled={busy}>
            Auf Standard zurücksetzen
          </button>
        )}
      </div>
    </fieldset>
  );
}
