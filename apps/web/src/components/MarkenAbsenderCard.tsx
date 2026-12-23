import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { hatAbsender } from "../lib/marken-versand.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { sendMarkenTestMail } from "../server/functions/mail.ts";
import { saveMarkenAbsender } from "../server/functions/markenprofile.ts";
import { Field } from "./Field.tsx";
import type { MarkenprofilOption } from "./MarkenprofilWahl.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { ScrollTable } from "./ScrollTable.tsx";
import { Trait } from "./Status.tsx";

interface Absender {
  mailFromAddress: string;
  mailFromName: string;
  mailReplyTo: string;
}

interface Zeile extends MarkenprofilOption, Absender {}

/** Was gilt, wo das Profil nichts angibt: der Absender aus der Karte „E-Mail-Versand“ */
interface Zugang {
  fromAddress: string;
  fromName: string;
  replyTo: string;
  /** Empfänger der Test-Mail, beim Zugang der Instanz zunächst leer, wenn sich der Inhaber über SSO anmeldet */
  reminderTo: string;
  /** Zugang der Instanz (#2758): Absenderadresse und -name gibt der Betreiber vor, die Oberfläche kennt sie nicht */
  managed?: boolean;
}

/** Der Absender, der für ein Profil gilt */
function absenderText(row: Zeile, firma: Zugang): string {
  const antwort = row.mailReplyTo || (hatAbsender(row) ? firma.replyTo : "");
  const wer = firma.managed ? row.mailFromName : hatAbsender(row) && `${row.mailFromName || firma.fromName} <${row.mailFromAddress || firma.fromAddress}>`;
  return [wer || "Absender aus dem E-Mail-Versand", antwort && `Antworten an ${antwort}`].filter(Boolean).join(" · ");
}

const adresseProblem = (wert: string) => (wert.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wert.trim()) ? "Keine gültige E-Mail-Adresse." : null);

/**
 * Absender je Markenprofil (#245): Rechnungen, Angebote und Mahnungen einer Marke gehen unter ihrem Namen hinaus, über
 * denselben Zugang. Die Karte steht erst da, wenn es mehrere Profile gibt oder eines schon einen eigenen Absender hat.
 */
export function MarkenAbsenderCard({ profile, zugang, companyName }: { profile: Zeile[]; zugang: Zugang | null; companyName: string }) {
  const [offen, setOffen] = useState<Zeile | null>(null);
  const router = useRouter();
  const test = useServerFn(sendMarkenTestMail);
  const { busy, notice, setNotice, run } = useAction();
  if (!zugang || (profile.length < 2 && !profile.some(hatAbsender))) return null;
  const firma = { ...zugang, fromName: zugang.managed ? "" : zugang.fromName || companyName || "Haben" };

  const testen = (row: Zeile) =>
    void run(async () => {
      const result = await test({ data: row.id });
      const fehler = result.ok ? result.sentFolderError : `Test-Mail für „${row.name}“ fehlgeschlagen: ${result.error}`;
      setNotice(
        fehler
          ? { tone: "danger", text: fehler }
          : { tone: "ok", text: `Test-Mail für „${row.name}“ an ${zugang.reminderTo} gesendet. Sieh dort nach, wer als Absender dasteht.` },
      );
      await router.invalidate();
    });

  return (
    <section className="card stack" aria-labelledby="marken-absender-heading">
      <h2 id="marken-absender-heading">Absender je Markenprofil</h2>
      <p className="small muted" style={{ margin: 0 }}>
        {zugang.managed
          ? "Rechnungen, Angebote und Mahnungen einer Marke gehen unter ihrem Namen hinaus. Die Absenderadresse gibt die Konfiguration der Instanz vor; trag deshalb ein, wohin Antworten gehen. Erinnerungen an Fristen behalten den Absender der Instanz."
          : "Rechnungen, Angebote und Mahnungen einer Marke gehen unter ihrem Absender hinaus, über den Zugang oben. Dafür muss dein E-Mail-Anbieter die Adresse für diesen Zugang erlauben. Lehnt er sie ab, sendet Haben nichts; manche Anbieter setzen aber ohne Meldung die Adresse des Zugangs ein. Sieh deshalb in der Test-Mail nach, wer als Absender dasteht. Erinnerungen an Fristen behalten den Absender von oben."}
      </p>
      <AbsenderTabelle profile={profile} firma={firma} busy={busy} onBearbeiten={setOffen} onTest={testen} />
      {offen && (
        <AbsenderFormular
          key={offen.id}
          row={offen}
          firma={firma}
          onDone={(text) => {
            setOffen(null);
            if (text) setNotice({ tone: "ok", text });
          }}
        />
      )}
      <NoticeBanner notice={notice} />
    </section>
  );
}

