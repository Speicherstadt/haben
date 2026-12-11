import { formatEuro, parseEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { decideOpeningBalance } from "../../server/functions/anfangsbestand.ts";
import type { getMigration } from "../../server/functions/archive.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Field } from "../Field.tsx";
import { FormDialog } from "../FormDialog.tsx";
import { Icon } from "../Icon.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";

type Bestand = Awaited<ReturnType<typeof getMigration>>["openingBalances"][number];

/** Was das Ergebnis sagt, in einer Zeile */
function ergebnisText(a: Bestand, gmbh: boolean): string {
  switch (a.ergebnis) {
    case "passt":
      // Die Eröffnung nimmt nur Entschiedenes: auch ein passender Stand will dort erst bestätigt sein
      return gmbh ? "passt zum Stand in Haben, für die Eröffnung noch bestätigen" : "passt zum Stand in Haben";
    case "abweichung":
      return `weicht um ${formatEuro(Math.abs(a.differenz ?? 0))} vom Stand in Haben ab (Haben ${formatEuro(a.haben ?? 0)})`;
    case "unsicher":
      return "unsicher, bitte prüfen";
    case "bestaetigt":
      return `bestätigt am ${formatDateTime(a.entscheidung!.am)}`;
    case "festgelegt":
      return `festgelegt auf ${formatEuro(a.entscheidung!.betrag)} am ${formatDateTime(a.entscheidung!.am)}`;
  }
}

/**
 * Anfangsbestand der Bankkonten aus sevDesk (#472): Stand am Stichtag je passendem Bankkonto, gegen den Stand in Haben
 * geprüft. Unsicheres bestätigt oder legt eine Person fest; das ist ein Nachtrag, keine Buchung.
 */
export function Anfangsbestaende({ bestaende, gmbh }: { bestaende: Bestand[]; gmbh: boolean }) {
  const router = useRouter();
  const decide = useServerFn(decideOpeningBalance);
  const { busy, notice, run } = useAction();
  const [bestaetigen, setBestaetigen] = useState<Bestand | null>(null);
  const [festlegen, setFestlegen] = useState<Bestand | null>(null);
  // Nach dem Bestätigen fällt der Knopf weg; der Fokus geht auf die Zeile des Kontos statt verloren
  const [fokus, setFokus] = useState<string | null>(null);
  useEffect(() => {
    if (fokus) document.getElementById(`anfangsbestand-${fokus}`)?.focus();
  }, [fokus]);
  if (bestaende.length === 0) return null;
  const stichtag = bestaende[0]!.stichtag;

  const confirm = (a: Bestand) =>
    void run(async () => {
      setBestaetigen(null);
      await decide({ data: { bankAccountId: a.bankAccountId, stichtag: a.stichtag, art: "confirmed", betrag: a.sevdesk, gesehen: a.sevdesk } });
      await router.invalidate();
      setFokus(a.bankAccountId);
    });

  return (
    <section className="card stack" aria-labelledby="anfangsbestand-heading">
      <h2 id="anfangsbestand-heading" style={{ margin: 0 }}>
        Anfangsbestand der Bankkonten
      </h2>
      <p className="small muted" style={{ margin: 0 }}>
        Stand in sevDesk am Stichtag {formatDate(stichtag)}, aus den archivierten Umsätzen, verglichen mit dem Stand, mit dem Haben das Konto führt. Ist er
        unsicher, bestätige ihn oder trag den Stand vom Kontoauszug ein. Gebucht wird nichts
        {gmbh ? "; der Betrag steht danach als Vorschlag in der Eröffnungsbuchung" : ""}.
      </p>
      <ul className="checks">
        {bestaende.map((a) => {
          const ok = a.ergebnis === "passt" || a.ergebnis === "bestaetigt" || a.ergebnis === "festgelegt";
          return (
            <li key={a.bankAccountId}>
              <span className={ok ? "ok" : "open"} aria-hidden="true">
                <Icon name={ok ? "check" : "alert"} />
              </span>
              <span className="stack" style={{ gap: 4 }} id={`anfangsbestand-${a.bankAccountId}`} tabIndex={-1}>
                <span>
                  {a.name}: <span className="amount">{formatEuro(a.sevdesk)}</span>, {ergebnisText(a, gmbh)}
                  <span className="visually-hidden">{ok ? " – erfüllt" : " – offen"}</span>
                </span>
                {/* Absätze, keine Liste: li in .checks wären selbst Zeilen des Rasters */}
                {a.ergebnis === "unsicher" &&
                  a.gruende.map((g) => (
                    <span key={g} className="small muted">
                      {g}
                    </span>
                  ))}
              </span>
              <span className="actions">
                {/* In fremder Währung nur festlegen, in Euro: der Betrag aus sevDesk käme sonst unverändert als Euro in die Eröffnung */}
                {a.ergebnis !== "bestaetigt" && !a.fremdwaehrung && (
                  <button type="button" className="btn btn-sm" onClick={() => setBestaetigen(a)} disabled={busy} aria-label={`Bestätigen: ${a.name}`}>
                    Bestätigen
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => setFestlegen(a)} disabled={busy} aria-label={`Betrag festlegen: ${a.name}`}>
                  Betrag festlegen
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <NoticeBanner notice={notice} />
      <ConfirmDialog
        open={bestaetigen !== null}
        title={`Anfangsbestand von ${bestaetigen?.name ?? ""} bestätigen?`}
        confirmLabel="Bestätigen"
        facts={
          bestaetigen
            ? [
                { label: "Stichtag", value: formatDate(bestaetigen.stichtag) },
                { label: "Stand in sevDesk", value: formatEuro(bestaetigen.sevdesk), strong: true },
                { label: "Stand in Haben", value: bestaetigen.haben === null ? "–" : formatEuro(bestaetigen.haben) },
              ]
            : []
        }
        onConfirm={() => bestaetigen && confirm(bestaetigen)}
        onClose={() => setBestaetigen(null)}
      >
        <p>Vergleiche den Stand mit dem Kontoauszug zum Stichtag. Die Bestätigung steht im Änderungsprotokoll; eine spätere ersetzt sie.</p>
      </ConfirmDialog>
      {festlegen && <Festlegen bestand={festlegen} onClose={() => setFestlegen(null)} />}
    </section>
  );
}

function Festlegen({ bestand, onClose }: { bestand: Bestand; onClose: () => void }) {
  const router = useRouter();
  const decide = useServerFn(decideOpeningBalance);
  const { busy, notice, run } = useAction();
  const [betrag, setBetrag] = useState("");
  const [notiz, setNotiz] = useState("");
  const cents = parseEuro(betrag);
  const { form, error, check } = useSubmitCheck({
    betrag: betrag.trim() === "" ? "Stand am Stichtag fehlt." : cents === null ? "Stand am Stichtag ist kein gültiger Betrag." : null,
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check() || cents === null) return;
    void run(async () => {
      await decide({ data: { bankAccountId: bestand.bankAccountId, stichtag: bestand.stichtag, art: "set", betrag: cents, gesehen: bestand.sevdesk, notiz } });
      await router.invalidate();
      onClose();
    });
  }

  return (
    <FormDialog open title={`Anfangsbestand von ${bestand.name}`} onClose={onClose}>
      <form ref={form} className="stack" onSubmit={onSubmit} noValidate>
        <p style={{ margin: 0 }}>
          Stand am Ende des {formatDate(bestand.stichtag)} laut Kontoauszug. sevDesk nennt {formatEuro(bestand.sevdesk)}
          {bestand.haben === null ? "" : `, Haben ${formatEuro(bestand.haben)}`}.
        </p>
        <Field label="Stand am Stichtag" error={error("betrag")}>
          {(control) => <input {...control} className="amount" value={betrag} onChange={(e) => setBetrag(e.target.value)} required autoFocus />}
        </Field>
        <Field label="Notiz (optional)" hint="Etwa woher der Betrag stammt">
          {(control) => <input {...control} value={notiz} onChange={(e) => setNotiz(e.target.value)} maxLength={500} />}
        </Field>
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Festlegen
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
