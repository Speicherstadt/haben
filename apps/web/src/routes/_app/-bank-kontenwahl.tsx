import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { KontenWahl } from "../../components/KontenWahl.tsx";
import { errorMessage } from "../../lib/format.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { chooseBankAccounts, getBankKontenwahl } from "../../server/functions/bank.ts";

type Wahl = Awaited<ReturnType<typeof getBankKontenwahl>>;

/**
 * „Konten wählen“ bei Enable Banking (#2168): nach der Rückleitung der Bank oder später an der Verbindung, aus den Konten,
 * die die Bank beim Verbinden freigegeben hat. Nach „Übernehmen“ ruft Haben die gewählten gleich ab.
 */
export function KontenwahlForm({
  id,
  hinweis,
  onFertig,
  onAbbrechen,
}: {
  id: string;
  /** Hinweise der Rückleitung, etwa zu Konten in Fremdwährung oder ohne IBAN */
  hinweis: string | null;
  onFertig: (ergebnis: { ok: boolean; message: string }) => void;
  onAbbrechen: () => void;
}) {
  const laden = useServerFn(getBankKontenwahl);
  const waehlen = useServerFn(chooseBankAccounts);
  const [wahl, setWahl] = useState<Wahl | null>(null);
  const [auswahl, setAuswahl] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { form, error: fehler, check } = useSubmitCheck({ konten: auswahl.length === 0 ? "Mindestens ein Konto muss gewählt sein." : null });

  useEffect(() => {
    laden({ data: id })
      .then((w) => {
        setWahl(w);
        setAuswahl(w.konten.filter((k) => k.gewaehlt).map((k) => k.uid));
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [laden, id]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !wahl || !check()) return;
    setBusy(true);
    setError(null);
    try {
      onFertig(await waehlen({ data: { id, uids: auswahl } }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form ref={form} onSubmit={onSubmit} className="stack" style={{ gap: 12, maxWidth: 560 }} aria-label="Konten wählen" noValidate>
      {wahl ? (
        <KontenWahl
          legend={`Konten bei ${wahl.aspspName}`}
          konten={wahl.konten.map((k) => ({ key: k.uid, name: k.bezeichnung || "Konto", iban: k.iban, gesperrt: k.gesperrt }))}
          auswahl={auswahl}
          setAuswahl={setAuswahl}
          fehler={fehler("konten")}
        />
      ) : (
        !error && <p className="muted">Lade Konten …</p>
      )}
      {hinweis && (
        <p className="small muted" style={{ margin: 0 }}>
          {hinweis}
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        Deine Zustimmung bei der Bank gilt weiter für alle freigegebenen Konten, auch für die abgewählten; einschränken kannst du sie nur bei der Bank. Ein neu
        eröffnetes Konto erscheint hier erst nach „Neu anmelden“.
      </p>
      {error && (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={onAbbrechen} disabled={busy}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Rufe ab …" : "Übernehmen"}
        </button>
      </div>
    </form>
  );
}
