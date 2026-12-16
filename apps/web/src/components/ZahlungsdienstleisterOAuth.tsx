import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { startPspOAuthFn } from "../server/functions/zahlungsdienstleister.ts";
import type { Config, PspAnbieter } from "./ZahlungsdienstleisterFormular.tsx";
import { errorMessage } from "../lib/format.ts";

/** Bewusster Link zum Anbieter: funktioniert auch mit der auf Haben begrenzten CSP form-action. */
export function ZahlungsdienstleisterOAuth({
  anbieter,
  config,
  form,
  verbindungId,
  nebenaktion = false,
}: {
  anbieter: PspAnbieter;
  config: Config;
  form: React.RefObject<HTMLFormElement | null>;
  verbindungId?: string;
  nebenaktion?: boolean;
}) {
  const start = useServerFn(startPspOAuthFn);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const klasse = nebenaktion ? "btn" : "btn btn-primary";
  async function beginnen() {
    if (!form.current) return;
    setBusy(true);
    setError(null);
    try {
      const values = new FormData(form.current);
      const eingabe = Object.fromEntries(anbieter.felder.filter((f) => f.art === "geheim").map((f) => [f.name, String(values.get(f.name) ?? "")]));
      setUrl((await start({ data: { id: verbindungId, provider: anbieter.provider, config, eingabe } })).url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      {error && <p role="alert">{error}</p>}
      {url ? (
        <a href={url} className={klasse} rel="noreferrer">
          Bei {anbieter.name} freigeben
        </a>
      ) : (
        <button type="button" className={klasse} disabled={busy} onClick={() => void beginnen()}>
          {busy ? "Bereite Anmeldung vor …" : `Mit ${anbieter.name} verbinden`}
        </button>
      )}
    </div>
  );
}
