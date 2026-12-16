import { formatEuro, formatRate, kalenderjahr } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { formatDate } from "../lib/format.ts";
import { nachPruefung } from "../lib/felder-pruefen.ts";
import { adoptKorrekturVorStartFn, type readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { replaceContactChoice, savedAsChoice } from "./ContactCombobox.tsx";
import { CustomerSection, FormMessages } from "./ForeignInvoiceParts.tsx";
import { Icon } from "./Icon.tsx";
import { NewContactDialog } from "./NewContactDialog.tsx";

type Read = Awaited<ReturnType<typeof readForeignInvoice>>;
type VorStart = NonNullable<Read["proposal"]["vorStart"]>;

/** Kennzahl der Voranmeldung je Steuersatz (Kz 81: 19 %, Kz 86: 7 %) */
const KENNZAHL: Record<number, string> = { 1900: "Kz 81", 700: "Kz 86" };

/**
 * Storno oder Rechnungskorrektur aus dem Fremdsystem zu einer Rechnung vor dem Start in Haben (#2911): Die Rechnung steht in
 * den alten Büchern. War sie dort bezahlt, bucht Haben die Korrektur, und die Rückzahlung mindert die Steuer; sonst legt
 * Haben das Original nur im Archiv ab. Nummer, Datum und Beträge kommen aus der E-Rechnung und sind nicht änderbar.
 */
export function ForeignCorrectionBeforeStartForm({
  file,
  read,
  vorStart,
  postfach,
  onAdopted,
  onClose,
}: {
  file: File;
  read: Read;
  vorStart: VorStart;
  /** Eintrag unter „Zu übernehmen“ (Postfach oder REST-API), aus dem die Datei kommt */
  postfach?: string;
  /** Statt zur Korrektur zu springen: etwa zur nächsten wartenden Datei unter „Zu übernehmen“ */
  onAdopted?: () => void;
  onClose: () => void;
}) {
  const p = read.proposal;
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [archiviert, setArchiviert] = useState(false);
  const [bezahlt, setBezahlt] = useState<boolean | null>(null);
  const [customers, setCustomers] = useState(read.customers);
  const [contactId, setContactId] = useState(p.contactId ?? "");
  const [newContactName, setNewContactName] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (bezahlt === null) {
      setError(`Bitte angeben, ob die Rechnung ${vorStart.number} im alten Programm bezahlt war.`);
      return;
    }
    if (bezahlt && !contactId) {
      setError("Bitte einen Kunden wählen oder neu anlegen.");
      return;
    }
    const form = new FormData();
    form.set("file", file);
    form.set("korrektur", JSON.stringify({ ...(bezahlt ? { contactId } : {}), number: p.number, issueDate: p.issueDate, bezahlt }));
    if (postfach) form.set("postfach", postfach);
    setBusy(true);
    setError(null);
    try {
      const result = await adoptKorrekturVorStartFn({ data: form });
      setBusy(false);
      if (onAdopted) return onAdopted();
      if (result.status === "archiviert") return setArchiviert(true);
      await router.navigate({ to: "/rechnungen/$id", params: { id: result.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Die Korrektur konnte nicht übernommen werden.");
      setBusy(false);
    }
  }

  if (archiviert)
    return (
      <>
        <div className="form-section">
          <div className="banner banner-ok" role="status">
            Das Original liegt im Archiv unter „Sonstiges“ {kalenderjahr(p.issueDate)}. Gebucht ist nichts.
          </div>
          <UnbezahltSchritte vorStart={vorStart} issueDate={p.issueDate} />
        </div>
        <div className="actions form-footer">
          <button type="button" className="btn" onClick={onClose}>
            Schließen
          </button>
        </div>
      </>
    );

  return (
    <>
      <form
        noValidate
        onSubmit={nachPruefung((e) => void submit(e))}
        aria-label="Storno oder Korrektur vor dem Start"
        style={{ display: "flex", flexDirection: "column" }}
      >
        <FormMessages warnings={[...p.warnings, ...(vorStart.problem ? [vorStart.problem] : [])]} error={error} />
        <div className="form-section">
          <div className="banner banner-info" role="status">
            <Icon name="info" />
            <span>
              Die Datei mindert die Rechnung {vorStart.number}
              {vorStart.issueDate ? ` vom ${formatDate(vorStart.issueDate)}` : ""}. Die Rechnung liegt vor dem Start in Haben
              {vorStart.start ? ` (${formatDate(vorStart.start)})` : ""} und steht in den alten Büchern; Haben übernimmt nur die Korrektur. Nummer und PDF
              bleiben wie im Fremdsystem.
            </span>
          </div>
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 16px" }}>
            <dt className="muted">Nummer</dt>
            <dd style={{ margin: 0 }}>{p.number}</dd>
            <dt className="muted">Datum</dt>
            <dd style={{ margin: 0 }}>{formatDate(p.issueDate)}</dd>
            <dt className="muted">Betrag laut Datei</dt>
            <dd style={{ margin: 0 }}>{formatEuro(vorStart.gross)}</dd>
            {vorStart.behandlung === "kleinunternehmer" && (
              <>
                <dt className="muted">Steuer</dt>
                <dd style={{ margin: 0 }}>nach § 19 UStG, wie die Rechnung</dd>
              </>
            )}
          </dl>
        </div>
        <section className="form-section" aria-labelledby="korrektur-bezahlt">
          <h2 id="korrektur-bezahlt">Rechnung im alten Programm</h2>
          <fieldset className="choice-group">
            <legend>War die Rechnung {vorStart.number} im alten Programm bezahlt?</legend>
            <Wahl
              value="ja"
              checked={bezahlt === true}
              onChange={() => setBezahlt(true)}
              label="Ja, bezahlt"
              hint="Haben bucht die Korrektur. Die Rückzahlung an den Kunden ordnest du ihr im Bankabgleich zu; erst sie mindert die Umsatzsteuer."
            />
            <Wahl
              value="nein"
              checked={bezahlt === false}
              onChange={() => setBezahlt(false)}
              label="Nein, noch offen"
              hint="Haben bucht nichts und legt das Original im Archiv ab. Die offene Forderung buchst du im alten Programm aus."
            />
          </fieldset>
          {bezahlt === false && <UnbezahltSchritte vorStart={vorStart} issueDate={p.issueDate} />}
        </section>
        {bezahlt && (
          <CustomerSection
            proposal={p}
            customers={customers}
            contactId={contactId}
            onContactId={setContactId}
            onNewContact={setNewContactName}
            onContactSaved={(saved) => setCustomers((list) => replaceContactChoice(list, saved, "kunde"))}
          />
        )}
        <div className="actions form-footer">
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {bezahlt === false ? "Im Archiv ablegen" : "Storno oder Korrektur übernehmen"}
          </button>
        </div>
      </form>
      <NewContactDialog
        rolle="kunde"
        name={newContactName}
        onSaved={(saved) => {
          setCustomers((list) => [...list.filter((c) => c.id !== saved.id), savedAsChoice(saved)]);
          setContactId(saved.id);
        }}
        onPickExisting={setContactId}
        onClose={() => setNewContactName(null)}
      />
    </>
  );
}

function Wahl({ value, checked, onChange, label, hint }: { value: string; checked: boolean; onChange: () => void; label: string; hint: string }) {
  const hintId = `korrektur-bezahlt-${value}-hint`;
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input type="radio" name="korrektur-bezahlt" value={value} checked={checked} onChange={onChange} aria-describedby={hintId} />
        <span>{label}</span>
      </label>
      <span id={hintId} className="field-hint">
        {hint}
      </span>
    </div>
  );
}

/**
 * Bei Soll mindert die unbezahlte Korrektur die Steuer im Monat ihres Datums, ohne Buchung in Haben: Um die Minderung ändert
 * man die berechneten Werte der Voranmeldung über „Werte von Hand ändern“, die ganze Kennzahl ersetzt (Entscheidung in #2911).
 */
function UnbezahltSchritte({ vorStart, issueDate }: { vorStart: VorStart; issueDate: string }) {
  if (vorStart.versteuerung !== "soll" || vorStart.minderung.length === 0) return null;
  const monat = `${issueDate.slice(5, 7)}/${kalenderjahr(issueDate)}`;
  return (
    <div className="banner banner-warn" role="status">
      <Icon name="alert" />
      <span>
        Bei Soll-Versteuerung mindert die Korrektur die Umsatzsteuer im {monat}. Ändere in der Voranmeldung {monat} über „Werte von Hand ändern“ die berechneten
        Werte um {vorStart.minderung.map((t) => `${KENNZAHL[t.rate] ?? formatRate(t.rate)} ${formatEuro(t.net)}, Steuer ${formatEuro(t.tax)}`).join("; ")},
        ebenso in der Umsatzsteuererklärung des Jahres.
      </span>
    </div>
  );
}
