import { type Berichtigung15aGrund, berichtigung15aSummen, formatEuro, NUTZUNGSAENDERUNG_15A } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { deleteBerichtigung15a, saveBerichtigung15a } from "../../server/functions/annual.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Field } from "../Field.tsx";
import { FieldGroup } from "../FieldGroup.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { Block } from "./Block.tsx";
import { type Betrag15a, berichtigung15aFehler, betraegeAusFormular, type Formular15a, formularAusEintrag } from "./berichtigung-15a-pruefung.ts";
import type { Data } from "./typen.ts";

/*
 * Berichtigung des Vorsteuerabzugs nach § 15a UStG im Abschnitt Umsatzsteuer der Jahreserklärung (#3144). Haben rechnet
 * sie nicht (#1810): Hier stehen die Beträge der Steuerberatung, die Gründe und eine Notiz, woher sie stammen.
 */

/** Gründe in der Reihenfolge des Vordrucks, kürzer als dessen Wortlaut (BERICHTIGUNG_15A_GRUENDE) */
const GRUND_TEXT: Record<Berichtigung15aGrund, string> = {
  veraeusserung: "Veräußerung",
  entnahme: "Entnahme oder unentgeltliche Zuwendung (§ 3 Abs. 1b UStG)",
  besteuerungsform: "Wechsel der Besteuerungsform (§ 15a Abs. 7 UStG)",
  kleinunternehmer: "Wechsel zur oder von der Kleinunternehmerregelung",
  vermietung:
    "Steuerpflichtige statt steuerfreier Vermietung oder umgekehrt, oder ein neuer Schlüssel bei gemischt genutzten Grundstücken (etwa nach Mieterwechsel)",
  eigennutzung: "Steuerfreie Vermietung bisher selbst genutzter Räume oder umgekehrt",
  andere: "Andere Gründe",
};

const ANDERE_GRUENDE = (Object.keys(GRUND_TEXT) as Berichtigung15aGrund[]).filter((g) => !NUTZUNGSAENDERUNG_15A.includes(g));

const ARTEN: readonly { name: string; frist: string; abziehbar: Betrag15a; zurueck: Betrag15a }[] = [
  { name: "Grundstücke und Gebäude", frist: "zehn Jahre, § 15a Abs. 1 Satz 2 UStG", abziehbar: "grundstueckeAbziehbar", zurueck: "grundstueckeZurueck" },
  {
    name: "Andere Wirtschaftsgüter und sonstige Leistungen",
    frist: "fünf Jahre, § 15a Abs. 1 Satz 1 UStG",
    abziehbar: "andereAbziehbar",
    zurueck: "andereZurueck",
  },
  { name: "Nur einmal verwendete Wirtschaftsgüter", frist: "§ 15a Abs. 2 UStG", abziehbar: "einmaligAbziehbar", zurueck: "einmaligZurueck" },
];

/** Hinter dem Titel des Blocks: was eingetragen ist */
function kurz(ust: Data["ust"]): string {
  if (!ust.berichtigung15a) return "Nicht eingetragen";
  const { abziehbar, zurueck } = berichtigung15aSummen(ust.berichtigung15a);
  return [abziehbar !== 0 && `${formatEuro(abziehbar)} abziehbar`, zurueck !== 0 && `${formatEuro(zurueck)} zurückzuzahlen`].filter(Boolean).join(", ");
}

function Grund({
  grund,
  formular,
  setGrund,
}: {
  grund: Berichtigung15aGrund;
  formular: Formular15a;
  setGrund: (g: Berichtigung15aGrund, an: boolean) => void;
}) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={formular.gruende.includes(grund)} onChange={(e) => setGrund(grund, e.target.checked)} />
      {GRUND_TEXT[grund]}
    </label>
  );
}

function Betraege({
  formular,
  set,
  error,
}: {
  formular: Formular15a;
  set: (patch: Partial<Formular15a>) => void;
  error: (feld: Betrag15a) => string | undefined;
}) {
  return ARTEN.map((art) => (
    <fieldset key={art.name} className="stack fieldset-plain" style={{ gap: 8 }}>
      <legend>
        {art.name}{" "}
        <span className="small muted" style={{ fontWeight: 400 }}>
          ({art.frist})
        </span>
      </legend>
      <div className="form-row cols-2">
        <Field
          label={
            <>
              Nachträglich abziehbar<span className="visually-hidden">, {art.name}</span>
            </>
          }
          error={error(art.abziehbar)}
        >
          {(control) => <input {...control} inputMode="decimal" value={formular[art.abziehbar]} onChange={(e) => set({ [art.abziehbar]: e.target.value })} />}
        </Field>
        <Field
          label={
            <>
              Zurückzuzahlen<span className="visually-hidden">, {art.name}</span>
            </>
          }
          error={error(art.zurueck)}
        >
          {(control) => <input {...control} inputMode="decimal" value={formular[art.zurueck]} onChange={(e) => set({ [art.zurueck]: e.target.value })} />}
        </Field>
      </div>
    </fieldset>
  ));
}

