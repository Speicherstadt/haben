import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { fetchFromForConnect, storedFetchFrom } from "../lib/bank-connect.ts";
import { errorMessage, fehlerFelder, formatDate } from "../lib/format.ts";
import { useHeute } from "../lib/heute.ts";
import type { Notice } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { vividSchluesselFehler } from "../lib/vivid-schluessel.ts";
import { connectVivid } from "../server/functions/vivid.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NewTabLink } from "./NewTabLink.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import type { VividErgebnis, VividVerbindung } from "./VividAbruf.tsx";

const VIVID_ANLEITUNG = "https://github.com/Speicherstadt/haben/blob/main/docs/installation-anbindungen.md#kontoabruf-über-vivid";

/** Ein Konto, das der neue Schlüssel nicht freigibt, behält den alten; weitere kommen dazu */
function erklaerung(verbindung: VividVerbindung): string {
  const konten = verbindung.accounts.filter((a) => !a.ohneAbruf).map((a) => a.name);
  const bisher = konten.length > 0 ? ` Bisher ruft Haben ${new Intl.ListFormat("de").format(konten)} ab.` : "";
  return `Der neue Schlüssel löst den gespeicherten für alle Konten ab, die er freigibt.${bisher}`;
}

type VividDialogProps = {
  verbindung: VividVerbindung | null;
  /** Lädt die Seite neu und schließt den Dialog */
  onErgebnis: (ergebnis: VividErgebnis) => Promise<void>;
  onClose: () => void;
};

/** Eingaben, Prüfung und Absenden. Lehnt Vivid den Schlüssel ab, steht das an seinem Feld, und das Feld bekommt den Fokus. */
function useZugang({ verbindung, onErgebnis }: Omit<VividDialogProps, "onClose">) {
  const connect = useServerFn(connectVivid);
  const today = useHeute();
  const [apiKey, setApiKey] = useState("");
  const [fetchFrom, setFetchFrom] = useState(storedFetchFrom(verbindung?.accounts.filter((a) => !a.syncedTo) ?? [], today));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [abgelehnt, setAbgelehnt] = useState<string>();
  const schluesselFeld = useRef<HTMLInputElement>(null);
  const { form, error, check } = useSubmitCheck({
    apiKey: vividSchluesselFehler(apiKey),
    fetchFrom: fetchFrom > today ? `Wähle einen Tag bis ${formatDate(today)} oder lass das Feld leer.` : null,
  });
  // Erst nach dem Lauf: Gesperrt nähme das Feld den Fokus nicht an
  useEffect(() => {
    if (abgelehnt && !busy) schluesselFeld.current?.focus();
  }, [abgelehnt, busy]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !check()) return;
    setBusy(true);
    setNotice(null);
    setAbgelehnt(undefined);
    try {
      await onErgebnis(await connect({ data: { apiKey: apiKey.trim(), fetchFrom: fetchFromForConnect(fetchFrom, today) } }));
    } catch (e) {
      if (fehlerFelder(e).includes("apiKey")) setAbgelehnt(errorMessage(e));
      else setNotice({ tone: "danger", text: errorMessage(e) });
      setBusy(false);
    }
  }

  return {
    form: { ref: form, onSubmit },
    busy,
    notice,
    today,
    schluessel: {
      ref: schluesselFeld,
      value: apiKey,
      fehler: error("apiKey") ?? abgelehnt,
      aendern(wert: string) {
        setApiKey(wert);
        setAbgelehnt(undefined);
      },
    },
    abrufenAb: { value: fetchFrom, fehler: error("fetchFrom"), aendern: setFetchFrom },
  };
}

const knopf = (aendern: boolean, busy: boolean) => (aendern ? (busy ? "Ändere …" : "Zugang ändern") : busy ? "Verbinde …" : "Verbinden");

/**
 * API-Schlüssel für die Vivid Business API (#1393): „Bank hinzufügen › Vivid Business“ oder mit `verbindung` „Zugang ändern“.
 * Ein neuer Schlüssel für dieselben Konten löst den alten auf dem Server ab. „Umsätze abrufen ab“ wirkt nur auf Konten, die
 * Haben noch nie abgerufen hat, auch auf solche, die erst der neue Schlüssel freigibt.
 */
export function VividDialog({ verbindung, onErgebnis, onClose }: VividDialogProps) {
  const { form, busy, notice, today, schluessel, abrufenAb } = useZugang({ verbindung, onErgebnis });
  return (
    <FormDialog open title={verbindung ? "Zugang zu Vivid Business ändern" : "Vivid Business verbinden"} onClose={onClose} gesperrt={busy}>
      <form {...form} noValidate>
        <fieldset className="fieldset-plain stack vivid-zugang" disabled={busy}>
          <p className="small muted" style={{ marginBottom: 0 }}>
            {verbindung
              ? erklaerung(verbindung)
              : "Haben ordnet deine Vivid-Konten über die IBAN zu und legt fehlende an. Ohne API-Schlüssel geht Vivid wie jede andere Bank über Enable Banking."}
          </p>
          <Field
            label="API-Schlüssel"
            error={schluessel.fehler}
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
                ref={schluessel.ref}
                type="password"
                value={schluessel.value}
                onChange={(e) => schluessel.aendern(e.target.value)}
                placeholder="vivid_sk_v1_…"
                autoComplete="off"
                spellCheck={false}
                required
              />
            )}
          </Field>
          <Field
            label="Umsätze abrufen ab"
            error={abrufenAb.fehler}
            hint="Gilt für Konten, die noch nie abgerufen wurden. Vivid liefert die letzten 90 Tage. Ältere Umsätze importierst du vor dem Verbinden per Datei."
          >
            {(control) => <DatumFeld {...control} value={abrufenAb.value} max={today} onChange={abrufenAb.aendern} />}
          </Field>
        </fieldset>
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {knopf(verbindung !== null, busy)}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
