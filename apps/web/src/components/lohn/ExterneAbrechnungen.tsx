import { type Beschaeftigungsart, type ExternerBezug, formatEuro, monatsname } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useRef, useState } from "react";
import { formatDate } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { bucheExterneAbrechnungFn, storniereExterneAbrechnungFn, type getMitarbeiter } from "../../server/functions/lohn.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Field } from "../Field.tsx";
import { FilePicker } from "../FilePicker.tsx";
import { FormDialog } from "../FormDialog.tsx";
import { MonthPicker } from "../MonthPicker.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { Status } from "../Status.tsx";
import { BETRAGS_FELDER, type BetragsFeld, type ExterneEingabe, felderFuer, pruefeExterne } from "./externe-abrechnung-pruefung.ts";

/*
 * Extern abgerechnet (#2159): Abrechnungen des Lohnbüros zu einem Mitarbeiter, buchen mit der Abrechnung als Beleg und
 * stornieren. Haben rechnet hier nichts; die Beträge kommen so, wie das Lohnbüro sie ausweist. Sachbezug Dienstwagen und
 * steuerfreier Fahrtkostenzuschuss (#3052) sind Teile des Bruttos; der Sachbezug geht mit Umsatzsteuer in die Voranmeldung.
 */

type Mitarbeiter = NonNullable<Awaited<ReturnType<typeof getMitarbeiter>>>;
type Extern = Mitarbeiter["extern"][number];

const BEZUG: Record<ExternerBezug, string> = { laufend: "Laufender Lohn", sonstig: "Sonstiger Bezug" };

interface Betraege {
  brutto: number;
  sachbezugKfz: number;
  fahrtkostenzuschuss: number;
  auszahlung: number;
}

const fakten = (name: string, monat: string, bezug: ExternerBezug, b: Betraege) => [
  { label: "Person", value: name },
  { label: "Monat", value: `${monat}, ${BEZUG[bezug]}` },
  { label: "Brutto", value: formatEuro(b.brutto) },
  ...(b.sachbezugKfz > 0 ? [{ label: "Davon Sachbezug Dienstwagen", value: formatEuro(b.sachbezugKfz) }] : []),
  ...(b.fahrtkostenzuschuss > 0 ? [{ label: "Davon Fahrtkostenzuschuss", value: formatEuro(b.fahrtkostenzuschuss) }] : []),
  { label: "Auszahlung", value: formatEuro(b.auszahlung), strong: true },
];

