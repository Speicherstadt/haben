import { addMonthsAnchored, anWerktagen, belegartWorte, formatEuro, MAX_RATEN, RATEN_ABSTAENDE, type RatenAbstand, ratenVorschlag } from "@haben/core";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { AddButton } from "../../../components/AddButton.tsx";
import { ComboField } from "../../../components/ComboField.tsx";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import { EditorHeaderGrid } from "../../../components/EditorHeaderGrid.tsx";
import { Field } from "../../../components/Field.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { Select } from "../../../components/Select.tsx";
import { TotalsTable } from "../../../components/TotalsTable.tsx";
import { formatDate } from "../../../lib/format.ts";
import { tabTitel } from "../../../lib/tab-titel.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { getRatenzahlungVorschlag, ratenzahlungVereinbarenFn } from "../../../server/functions/ratenzahlung.ts";
import { ratenAus, type RatenZeile, summeDer, summeText, type Teilung, teilungFehler, teilungWerte, zeilenAus, zeilenFehler } from "./-raten-formular.ts";

/** Ratenzahlung zu einer offenen Rechnung vereinbaren (#4065); die Rechnung selbst ändert sich dadurch nicht */
export const Route = createFileRoute("/_app/rechnungen/$id_/raten")({
  loader: ({ params }) => getRatenzahlungVorschlag({ data: params.id }),
  head: ({ loaderData }) => ({ meta: [{ title: tabTitel(`Ratenzahlung zu ${loaderData?.number ?? ""}`.trim()) }] }),
  component: RatenPage,
});

type Vorschlag = Awaited<ReturnType<typeof getRatenzahlungVorschlag>>;

/** Der nächste Monatserste, der übliche erste Termin */
const naechsterErster = (today: string) => addMonthsAnchored(today, 1, 1);

function RatenPage() {
  const vorschlag = Route.useLoaderData();
  const { id, number, documentType, problem } = vorschlag;
  const { wort } = belegartWorte(documentType);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/rechnungen">Rechnungen</Link> ›{" "}
            <Link to="/rechnungen/$id" params={{ id }}>
              {wort} {number}
            </Link>
          </div>
          <h1>Ratenzahlung vereinbaren</h1>
        </div>
      </div>
      {problem ? (
        <section className="card" aria-label="Ratenzahlung nicht möglich">
          <p style={{ margin: 0 }}>{problem}</p>
          <div className="actions">
            <Link className="btn" to="/rechnungen/$id" params={{ id }}>
              Zurück zur {wort}
            </Link>
          </div>
        </section>
      ) : (
        <RatenFormular vorschlag={vorschlag} />
      )}
    </>
  );
}

/** Aufteilung und die Raten daraus; jede Änderung oben rechnet die Zeilen neu, danach bleibt jede Zeile änderbar */
function useRaten({ open, today, bundesland }: Vorschlag) {
  const [teilung, setTeilung] = useState<Teilung>({ art: "anzahl", wert: "3" });
  const [ersterTermin, setErsterTermin] = useState(() => naechsterErster(today));
  const [abstand, setAbstand] = useState<RatenAbstand>("monat");
  const berechnet = (plan: { teilung: Teilung; ersterTermin: string; abstand: RatenAbstand }) =>
    plan.ersterTermin && !teilungFehler(plan.teilung, open)
      ? zeilenAus(anWerktagen(ratenVorschlag({ open, ersterTermin: plan.ersterTermin, abstand: plan.abstand, ...teilungWerte(plan.teilung) }), bundesland))
      : null;
  const [zeilen, setZeilen] = useState<RatenZeile[]>(() => berechnet({ teilung, ersterTermin, abstand }) ?? []);
  const plan = { teilung, ersterTermin, abstand };
  return {
    ...plan,
    zeilen,
    setZeilen,
    /** Unfertiges („1“ auf dem Weg zu „12“) lässt die Zeilen stehen */
    aendern(neu: Partial<typeof plan>) {
      const naechster = { ...plan, ...neu };
      setTeilung(naechster.teilung);
      setErsterTermin(naechster.ersterTermin);
      setAbstand(naechster.abstand);
      setZeilen(berechnet(naechster) ?? zeilen);
    },
  };
}

type Raten = ReturnType<typeof useRaten>;
type Fehler = (key: string) => string | undefined;