function Formular({ data }: { data: Data }) {
  const { ust, year } = data;
  const router = useRouter();
  const save = useServerFn(saveBerichtigung15a);
  const remove = useServerFn(deleteBerichtigung15a);
  const { busy, notice, run } = useAction();
  const [formular, setFormular] = useState<Formular15a>(() => formularAusEintrag(ust.berichtigung15a));
  const [entfernen, setEntfernen] = useState(false);
  const pruefung = useSubmitCheck(berichtigung15aFehler(formular));
  const set = (patch: Partial<Formular15a>) => setFormular((f) => ({ ...f, ...patch }));
  const setGrund = (grund: Berichtigung15aGrund, an: boolean) =>
    setFormular((f) => ({ ...f, gruende: an ? [...f.gruende, grund] : f.gruende.filter((g) => g !== grund) }));
  const andere = formular.gruende.includes("andere");

  function submit(event: FormEvent) {
    event.preventDefault();
    const betraege = betraegeAusFormular(formular);
    if (!pruefung.check() || !betraege) return;
    const angaben = { ...betraege, gruende: formular.gruende, begruendung: andere ? formular.begruendung : null, notiz: formular.notiz };
    void run(async () => {
      await save({ data: { year, angaben } });
      await router.invalidate();
    }, "Berichtigung gespeichert.");
  }

  return (
    <>
      <form
        ref={pruefung.form}
        noValidate
        onSubmit={submit}
        aria-label="Berichtigung des Vorsteuerabzugs nach § 15a UStG"
        className="stack"
        style={{ gap: 16 }}
      >
        <p className="small muted" style={{ margin: 0 }}>
          Haben rechnet die Berichtigung nicht. Trag ein, was die Steuerberatung für {year} gerechnet hat: alle Berichtigungen des Jahres, auch die schon in
          einer Voranmeldung gemeldeten (Kz 64).
          {ust.kz64Voranmeldungen !== 0 && (
            <>
              {" "}
              In den gesendeten Voranmeldungen {year} stehen in Kz 64 zusammen {formatEuro(ust.kz64Voranmeldungen)}.
            </>
          )}
        </p>
        <Betraege formular={formular} set={set} error={pruefung.error} />
        <FieldGroup label="Grund der Berichtigung" error={pruefung.error("gruende")}>
          <div className="stack" style={{ gap: 0 }}>
            {ANDERE_GRUENDE.map((grund) => (
              <Grund key={grund} grund={grund} formular={formular} setGrund={setGrund} />
            ))}
            {/* Unterteil der Gruppe: Name in Größe und Farbe wie „Grund der Berichtigung“ (geerbt von .field) */}
            <fieldset className="stack" style={{ gap: 0, border: 0, padding: 0, margin: "8px 0 0", minWidth: 0 }}>
              <legend style={{ padding: 0, marginBottom: 4 }}>Nutzungsänderung</legend>
              {NUTZUNGSAENDERUNG_15A.map((grund) => (
                <Grund key={grund} grund={grund} formular={formular} setGrund={setGrund} />
              ))}
            </fieldset>
          </div>
        </FieldGroup>
        {andere && (
          <Field label="Begründung für das Finanzamt" hint="Geht mit der Erklärung an ELSTER." error={pruefung.error("begruendung")}>
            {(control) => (
              <textarea {...control} rows={3} maxLength={999} value={formular.begruendung} onChange={(e) => set({ begruendung: e.target.value })} />
            )}
          </Field>
        )}
        <Field label="Notiz" hint="Bleibt in Haben: woher die Beträge stammen, etwa die Berechnung der Steuerberatung." error={pruefung.error("notiz")}>
          {(control) => <textarea {...control} rows={2} maxLength={2000} value={formular.notiz} onChange={(e) => set({ notiz: e.target.value })} />}
        </Field>
        <NoticeBanner notice={notice} />
        <div className="actions">
          {ust.berichtigung15a && (
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setEntfernen(true)}>
              Entfernen
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Berichtigung speichern
          </button>
        </div>
      </form>
      <ConfirmDialog
        open={entfernen}
        title="Berichtigung nach § 15a entfernen?"
        confirmLabel="Entfernen"
        danger
        onConfirm={() =>
          void run(async () => {
            await remove({ data: { year } });
            setFormular(formularAusEintrag(null));
            await router.invalidate();
          }, "Berichtigung entfernt.")
        }
        onClose={() => setEntfernen(false)}
      >
        <p>
          Beträge, Gründe und Notiz für {year} fallen weg, die Umsatzsteuererklärung enthält dann keine Berichtigung nach § 15a mehr. Im Audit-Log bleiben sie
          stehen.
        </p>
      </ConfirmDialog>
    </>
  );
}

export function Berichtigung15aBlock({ data }: { data: Data }) {
  return (
    <Block id="ust-15a" title="Berichtigung nach § 15a" summary={kurz(data.ust)}>
      <Formular data={data} />
    </Block>
  );
}
