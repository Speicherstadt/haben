import { BETRIEBE_HINWEIS, EINKUNFTSARTEN, EINKUNFTSART_KEYS, type Einkunftsart } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { createBetriebFn, saveBetriebe, updateBetriebFn, type getBetriebe } from "../server/functions/kostenstellen.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Select } from "./Select.tsx";

type Betrieb = Awaited<ReturnType<typeof getBetriebe>>[number];
type Action = Pick<ReturnType<typeof useAction>, "busy" | "run">;
const nameError = (name: string) => (!name.trim() ? "Gib einen Namen ein." : null);
const einkunftsartLesen = (value: string): Einkunftsart | null => EINKUNFTSART_KEYS.find((key) => key === value) ?? null;
const einkunftsartOptionen = EINKUNFTSART_KEYS.map((key) => ({ value: key, label: EINKUNFTSARTEN[key] }));

/**
 * Mehrere Betriebe für ein Einzelunternehmen oder einen e.K. (#484): Schalter, Betriebe und ihre Einkunftsart. Der Betrieb
 * einer KOST1-Kostenstelle wird beim Anlegen der Kostenstelle gewählt (CostCentersCard). Der Haken speichert sofort wie
 * SphaerenSchalter; das erste Einschalten legt den ersten Betrieb aus den Firmendaten an.
 */
export function BetriebeKarte({ betriebe, aktiv }: { betriebe: Betrieb[]; aktiv: boolean }) {
  const router = useRouter();
  const save = useServerFn(saveBetriebe);
  const { busy, notice, run } = useAction();
  const [checked, setChecked] = useState(aktiv);

  async function onToggle(next: boolean) {
    // Kein `disabled` während des Speicherns: Ein deaktiviertes Kästchen verlöre den Tastaturfokus
    if (busy) return;
    setChecked(next);
    const ok = await run(
      async () => {
        await save({ data: { mehrereBetriebe: next } });
        await router.invalidate();
      },
      next ? "Mehrere Betriebe eingeschaltet." : "Mehrere Betriebe ausgeschaltet.",
    );
    // Ohne Speichern bleibt der Haken, wie er war
    if (!ok) setChecked(!next);
  }

  return (
    <section className="card stack" aria-labelledby="betriebe-heading">
      <h2 id="betriebe-heading" style={{ margin: 0 }}>
        Betriebe
      </h2>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input type="checkbox" checked={checked} onChange={(e) => void onToggle(e.target.checked)} aria-describedby="betriebe-hint" />
          <span>Mehrere Betriebe erfassen</span>
        </label>
        <span id="betriebe-hint" className="field-hint">
          Ordnet KOST1-Kostenstellen einem Betrieb zu, etwa Photovoltaik und Lehrtätigkeit. Die Auswertung „Betriebe“ zeigt Ertrag und Aufwand je Betrieb. Die
          Umsatzsteuer bleibt gemeinsam. Anlage EÜR und Anlagenverzeichnis je Betrieb erstellt Haben noch nicht.
        </span>
      </div>
      <NoticeBanner notice={notice} />
      {aktiv && <BetriebeListe betriebe={betriebe} busy={busy} run={run} />}
    </section>
  );
}

function BetriebeListe({ betriebe, busy, run }: { betriebe: Betrieb[] } & Action) {
  return (
    <>
      <NeuerBetrieb busy={busy} run={run} />
      <div role="group" aria-label="Betriebe der Firma">
        {betriebe.map((betrieb) => (
          <BetriebZeile key={betrieb.id} betrieb={betrieb} busy={busy} run={run} />
        ))}
      </div>
    </>
  );
}