function RatenFormular({ vorschlag }: { vorschlag: Vorschlag }) {
  const { id, open, customer, dueDate, today } = vorschlag;
  const navigate = useNavigate();
  const save = useServerFn(ratenzahlungVereinbarenFn);
  const { busy, notice, run } = useAction();
  const raten = useRaten(vorschlag);
  const summe = summeText(raten.zeilen, open);
  const zeilen = zeilenFehler(raten.zeilen, today);
  // Stimmt nur die Summe nicht, steht der Fehler an der letzten Rate: Dort landet beim Aufteilen auch der Rest
  const letzte = `betrag-${raten.zeilen.at(-1)?.key}`;
  const { form, error, check } = useSubmitCheck<string>({ ...zeilen, [letzte]: zeilen[letzte] ?? summe });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await save({ data: { invoiceId: id, installments: ratenAus(raten.zeilen) } });
      await navigate({ to: "/rechnungen/$id", params: { id } });
    });
  }

  return (
    <form ref={form} className="stack raten-formular" aria-label="Ratenzahlung" onSubmit={onSubmit} noValidate>
      <NoticeBanner notice={notice} />
      <section className="card stack" aria-labelledby="aufteilung">
        <h2 id="aufteilung">Aufteilung</h2>
        <p className="small muted" style={{ margin: 0 }}>
          {customer} schuldet noch <span className="amount">{formatEuro(open)}</span>, fällig laut Rechnung am {formatDate(dueDate)}. Die Rechnung, ihre Buchung
          und die Umsatzsteuer bleiben, wie sie sind.
        </p>
        <AufteilungFelder raten={raten} open={open} today={today} />
      </section>
      <section className="card stack" aria-labelledby="raten">
        <h2 id="raten">Raten</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Fällt ein Termin auf ein Wochenende oder einen Feiertag, gilt der nächste Werktag.
        </p>
        <RatenZeilen raten={raten} fehler={error} today={today} />
        <TotalsTable
          caption="Summe der Raten"
          rows={[{ label: "Offener Betrag", amount: formatEuro(open) }]}
          total={{ label: "Summe der Raten", amount: formatEuro(summeDer(raten.zeilen)) }}
        />
        {/* Steht leer bereit: Der Screenreader sagt an, wie viel fehlt, sobald sich ein Betrag ändert (DESIGN.md, Felder) */}
        <div className="small muted raten-summe" aria-live="polite">
          {error(letzte) ? null : summe}
        </div>
        <div className="actions">
          <Link className="btn" to="/rechnungen/$id" params={{ id }}>
            Abbrechen
          </Link>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Speichert …" : "Ratenzahlung vereinbaren"}
          </button>
        </div>
      </section>
    </form>
  );
}

function AufteilungFelder({ raten, open, today }: { raten: Raten; open: number; today: string }) {
  const { teilung, ersterTermin, abstand, aendern } = raten;
  const inRaten = teilung.art === "anzahl";
  return (
    <EditorHeaderGrid>
      <Field className="ek-halb" label="Aufteilen in" error={teilung.wert.trim() ? (teilungFehler(teilung, open) ?? undefined) : undefined}>
        {(control) => (
          <ComboField name="Aufteilen in">
            <input
              {...control}
              className="amount"
              inputMode={inRaten ? "numeric" : "decimal"}
              aria-label={inRaten ? "Anzahl der Raten" : "Betrag je Rate in Euro"}
              value={teilung.wert}
              onChange={(e) => aendern({ teilung: { ...teilung, wert: e.target.value } })}
            />
            <Select
              label="Aufteilen nach Anzahl oder Betrag"
              value={teilung.art}
              options={[
                { value: "anzahl", label: "Raten" },
                { value: "betrag", label: "€ je Rate" },
              ]}
              onChange={(art) => aendern({ teilung: { art: art as Teilung["art"], wert: art === "anzahl" ? "3" : "" } })}
            />
          </ComboField>
        )}
      </Field>
      <Field className="ek-halb" label="Erster Termin">
        {(control) => <DatumFeld {...control} required min={today} value={ersterTermin} onChange={(wert) => aendern({ ersterTermin: wert })} />}
      </Field>
      <Field className="ek-halb" label="Abstand">
        {(control) => (
          <Select
            {...control}
            value={abstand}
            options={Object.entries(RATEN_ABSTAENDE).map(([value, label]) => ({ value, label }))}
            onChange={(wert) => aendern({ abstand: wert as RatenAbstand })}
          />
        )}
      </Field>
    </EditorHeaderGrid>
  );
}

function RatenZeilen({ raten: { zeilen, setZeilen }, fehler, today }: { raten: Raten; fehler: Fehler; today: string }) {
  const update = (key: string, neu: Partial<RatenZeile>) => setZeilen(zeilen.map((z) => (z.key === key ? { ...z, ...neu } : z)));
  return (
    <>
      {zeilen.map((zeile, i) => (
        <fieldset key={zeile.key} className="raten-zeile">
          <legend className="visually-hidden">Rate {i + 1}</legend>
          <span className="raten-nr" aria-hidden="true">
            {i + 1}
          </span>
          <Field label="Fällig am" error={fehler(`termin-${zeile.key}`)}>
            {(control) => <DatumFeld {...control} required min={today} value={zeile.dueDate} onChange={(dueDate) => update(zeile.key, { dueDate })} />}
          </Field>
          <Field label="Betrag (€)" error={fehler(`betrag-${zeile.key}`)}>
            {(control) => (
              <input
                {...control}
                className="amount"
                inputMode="decimal"
                required
                value={zeile.betrag}
                onChange={(e) => update(zeile.key, { betrag: e.target.value })}
              />
            )}
          </Field>
          {zeilen.length > 2 && (
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-danger"
              aria-label={`Rate ${i + 1} entfernen`}
              onClick={() => setZeilen(zeilen.filter((z) => z.key !== zeile.key))}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </fieldset>
      ))}
      {zeilen.length < MAX_RATEN && (
        <AddButton flush onClick={() => setZeilen([...zeilen, ...zeilenAus([{ dueDate: "", amount: 0 }])])}>
          Rate hinzufügen
        </AddButton>
      )}
    </>
  );
}
