import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { fetchFromForConnect, storedFetchFrom } from "../lib/bank-connect.ts";
import { errorMessage, formatDate } from "../lib/format.ts";
import { useHeute } from "../lib/heute.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { connectVivid } from "../server/functions/vivid.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NewTabLink } from "./NewTabLink.tsx";
import type { VividErgebnis, VividVerbindung } from "./VividAbruf.tsx";

const VIVID_ANLEITUNG = "https://github.com/Speicherstadt/haben/blob/main/docs/installation-anbindungen.md#kontoabruf-über-vivid";

/** Ein Konto, das der neue Schlüssel nicht freigibt, behält den alten; weitere kommen dazu */
function erklaerung(verbindung: VividVerbindung): string {
  const konten = verbindung.accounts.filter((a) => !a.ohneAbruf).map((a) => a.name);
  const bisher = konten.length > 0 ? ` Bisher ruft Haben ${new Intl.ListFormat("de").format(konten)} ab.` : "";
  return `Der neue Schlüssel löst den gespeicherten für alle Konten ab, die er freigibt.${bisher}`;
}

/**
 * API-Schlüssel für die Vivid Business API (#1393): „Bank hinzufügen › Vivid Business“ oder mit `verbindung` „Zugang ändern“.
 * Ein neuer Schlüssel für dieselben Konten löst den alten auf dem Server ab. „Umsätze abrufen ab“ wirkt nur auf Konten, die
 * Haben noch nie abgerufen hat, auch auf solche, die erst der neue Schlüssel freigibt.
 */
export function VividDialog({
  verbindung,
  onErgebnis,
  onClose,
}: {
  verbindung: VividVerbindung | null;
  /** Lädt die Seite neu und schließt den Dialog */
  onErgebnis: (ergebnis: VividErgebnis) => Promise<void>;
  onClose: () => void;
}) {
  const connect = useServerFn(connectVivid);
  const today = useHeute();
  const [apiKey, setApiKey] = useState("");
  const [fetchFrom, setFetchFrom] = useState(storedFetchFrom(verbindung?.accounts.filter((a) => !a.syncedTo) ?? [], today));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    form,
    error: fehler,
    check,
  } = useSubmitCheck({
    apiKey: apiKey.trim() ? null : "Der API-Schlüssel fehlt.",
    fetchFrom: fetchFrom > today ? `Wähle einen Tag bis ${formatDate(today)} oder lass das Feld leer.` : null,
  });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !check()) return;
    setBusy(true);
    setError(null);
    try {
      await onErgebnis(await connect({ data: { apiKey: apiKey.trim(), fetchFrom: fetchFromForConnect(fetchFrom, today) } }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <FormDialog open title={verbindung ? "Zugang zu Vivid Business ändern" : "Vivid Business verbinden"} onClose={onClose} gesperrt={busy}>
      <form ref={form} onSubmit={onSubmit} noValidate>
        <p className="small muted" style={{ marginBottom: 0 }}>
          {verbindung
            ? erklaerung(verbindung)
            : "Haben ordnet deine Vivid-Konten über die IBAN zu und legt fehlende an. Ohne API-Schlüssel geht Vivid wie jede andere Bank über Enable Banking."}
        </p>
        <Field
          label="API-Schlüssel"
          error={fehler("apiKey")}
          hint={
            <>
              In Vivid Business unter API › Add API token, mit den Rechten accounts:read und transactions:read. Haben speichert ihn verschlüsselt.{" "}
              <NewTabLink href={VIVID_ANLEITUNG}>Anleitung</NewTabLink>
            </>
          }
        >
          {(control) => (
            <input
              {...control}
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="vivid_sk_v1_…"
              autoComplete="off"
              spellCheck={false}
              required
            />
          )}
        </Field>
        <Field
          label="Umsätze abrufen ab"
          error={fehler("fetchFrom")}
          hint="Gilt für Konten, die noch nie abgerufen wurden. Vivid liefert die letzten 90 Tage. Ältere Umsätze importierst du vor dem Verbinden per Datei."
        >
          {(control) => <DatumFeld {...control} value={fetchFrom} max={today} onChange={setFetchFrom} />}
        </Field>
        {error && (
          <div className="banner banner-danger" role="alert">
            {error}
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Verbinde …" : verbindung ? "Zugang ändern" : "Verbinden"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