function NeuerBetrieb({ busy, run }: Action) {
  const create = useServerFn(createBetriebFn);
  const router = useRouter();
  const [name, setName] = useState("");
  const [einkunftsart, setEinkunftsart] = useState<Einkunftsart | null>(null);
  const { form, check, error } = useSubmitCheck({ name: nameError(name), einkunftsart: einkunftsart ? null : "Wähle die Einkunftsart." });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!check() || !einkunftsart) return;
    void run(async () => {
      await create({ data: { name, einkunftsart } });
      setName("");
      setEinkunftsart(null);
      await router.invalidate();
    }, `Betrieb „${name.trim()}“ angelegt.`);
  }

  return (
    <form ref={form} onSubmit={submit} className="stack" aria-label="Neuer Betrieb" noValidate>
      <div className="form-row cols-2">
        <Field label="Name des Betriebs" error={error("name")}>
          {(control) => <input {...control} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />}
        </Field>
        <Field label="Einkunftsart" error={error("einkunftsart")}>
          {(control) => (
            <Select
              {...control}
              value={einkunftsart ?? ""}
              onChange={(value) => setEinkunftsart(einkunftsartLesen(value))}
              options={[{ value: "", label: "Bitte wählen" }, ...einkunftsartOptionen]}
              disabled={busy}
            />
          )}
        </Field>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        {BETRIEBE_HINWEIS}
      </p>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Betrieb anlegen
        </button>
      </div>
    </form>
  );
}

function BetriebZeile({ betrieb, busy, run }: { betrieb: Betrieb } & Action) {
  const [editing, setEditing] = useState(false);

  return (
    <div className="history-row">
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        <div>{betrieb.name}</div>
        <div className="small muted">{betrieb.einkunftsart ? EINKUNFTSARTEN[betrieb.einkunftsart] : "Einkunftsart nicht angegeben"}</div>
        {betrieb.isFallback && <div className="small muted">Für Buchungen ohne KOST1</div>}
      </div>
      {editing ? (
        <BetriebBearbeiten betrieb={betrieb} busy={busy} run={run} onClose={() => setEditing(false)} />
      ) : (
        <div className="actions">
          <button type="button" className="btn btn-sm" aria-label={`Betrieb ${betrieb.name} bearbeiten`} onClick={() => setEditing(true)}>
            Bearbeiten
          </button>
        </div>
      )}
    </div>
  );
}

/** Fehlt die Einkunftsart, beginnt die Auswahl bei „Bitte wählen“ und verlangt eine Wahl, statt eine vorzuwählen */
export function BetriebBearbeiten({ betrieb, busy, run, onClose }: { betrieb: Betrieb; onClose: () => void } & Action) {
  const router = useRouter();
  const update = useServerFn(updateBetriebFn);
  const [name, setName] = useState(betrieb.name);
  const [einkunftsart, setEinkunftsart] = useState<Einkunftsart | null>(betrieb.einkunftsart);
  const { form, check, error } = useSubmitCheck({ name: nameError(name), einkunftsart: einkunftsart ? null : "Wähle die Einkunftsart." });

  function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!check() || !einkunftsart) return;
    void run(async () => {
      await update({ data: { id: betrieb.id, name, einkunftsart } });
      onClose();
      await router.invalidate();
    }, "Betrieb geändert.");
  }

  return (
    <form ref={form} onSubmit={saveEdit} className="stack" style={{ minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" }} noValidate>
      <Field label={`Name von ${betrieb.name}`} error={error("name")}>
        {(control) => <input {...control} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus required />}
      </Field>
      <Field label={`Einkunftsart von ${betrieb.name}`} error={error("einkunftsart")}>
        {(control) => (
          <Select
            {...control}
            value={einkunftsart ?? ""}
            onChange={(value) => setEinkunftsart(einkunftsartLesen(value))}
            options={[{ value: "", label: "Bitte wählen" }, ...einkunftsartOptionen]}
            disabled={busy}
          />
        )}
      </Field>
      <div className="actions">
        <button type="button" className="btn btn-sm" onClick={onClose}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-sm" disabled={busy}>
          Speichern
        </button>
      </div>
    </form>
  );
}
