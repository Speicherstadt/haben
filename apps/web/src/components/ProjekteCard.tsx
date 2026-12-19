import { formatDecimal, formatEuro, parseEuro, amountError, type Cents } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { nachPruefung } from "../lib/felder-pruefen.ts";
import { formatDate } from "../lib/format.ts";
import { projektStatus } from "../lib/projektbudget.ts";
import { useAction } from "../lib/use-action.ts";
import { archiveProjectFn, createProjectFn, deleteProjectFn, updateProjectFn } from "../server/functions/projekte.ts";
import type { ProjectWithBudget } from "../server/modules/projekte/index.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Status } from "./Status.tsx";

/**
 * Projekte eines Kunden mit Budget (netto) und Ende. Im Rechnungseditor wählbar; festgeschriebene Rechnungen verbrauchen das
 * Budget, Storno und Korrektur geben es zurück. Ein Projekt mit Rechnungen lässt sich nur archivieren.
 */
export function ProjekteCard({ contactId, projects }: { contactId: string; projects: ProjectWithBudget[] }) {
  const router = useRouter();
  const create = useServerFn(createProjectFn);
  const update = useServerFn(updateProjectFn);
  const archive = useServerFn(archiveProjectFn);
  const remove = useServerFn(deleteProjectFn);
  const { busy, notice, run } = useAction();
  /** Neu anlegen oder ein Projekt ändern; null = Formular zu */
  const [editing, setEditing] = useState<ProjectWithBudget | "neu" | null>(null);
  const [deleting, setDeleting] = useState<ProjectWithBudget | null>(null);
  const [budgetError, setBudgetError] = useState<string | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const budgetText = String(form.get("budget") ?? "").trim();
    const budgetCents = budgetText === "" ? null : parseEuro(budgetText);
    if (budgetText !== "" && (budgetCents === null || budgetCents < 0)) {
      setBudgetError(amountError("das Budget", 1_000_000, { optional: true }));
      return;
    }
    setBudgetError(null);
    const input = { name: String(form.get("name") ?? ""), budgetCents, endsOn: String(form.get("endsOn") ?? "") || null };
    const target = editing;
    void run(
      async () => {
        if (target && target !== "neu") await update({ data: { id: target.id, ...input } });
        else await create({ data: { contactId, ...input } });
        await router.invalidate();
        setEditing(null);
      },
      target === "neu" ? "Projekt angelegt." : "Projekt gespeichert.",
    );
  }

  function toggleArchived(project: ProjectWithBudget) {
    void run(async () => {
      await archive({ data: { id: project.id, archived: !project.archived } });
      await router.invalidate();
    });
  }

  function deleteNow(project: ProjectWithBudget) {
    setDeleting(null);
    void run(async () => {
      await remove({ data: { id: project.id } });
      await router.invalidate();
    }, "Projekt gelöscht.");
  }

  return (
    <section className="card" aria-labelledby="projekte-heading">
      <h2 id="projekte-heading">Projekte</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Budget und Ende je Projekt. In der Rechnung wählbar: Festgeschriebene Rechnungen verbrauchen das Budget netto, Storno und Korrektur geben es zurück.
        Überschreitet eine Rechnung Budget oder Ende, fragt Haben beim Festschreiben nach.
      </p>
      <NoticeBanner notice={notice} />
      {projects.map((project) => (
        <ProjektZeile
          key={project.id}
          project={project}
          busy={busy}
          onEdit={() => setEditing(project)}
          onArchive={() => toggleArchived(project)}
          onDelete={() => setDeleting(project)}
        />
      ))}
      {projects.length === 0 && editing === null && (
        <p className="small muted" style={{ margin: 0 }}>
          Noch kein Projekt.
        </p>
      )}
      {editing === null && (
        <div className="actions">
          <button type="button" className="btn" onClick={() => setEditing("neu")}>
            Projekt anlegen
          </button>
        </div>
      )}
      {editing !== null && (
        <ProjektFormular
          editing={editing}
          busy={busy}
          budgetError={budgetError}
          onSubmit={onSubmit}
          onCancel={() => {
            setBudgetError(null);
            setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Projekt löschen?"
        confirmLabel="Projekt löschen"
        danger
        onConfirm={() => deleting && deleteNow(deleting)}
        onClose={() => setDeleting(null)}
      >
        <p>„{deleting?.name}“ wird endgültig entfernt. Ihm sind keine Rechnungen zugeordnet.</p>
      </ConfirmDialog>
    </section>
  );
}

/** Verbrauch und Rest in einer Zeile; was fehlt (kein Budget, kein Ende), steht nicht da */
export function projektZahlen(project: ProjectWithBudget): string {
  const teile: string[] = [];
  if (project.budgetCents !== null) teile.push(`Budget ${formatEuro(project.budgetCents)}`);
  teile.push(`abgerechnet ${formatEuro(project.used)}`);
  if (project.figures.rest !== null) teile.push(`Rest ${formatEuro(project.figures.rest)}`);
  if (project.planned !== 0) teile.push(`in Entwürfen ${formatEuro(project.planned)}`);
  if (project.endsOn) teile.push(`bis ${formatDate(project.endsOn)}`);
  return teile.join(" · ");
}

function ProjektZeile({
  project,
  busy,
  onEdit,
  onArchive,
  onDelete,
}: {
  project: ProjectWithBudget;
  busy: boolean;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const status = projektStatus(project);
  // Löschen nur ohne jede Rechnung, auch ohne Entwurf; sonst bleibt Archivieren
  const loeschbar = project.invoiceCount === 0 && project.used === 0 && project.planned === 0;
  return (
    <div className="history-row stack" style={{ alignItems: "stretch", gap: 4 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <strong>{project.name}</strong>
        <Status tone={status.tone}>{status.text}</Status>
      </div>
      <span className="small muted">{projektZahlen(project)}</span>
      <div className="actions" style={{ marginTop: 4 }}>
        {loeschbar && (
          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={onDelete} aria-label={`${project.name} löschen`}>
            Löschen
          </button>
        )}
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onEdit} aria-label={`${project.name} ändern`}>
          Ändern
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={onArchive}
          aria-label={`${project.name} ${project.archived ? "zurückholen" : "archivieren"}`}
        >
          {project.archived ? "Zurückholen" : "Archivieren"}
        </button>
      </div>
    </div>
  );
}

function ProjektFormular({
  editing,
  busy,
  budgetError,
  onSubmit,
  onCancel,
}: {
  editing: ProjectWithBudget | "neu";
  busy: boolean;
  budgetError: string | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const bisher = editing === "neu" ? null : editing;
  const budget = (cents: Cents | null) => (cents === null ? "" : formatDecimal(cents));
  return (
    <form noValidate key={bisher?.id ?? "neu"} className="stack" onSubmit={nachPruefung(onSubmit)} aria-label={bisher ? "Projekt ändern" : "Neues Projekt"}>
      <Field label="Name">{(control) => <input {...control} name="name" required maxLength={120} defaultValue={bisher?.name ?? ""} autoFocus />}</Field>
      <div className="form-row cols-2">
        <Field label="Budget netto (€, optional)" error={budgetError}>
          {(control) => <input {...control} name="budget" inputMode="decimal" placeholder="10.000,00" defaultValue={budget(bisher?.budgetCents ?? null)} />}
        </Field>
        <Field label="Ende (optional)" hint="Letzter Tag der Leistung.">
          {(control) => <DatumFeld {...control} name="endsOn" defaultValue={bisher?.endsOn ?? ""} />}
        </Field>
      </div>
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Speichern
        </button>
      </div>
    </form>
  );
}
