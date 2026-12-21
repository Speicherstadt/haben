import { BELEGTEXT_VORLAGEN, type BelegtextSlug, type BelegtextSprache } from "@haben/dokumente/belegtexte";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { resetBelegtextSetting, saveBelegtext } from "../server/functions/company.ts";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { ScrollTable } from "./ScrollTable.tsx";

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
      <ScrollTable className="report-table" aria-label="Anpassbare Belegtexte">
        <thead>
          <tr>
            <th scope="col">Bezeichnung</th>
            <th scope="col">Slug</th>
            <th scope="col">Standard (DE)</th>
            <th scope="col">Verwendet (DE)</th>
            <th scope="col">Standard (EN)</th>
            <th scope="col">Verwendet (EN)</th>
            <th scope="col">Bearbeiten</th>
          </tr>
        </thead>
        <tbody>
          {BELEGTEXT_VORLAGEN.map((eintrag) => (
            <tr key={eintrag.slug}>
              <th scope="row">{eintrag.label}</th>
              <td>
                <code>{eintrag.slug}</code>
              </td>
              {SPRACHEN.flatMap(({ id }) => [
                <td key={`${id}:standard`}>{eintrag.standard[id]}</td>,
                <td key={`${id}:verwendet`}>{texte[eintrag.slug]?.[id] ?? <span className="muted">Standardtext</span>}</td>,
              ])}
              <td>
                <button type="button" className="btn btn-sm" onClick={() => setOffen(eintrag.slug)}>
                  Text bearbeiten
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      {vorlage && (
        <FormDialog open title={vorlage.label} onClose={() => setOffen(null)}>
          <p className="small muted">
            Gültige Platzhalter für <code>{vorlage.slug}</code>:
          </p>
          <p className="small">
            {vorlage.platzhalter.length ? vorlage.platzhalter.map((name) => <code key={name}>{`{${name}} `}</code>) : "Dieser Text hat keine Platzhalter."}
          </p>
          {SPRACHEN.map(({ id, label }) => (
            <BelegtextSpracheFeld
              key={`${vorlage.slug}:${id}`}
              slug={vorlage.slug}
              sprache={id}
              label={label}
              standard={vorlage.standard[id]}
              wert={texte[vorlage.slug]?.[id]}
            />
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
