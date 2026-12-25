import { bewirtungsbetraege, type Bewirtungsangaben, fehlendeBewirtungsangaben, formatDecimal, formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { Accordion } from "../../../components/Accordion.tsx";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import { Field } from "../../../components/Field.tsx";
import { EinklappAbschnitt } from "../../../components/firma/EinklappAbschnitt.tsx";
import { type HistoryEntry, HistoryList } from "../../../components/HistoryList.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { formatDate, formatDateTime } from "../../../lib/format.ts";
import { type FieldErrors, useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { confirmHospitalityFn } from "../../../server/functions/beleg-bewirtung.ts";
import { trinkgeldPosition, trinkgeldSetzen, trinkgeldText } from "./-beleg-bewirtung.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * „Angaben zur Bewirtung“ am Beleg (#4055), nur bei einer Position der Kategorie Bewirtung von Geschäftspartnern: im
 * Entwurf Felder, am gebuchten Beleg die Werte, dort lassen sie sich ergänzen. Haben hält fest, wer sie wann bestätigt
 * hat; ob der Nachweis dem Finanzamt genügt, sagt der Abschnitt nicht.
 */

type Fassung = Detail["bewirtung"]["fassungen"][number];

/** Bekommt nach dem Bestätigen den Fokus: Der Knopf ist dann weg, und das Formular kann neu aufgesetzt sein */
const STAND_ID = "bewirtung-stand";

export function Bewirtung({ f, data, inhaber }: { f: DocumentFormState; data: Detail; inhaber: boolean }) {
  const [offen, setOffen] = useState(false);
  const { fassungen } = data.bewirtung;
  if (!f.bewirtung.vorhanden || data.zustand === "abgelegt" || data.zustand === "in_vorlage") return null;
  // Am gebuchten Beleg ergänzt der Inhaber; der stornierte bleibt, wie er ist
  const ergaenzbar = inhaber && f.locked && !data.cancellation;
  if (f.readOnly && !ergaenzbar && fassungen.length === 0) return null;
  const eingabe = !f.readOnly || (ergaenzbar && offen);
  return (
    <fieldset className="card" disabled={f.busy || f.running} style={{ margin: 0 }}>
      <legend className="card-legend">Angaben zur Bewirtung</legend>
      {eingabe ? (
        <Eingabe f={f} data={data} onFertig={() => setOffen(false)} />
      ) : (
        <Werte data={data}>
          {ergaenzbar && (
            <button type="button" className="btn" onClick={() => setOffen(true)}>
              {fassungen.length > 0 ? "Angaben ändern" : "Angaben ergänzen"}
            </button>
          )}
        </Werte>
      )}
      {fassungen.length > 1 && <FruehereFassungen fassungen={fassungen.slice(1)} />}
    </fieldset>
  );
}

const FEHLT: Record<keyof Bewirtungsangaben, string> = {
  occasion: "Trag den Anlass ein.",
  participants: "Trag alle Teilnehmer ein, dich selbst und mindestens einen Gast.",
  place: "Trag den Ort ein.",
  day: "Wähle den Tag.",
};

const fehler = (angaben: Bewirtungsangaben) => {
  const fehlt = fehlendeBewirtungsangaben(angaben);
  const je = (feld: keyof Bewirtungsangaben) => (fehlt.includes(feld) ? FEHLT[feld] : null);
  return { occasion: je("occasion"), participants: je("participants"), place: je("place"), day: je("day") } satisfies FieldErrors<keyof Bewirtungsangaben>;
};

/** Bestätigen: im Entwurf erst speichern, was das Formular zeigt, damit die bestätigte Höhe die gespeicherte ist */
function useBestaetigen(f: DocumentFormState, documentId: string, onFertig: () => void) {
  const router = useRouter();
  const confirm = useServerFn(confirmHospitalityFn);
  const { form, error, check } = useSubmitCheck(fehler(f.bewirtung.angaben));
  const bestaetigen = () => {
    if (!check() || (!f.locked && f.dirty && !f.speicherbar())) return;
    void f.run(async () => {
      await f.mitFeldfehlern(async () => {
        if (!f.locked && f.dirty) await f.persist({ mitBewirtung: false });
        await confirm({ data: { id: documentId, angaben: { ...f.bewirtung.angaben, version: f.version.current } } });
      });
      f.setDirty(false);
      onFertig();
      await router.invalidate({ sync: true });
      requestAnimationFrame(() => document.getElementById(STAND_ID)?.focus());
    });
  };
  return { form, error, bestaetigen };
}

function Eingabe({ f, data, onFertig }: { f: DocumentFormState; data: Detail; onFertig: () => void }) {
  const { felder, angaben, hinweis } = f.bewirtung;
  const { form, error, bestaetigen } = useBestaetigen(f, data.document.id, onFertig);
  const aendern = f.touch(f.bewirtung.aendern);
  // Enter im Feld schickte sonst das Belegformular ab; am gebuchten Beleg gibt es dort nichts zu speichern
  const enter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!f.locked || event.key !== "Enter") return;
    event.preventDefault();
    bestaetigen();
  };
  return (
    <div ref={form} className="stack">
      <div className="form-grid">
        <Field
          label="Anlass"
          hint="Woran man den Bezug zum Geschäft erkennt, etwa „Abstimmung zum Relaunch der Website“."
          error={error("occasion")}
          style={{ gridColumn: "1 / -1" }}
        >
          {(control) => (
            <input
              {...control}
              value={felder.occasion}
              maxLength={500}
              autoComplete="off"
              onKeyDown={enter}
              onChange={(e) => aendern({ occasion: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Teilnehmer"
          hint="Je Zeile eine Person, bei Gästen mit Firma. Auch du zählst dazu."
          error={error("participants")}
          style={{ gridColumn: "1 / -1" }}
        >
          {(control) => (
            <textarea
              {...control}
              value={felder.participants}
              rows={3}
              autoComplete="off"
              autoCapitalize="words"
              spellCheck={false}
              onChange={(e) => aendern({ participants: e.target.value })}
            />
          )}
        </Field>
        <Field label="Ort" error={error("place")}>
          {(control) => (
            <input {...control} value={felder.place ?? angaben.place} maxLength={200} onKeyDown={enter} onChange={(e) => aendern({ place: e.target.value })} />
          )}
        </Field>
        <Field label="Tag der Bewirtung" error={error("day")}>
          {(control) => <DatumFeld {...control} value={felder.day ?? angaben.day ?? ""} onChange={(day) => aendern({ day })} disabled={f.busy || f.running} />}
        </Field>
        <Trinkgeld f={f} />
      </div>
      <Stand data={data} hinweis={hinweis} />
      <div className="actions">
        {(f.locked || hinweis) && (
          <button type="button" className="btn" onClick={bestaetigen}>
            Angaben bestätigen
          </button>
        )}
        {f.locked && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              f.bewirtung.zuruecksetzen();
              f.setDirty(false);
              onFertig();
            }}
          >
            Abbrechen
          </button>
        )}
        {!f.locked && <PdfLink data={data} />}
      </div>
    </div>
  );
}

/** Trinkgeld schreibt eine Position zu 0 % (#1975); bei § 13b, Erwerb und Abrechnungen gibt es sie nicht, gebucht steht sie fest */
function Trinkgeld({ f }: { f: DocumentFormState }) {
  if (f.locked || f.reverseCharge || f.abrechnung) return null;
  const position = trinkgeldPosition(f.positionen);
  return (
    <Field
      label={`Trinkgeld (${f.foreign ? f.currencyCode : "€"})`}
      hint={
        f.trinkgeldDaneben > 0
          ? "Steht nicht auf der Rechnung. Heb einen Nachweis auf, etwa das Trinkgeld auf der Rechnung quittiert."
          : "Ohne Vorsteuer, als eigene Position zu 0 %."
      }
      announceHint
      error={position && f.error(`position-betrag-${position.key}`)}
    >
      {(control) => (
        <input
          {...control}
          className="num"
          inputMode="decimal"
          autoComplete="off"
          value={trinkgeldText(f.positionen)}
          onChange={(e) => {
            f.setPositionen(trinkgeldSetzen(f.positionen, e.target.value, f.basis, f.steuerLautBeleg));
            f.setDirty(true);
          }}
        />
      )}
    </Field>
  );
}

/** Wer die geltenden Angaben wann bestätigt hat, sonst was noch fehlt */
function Stand({ data, hinweis }: { data: Detail; hinweis: string | null }) {
  const [fassung] = data.bewirtung.fassungen;
  return (
    <p id={STAND_ID} className="small" role="status" tabIndex={-1} style={{ margin: 0 }}>
      {hinweis ?? (fassung?.confirmed && standText(fassung, data))}
      {hinweis && !data.document.lockedAt && " Buchen geht trotzdem, ergänzen auch danach."}
      {hinweis && " Beim Bestätigen hält Haben deinen Namen und den Zeitpunkt fest."}
    </p>
  );
}

/** „Bestätigt am 10.12.2026, 20:15 von Max Mustermann, nach dem Buchen“ */
function standText(fassung: Fassung, data: Detail): string {
  const { lockedAt } = data.document;
  const person = fassung.createdByName ? ` von ${fassung.createdByName}` : "";
  const danach = lockedAt && fassung.createdAt > lockedAt ? ", nach dem Buchen" : "";
  return `${fassung.confirmed ? "Bestätigt" : "Eingetragen, nicht bestätigt"} am ${formatDateTime(fassung.createdAt)}${person}${danach}.`;
}

const WERT_LINKS = { textAlign: "left", overflowWrap: "anywhere", whiteSpace: "pre-wrap" } as const;

/** Am gebuchten Beleg: Name und Wert statt gesperrter Felder (DESIGN.md, Felder) */
function Werte({ data, children }: { data: Detail; children: ReactNode }) {
  const [fassung] = data.bewirtung.fassungen;
  const { currency } = data.document;
  const { gross, tip } = bewirtungsbetraege(data.positionen, currency);
  const zeige = (cents: number) => (currency === "EUR" ? formatEuro(cents) : `${formatDecimal(cents)} ${currency}`);
  const zeilen = fassung && [
    ["Anlass", fassung.occasion],
    ["Teilnehmer", fassung.participants.join("\n")],
    ["Ort", fassung.place],
    ["Tag der Bewirtung", fassung.day && formatDate(fassung.day)],
    ["Höhe", tip === 0 ? zeige(gross) : `${zeige(gross)}, davon ${zeige(tip)} Trinkgeld`],
  ];
  return (
    <>
      {zeilen && (
        <dl className="facts">
          {zeilen.map(([name, wert]) => (
            <div key={name} style={{ display: "contents" }}>
              <dt>{name}</dt>
              <dd style={WERT_LINKS}>{wert || "fehlt"}</dd>
            </div>
          ))}
        </dl>
      )}
      <p id={STAND_ID} className="small muted" tabIndex={-1} style={{ margin: 0 }}>
        {fassung ? standText(fassung, data) : "Zu diesem Beleg stehen Anlass und Teilnehmer nicht in Haben."}
      </p>
      <div className="actions">
        {children}
        <PdfLink data={data} />
      </div>
    </>
  );
}

function PdfLink({ data }: { data: Detail }) {
  if (data.bewirtung.fassungen.length === 0) return null;
  return (
    <a className="btn" href={`/api/bewirtungsbeleg/${data.document.id}`}>
      <Icon name="download" />
      Bewirtungsbeleg (PDF)
    </a>
  );
}

function FruehereFassungen({ fassungen }: { fassungen: Fassung[] }) {
  const [offen, setOffen] = useState(false);
  const entries = fassungen.map(
    (fassung): HistoryEntry => ({
      id: fassung.id,
      title: fassung.occasion || "Ohne Anlass",
      facts: [fassung.participants.join("; "), fassung.place, fassung.day && formatDate(fassung.day), fassung.createdByName && `von ${fassung.createdByName}`],
      status: { label: fassung.confirmed ? "Bestätigt" : "Eingetragen", tone: fassung.confirmed ? "ok" : "neutral", detail: formatDateTime(fassung.createdAt) },
    }),
  );
  return (
    <Accordion inKarte>
      <EinklappAbschnitt id="bewirtung-fassungen" titel="Frühere Fassungen" kurz={String(fassungen.length)} offen={offen} onOffen={setOffen} ebene={2}>
        <HistoryList label="Frühere Fassungen der Angaben zur Bewirtung" entries={entries} noun="Fassungen" title="Frühere Fassungen" />
      </EinklappAbschnitt>
    </Accordion>
  );
}

/** Absatz im Dialog „Beleg buchen?“: Haben warnt und sperrt nicht */
export function BewirtungVorBuchen({ f }: { f: DocumentFormState }) {
  const { hinweis } = f.bewirtung;
  if (!hinweis) return null;
  return (
    <p>
      <strong>Bewirtung:</strong> {hinweis} Das Gesetz verlangt sie zeitnah (§ 4 Abs. 5 Satz 1 Nr. 2 EStG). Du kannst trotzdem buchen und sie danach am Beleg
      ergänzen, dann mit dem späteren Zeitpunkt.
    </p>
  );
}