/** Teile des Bruttos unter dem Betrag in der Tabelle */
function davon(x: Betraege): string {
  return [
    x.sachbezugKfz > 0 ? `davon Sachbezug ${formatEuro(x.sachbezugKfz)}` : null,
    x.fahrtkostenzuschuss > 0 ? `davon Zuschuss ${formatEuro(x.fahrtkostenzuschuss)}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function Zeile({ x, name }: { x: Extern; name: string }) {
  const router = useRouter();
  const storno = useServerFn(storniereExterneAbrechnungFn);
  const { busy, notice, run } = useAction();
  const [fragen, setFragen] = useState(false);
  const monat = monatsname(x.year, x.month);
  return (
    <tr>
      <th scope="row" data-label="Monat">
        {monat}
      </th>
      <td data-label="Art">{BEZUG[x.bezug]}</td>
      <td className="num" data-label="Brutto">
        {formatEuro(x.brutto)}
        {davon(x) && <div className="small muted">{davon(x)}</div>}
      </td>
      <td className="num" data-label="Auszahlung">
        {formatEuro(x.auszahlung)}
      </td>
      <td data-label="Abrechnung">
        <a href={`/api/lohn/extern/${x.id}`} target="_blank" rel="noreferrer">
          {x.filename}
        </a>
        {x.notiz && <div className="small muted">{x.notiz}</div>}
      </td>
      <td data-label="Status">
        {x.storno ? (
          <Status tone="danger" detail={`am ${formatDate(x.storno.date)}`}>
            Storniert
          </Status>
        ) : (
          <Status tone="ok">Gebucht</Status>
        )}
        <NoticeBanner notice={notice} />
      </td>
      <td data-label="Aktion">
        {!x.storno && (
          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setFragen(true)}>
            Stornieren
          </button>
        )}
        <ConfirmDialog
          open={fragen}
          title={`Externe Abrechnung ${monat} stornieren?`}
          facts={fakten(name, monat, x.bezug, x)}
          confirmLabel="Stornieren"
          danger
          onConfirm={() =>
            void run(async () => {
              await storno({ data: { id: x.id } });
              await router.invalidate();
            }, "Externe Abrechnung storniert.")
          }
          onClose={() => setFragen(false)}
        >
          <p>Haben bucht am selben Tag gegen; die Abrechnung bleibt mit dem Vermerk „Storniert“ stehen. Danach lässt sich der Monat neu buchen.</p>
          {x.sachbezugMitUmsatzsteuer && <p>Mit der Buchung geht auch die Umsatzsteuer auf den Sachbezug aus der Voranmeldung für {monat}.</p>}
        </ConfirmDialog>
      </td>
    </tr>
  );
}

function feldHinweis(f: BetragsFeld) {
  const { hint, doku } = BETRAGS_FELDER[f];
  if (!doku) return hint;
  return (
    <>
      {hint} (
      <a href={doku.href} target="_blank" rel="noreferrer">
        {doku.text}
      </a>
      )
    </>
  );
}

const LEER: ExterneEingabe = { monat: "", bezug: "laufend", betraege: {}, notiz: "", datei: false };

function Buchen({ m, onDone }: { m: { id: string; name: string; art: Beschaeftigungsart }; onDone: () => void }) {
  const router = useRouter();
  const buchen = useServerFn(bucheExterneAbrechnungFn);
  const { busy, notice, run } = useAction();
  const [e, setE] = useState<ExterneEingabe>(LEER);
  const [fragen, setFragen] = useState(false);
  const datei = useRef<HTMLInputElement | null>(null);
  const { fehler, werte } = pruefeExterne(m.art, e);
  const { form, error, check } = useSubmitCheck(fehler);
  const betrag = (f: BetragsFeld, text: string) => setE({ ...e, betraege: { ...e.betraege, [f]: text } });
  const monat = e.monat ? monatsname(Number(e.monat.slice(0, 4)), Number(e.monat.slice(5))) : "";

  function absenden(event: FormEvent) {
    event.preventDefault();
    if (check()) setFragen(true);
  }

  function bestaetigt() {
    const file = datei.current?.files?.[0];
    if (!file) return;
    const daten = new FormData();
    daten.set("datei", file);
    daten.set("daten", JSON.stringify({ employeeId: m.id, monat: werte.monat, bezug: werte.bezug, notiz: werte.notiz, ...werte.betraege }));
    void run(async () => {
      await buchen({ data: daten });
      await router.invalidate();
      onDone();
    });
  }

  return (
    <form ref={form} onSubmit={absenden} noValidate>
      <p style={{ margin: 0 }}>
        Trag die Beträge ein, wie sie auf der Abrechnung des Lohnbüros stehen. Haben bucht sie auf den letzten Tag des Monats; die Zahlungen ordnest du danach
        im Bankabgleich zu.
      </p>
      <div className="form-row cols-2">
        <Field label="Monat" error={error("monat")}>
          {(control) => <MonthPicker {...control} value={e.monat} onChange={(monat) => setE({ ...e, monat })} />}
        </Field>
        <Field label="Art" hint="Sonstiger Bezug: Tantieme, Weihnachtsgeld, Abfindung, auch nach dem Austritt">
          {(control) => (
            <select {...control} value={e.bezug} onChange={(ev) => setE({ ...e, bezug: ev.target.value as ExternerBezug })}>
              {Object.entries(BEZUG).map(([wert, text]) => (
                <option key={wert} value={wert}>
                  {text}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="form-row cols-2">
        {felderFuer(m.art).map((f) => (
          <Field key={f} label={`${BETRAGS_FELDER[f].label} in Euro`} hint={feldHinweis(f)} error={error(f)}>
            {(control) => (
              <input
                {...control}
                value={e.betraege[f] ?? ""}
                onChange={(ev) => betrag(f, ev.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                required={f === "brutto" || f === "auszahlung"}
              />
            )}
          </Field>
        ))}
      </div>
      <Field label="Abrechnung" hint="PDF oder Bild der Abrechnung, höchstens 20 MB; Beleg der Buchung" error={error("datei")}>
        {(control) => (
          <FilePicker
            {...control}
            inputRef={datei}
            accept="application/pdf,image/jpeg,image/png"
            required
            onChange={(ev) => setE({ ...e, datei: (ev.target.files?.length ?? 0) > 0 })}
          />
        )}
      </Field>
      <Field label="Notiz (optional)">
        {(control) => <input {...control} value={e.notiz} onChange={(ev) => setE({ ...e, notiz: ev.target.value })} maxLength={500} />}
      </Field>
      <NoticeBanner notice={notice} />
      <div className="actions">
        <button type="button" className="btn" onClick={onDone} disabled={busy}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Buche …" : "Buchen"}
        </button>
      </div>
      <ConfirmDialog
        open={fragen}
        title="Externe Abrechnung buchen?"
        facts={fakten(m.name, monat, e.bezug, werte.betraege)}
        confirmLabel="Buchen"
        onConfirm={bestaetigt}
        onClose={() => setFragen(false)}
      >
        <p>Gebucht ist die Abrechnung unveränderbar; korrigieren geht dann nur mit Storno. In diesem Monat rechnet Haben für {m.name} nicht selbst ab.</p>
        {werte.betraege.sachbezugKfz > 0 && (
          <p>
            Der Sachbezug ist ein Umsatz: Haben bucht ihn mit Umsatzsteuer, als Kleinunternehmer ohne, in die Voranmeldung für {monat}. Ist sie schon gesendet,
            zeigt der Abgleich im Journal die Abweichung; dann ist eine berichtigte Anmeldung fällig.
          </p>
        )}
      </ConfirmDialog>
    </form>
  );
}

export function ExterneAbrechnungen({ m }: { m: Mitarbeiter }) {
  const [offen, setOffen] = useState(false);
  const name = `${m.vorname} ${m.nachname}`;
  return (
    <section className="card stack" aria-labelledby="extern-heading">
      <div>
        <h2 id="extern-heading" style={{ margin: 0 }}>
          Extern abgerechnet
        </h2>
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          Rechnet ein Lohnbüro oder die Kanzlei ab, buchst du hier dessen Abrechnung mit der Datei als Beleg. Lohnsteuer-Anmeldung, Meldungen an die
          Sozialversicherung und Lohnkonto für diese Monate kommen vom Lohnbüro.
        </p>
      </div>
      {m.extern.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          Noch keine externe Abrechnung.
        </p>
      ) : (
        <table className="report-table stack-table">
          <thead>
            <tr>
              <th scope="col">Monat</th>
              <th scope="col">Art</th>
              <th scope="col" className="num">
                Brutto
              </th>
              <th scope="col" className="num">
                Auszahlung
              </th>
              <th scope="col">Abrechnung</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Aktion</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {m.extern.map((x) => (
              <Zeile key={x.id} x={x} name={name} />
            ))}
          </tbody>
        </table>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={() => setOffen(true)}>
          Externe Abrechnung buchen
        </button>
      </div>
      <FormDialog open={offen} title="Externe Abrechnung buchen" onClose={() => setOffen(false)}>
        <Buchen m={{ id: m.id, name, art: m.art }} onDone={() => setOffen(false)} />
      </FormDialog>
    </section>
  );
}
