import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { archiveCostCenterFn, createCostCenterFn, type getCostCenters, renameCostCenterFn } from "../server/functions/kostenstellen.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Select } from "./Select.tsx";

type CostCenter = Awaited<ReturnType<typeof getCostCenters>>[number];
type Action = Pick<ReturnType<typeof useAction>, "busy" | "run">;
const nameError = (name: string) => (!name.trim() ? "Name fehlt." : null);

/** Kennung wie im Server (kostenstellen.ts): bis 36 Zeichen aus Buchstaben, Ziffern, Unterstrichen und Leerzeichen */
function codeError(code: string): string | null {
  const kennung = code.trim();
  if (kennung === "") return "Kennung fehlt.";
  if (kennung.length > 36) return "Kennung darf höchstens 36 Zeichen lang sein.";
  return /^[A-Za-z0-9_][A-Za-z0-9_ ]*$/.test(kennung) ? null : "Kennung darf nur Buchstaben, Ziffern, Unterstriche und Leerzeichen enthalten.";
}

export function CostCentersCard({ costCenters }: { costCenters: CostCenter[] }) {
  const { busy, notice, run } = useAction();
  return (
    <section className="card stack" aria-labelledby="cost-centers-heading">
      <h2 id="cost-centers-heading" style={{ margin: 0 }}>
        Kostenstellen
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        Lege Kostenstellen getrennt für die DATEV-Felder KOST1 und KOST2 an. Eingangsbelege, Aufteilungszeilen und Anlagen verwenden KOST1. Das gewählte Feld
        und die Kennung bleiben nach dem Anlegen fest.
      </p>
      <NoticeBanner notice={notice} />
      <NewCostCenterForm busy={busy} run={run} />
      {costCenters.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Noch keine Kostenstellen.
        </p>
      ) : (
        <div role="group" aria-label="Kostenstellen der Firma">
          {costCenters.map((center) => (
            <CostCenterRow key={center.id} center={center} busy={busy} run={run} />
          ))}
        </div>
      )}
    </section>
  );
}

function NewCostCenterForm({ busy, run }: Action) {
  const create = useServerFn(createCostCenterFn);
  const router = useRouter();
  const [dimension, setDimension] = useState<CostCenter["dimension"]>("kost1");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const { form, check, error } = useSubmitCheck({
    code: codeError(code),
    name: nameError(name),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await create({ data: { dimension, code, name } });
      setCode("");
      setName("");
      await router.invalidate();
    }, `Kostenstelle „${code.trim()}“ angelegt.`);
  }

  return (
    <form ref={form} onSubmit={submit} className="stack" aria-label="Neue Kostenstelle" noValidate>
      <div className="form-row cols-3">
        <Field label="DATEV-Feld">
          {(control) => (
            <Select
              {...control}
              value={dimension}
              onChange={(value) => setDimension(value === "kost2" ? "kost2" : "kost1")}
              options={[
                { value: "kost1", label: "KOST1" },
                { value: "kost2", label: "KOST2" },
              ]}
              disabled={busy}
            />
          )}
        </Field>
        <Field label="Kennung" hint="Bis zu 36 Zeichen, etwa KFZ_A." error={error("code")}>
          {(control) => <input {...control} className="mono" value={code} maxLength={36} onChange={(e) => setCode(e.target.value)} required />}
        </Field>
        <Field label="Name" error={error("name")}>
          {(control) => <input {...control} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />}
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Kostenstelle anlegen
        </button>
      </div>
    </form>
  );
}

function CostCenterRow({ center, busy, run }: { center: CostCenter } & Action) {
  const router = useRouter();
  const rename = useServerFn(renameCostCenterFn);
  const archive = useServerFn(archiveCostCenterFn);
  const [editing, setEditing] = useState<string | null>(null);
  const { form, check, error } = useSubmitCheck({ name: nameError(editing ?? "") });
  const archived = center.archivedAt !== null;
  const kennung = `${center.dimension.toUpperCase()} ${center.code}`;

  function saveName(event: FormEvent) {
    event.preventDefault();
    if (editing === null || !check()) return;
    void run(async () => {
      await rename({ data: { id: center.id, name: editing } });
      setEditing(null);
      await router.invalidate();
    }, "Name geändert.");
  }

  function switchArchive() {
    void run(
      async () => {
        await archive({ data: { id: center.id, archived: !archived } });
        await router.invalidate();
      },
      archived ? `Kostenstelle „${center.code}“ wieder aktiviert.` : `Kostenstelle „${center.code}“ archiviert.`,
    );
  }

  return (
    <div className="history-row">
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        <div className="mono small muted">{`${center.dimension.toUpperCase()} · ${center.code}`}</div>
        <div>{center.name}</div>
        {archived && <span className="small muted">Archiviert</span>}
      </div>
      {editing === null ? (
        <div className="actions">
          <button type="button" className="btn btn-sm" aria-label={`Kostenstelle ${kennung} umbenennen`} onClick={() => setEditing(center.name)}>
            Umbenennen
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Kostenstelle ${kennung} ${archived ? "wieder aktivieren" : "archivieren"}`}
            disabled={busy}
            onClick={switchArchive}
          >
            {archived ? "Aktivieren" : "Archivieren"}
          </button>
        </div>
      ) : (
        <form ref={form} onSubmit={saveName} className="stack" style={{ minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" }} noValidate>
          <Field label={`Name von ${kennung}`} error={error("name")}>
            {(control) => <input {...control} value={editing} maxLength={80} onChange={(e) => setEditing(e.target.value)} autoFocus required />}
          </Field>
          <div className="actions">
            <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-sm" disabled={busy}>
              Speichern
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
