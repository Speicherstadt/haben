import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { Select } from "../../../components/Select.tsx";
import { useAction } from "../../../lib/use-action.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import { setInvoiceProjectFn } from "../../../server/functions/projekte.ts";
import type { Detail } from "./-rechnung-daten.ts";

/**
 * Projekt einer festgeschriebenen Rechnung in den Angaben. Die Zuordnung gehört nicht zum Siegel und lässt sich ändern;
 * Storno und Korrektur zählen zum Projekt der Rechnung, die sie korrigieren, und zeigen es nur an.
 */
export function ProjektAngabe({ data }: { data: Detail }) {
  const { invoice, project } = data;
  const schreiben = useBereichAktiv("rechnungserstellung");
  const choices = (data.kontext.projekte ?? []).filter((p) => p.contactId === invoice.contactId);
  const [aendern, setAendern] = useState(false);
  const aenderbar = schreiben && invoice.kind === "rechnung" && choices.length > 0;
  if (!project && !aenderbar) return null;
  return (
    <>
      <dt>Projekt</dt>
      <dd>
        {aendern ? (
          <ProjektWahl invoiceId={invoice.id} current={project?.id ?? ""} choices={choices} onDone={() => setAendern(false)} />
        ) : (
          <>
            {project?.name ?? "–"}
            {invoice.kind !== "rechnung" && project && <span className="muted"> (von der korrigierten Rechnung)</span>}
            {aenderbar && (
              <>
                {" "}
                <button type="button" className="btn btn-sm" onClick={() => setAendern(true)} aria-label="Projekt der Rechnung ändern">
                  Ändern
                </button>
              </>
            )}
          </>
        )}
      </dd>
    </>
  );
}

function ProjektWahl({
  invoiceId,
  current,
  choices,
  onDone,
}: {
  invoiceId: string;
  current: string;
  choices: NonNullable<Detail["kontext"]["projekte"]>;
  onDone: () => void;
}) {
  const router = useRouter();
  const save = useServerFn(setInvoiceProjectFn);
  const { busy, notice, run } = useAction();
  const [projectId, setProjectId] = useState(current);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <NoticeBanner notice={notice} />
      <Field label="Projekt" hideLabel>
        {(control) => (
          <Select
            {...control}
            name="projectId"
            value={projectId}
            options={[{ value: "", label: "Kein Projekt" }, ...choices.map((p) => ({ value: p.id, label: p.archived ? `${p.name} (archiviert)` : p.name }))]}
            onChange={setProjectId}
          />
        )}
      </Field>
      <div className="actions">
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onDone}>
          Abbrechen
        </button>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await save({ data: { invoiceId, projectId: projectId || null } });
              await router.invalidate();
              onDone();
            })
          }
        >
          Speichern
        </button>
      </div>
    </div>
  );
}