/** Die Profile mit dem Absender, der für sie gilt, und den Knöpfen je Zeile */
function AbsenderTabelle({
  profile,
  firma,
  busy,
  onBearbeiten,
  onTest,
}: {
  profile: Zeile[];
  firma: Zugang;
  busy: boolean;
  onBearbeiten: (row: Zeile) => void;
  onTest: (row: Zeile) => void;
}) {
  return (
    <ScrollTable className="report-table">
      <thead>
        <tr>
          <th scope="col">Profil</th>
          <th scope="col">
            <span className="visually-hidden">Aktionen</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {profile.map((row) => (
          <tr key={row.id}>
            <td>
              {row.name} {row.isDefault && <Trait>Standard</Trait>}
              <div className="small muted" style={{ overflowWrap: "anywhere" }}>
                {absenderText(row, firma)}
              </div>
            </td>
            <td>
              <div className="actions" style={{ justifyContent: "flex-end" }}>
                {firma.reminderTo && (
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onTest(row)} aria-label={`Test-Mail für ${row.name} senden`}>
                    Test-Mail
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => onBearbeiten(row)}
                  aria-label={`Absender von ${row.name} bearbeiten`}
                >
                  Bearbeiten
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </ScrollTable>
  );
}

/** Absender, Absendername und Antwortadresse eines Profils; leer gilt der Wert aus dem E-Mail-Versand */
function AbsenderFormular({ row, firma, onDone }: { row: Zeile; firma: Zugang; onDone: (text: string | null) => void }) {
  const router = useRouter();
  const save = useServerFn(saveMarkenAbsender);
  const { busy, notice, run } = useAction();
  const [eingabe, setEingabe] = useState<Absender>({ mailFromAddress: row.mailFromAddress, mailFromName: row.mailFromName, mailReplyTo: row.mailReplyTo });
  const { form, error, check } = useSubmitCheck({ adresse: adresseProblem(eingabe.mailFromAddress), antwort: adresseProblem(eingabe.mailReplyTo) });
  const setze = (feld: keyof Absender) => (event: { target: { value: string } }) => setEingabe((e) => ({ ...e, [feld]: event.target.value }));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await save({ data: { id: row.id, absender: eingabe } });
      await router.invalidate();
      onDone(`Absender von „${row.name}“ gespeichert.`);
    });
  }

  return (
    <form ref={form} className="stack" onSubmit={onSubmit} noValidate aria-label={`Absender von ${row.name}`}>
      <div className={firma.managed ? undefined : "form-row cols-2"}>
        {!firma.managed && (
          <Field label="Absender" hint="Leer: Absender aus dem E-Mail-Versand" error={error("adresse")}>
            {(control) => (
              <input
                {...control}
                type="email"
                value={eingabe.mailFromAddress}
                maxLength={320}
                autoCapitalize="off"
                autoFocus
                placeholder={firma.fromAddress}
                onChange={setze("mailFromAddress")}
              />
            )}
          </Field>
        )}
        <Field label="Absendername" hint="Etwa der Name der Marke">
          {(control) => (
            <input
              {...control}
              value={eingabe.mailFromName}
              maxLength={200}
              autoFocus={firma.managed}
              placeholder={firma.fromName}
              onChange={setze("mailFromName")}
            />
          )}
        </Field>
      </div>
      <Field label="Antworten an" hint="Leer: wie im E-Mail-Versand" error={error("antwort")}>
        {(control) => (
          <input
            {...control}
            type="email"
            value={eingabe.mailReplyTo}
            maxLength={320}
            autoCapitalize="off"
            placeholder={firma.replyTo}
            onChange={setze("mailReplyTo")}
          />
        )}
      </Field>
      <div className="actions">
        <button type="button" className="btn" onClick={() => onDone(null)} disabled={busy}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Speichern
        </button>
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
}
