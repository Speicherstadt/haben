import { Link } from "@tanstack/react-router";

/** Solange der Entwurf fehlt: Er lädt noch, ließ sich nicht laden, oder es gibt keinen E-Mail-Zugang */
export function FormUnavailable({ loading, error, onBack }: { loading: boolean; error: string | null; onBack: (() => void) | undefined }) {
  if (loading && !error)
    return (
      <p className="small muted" style={{ margin: 0 }}>
        Lädt …
      </p>
    );
  return (
    <>
      {error ? (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      ) : (
        <p className="small" style={{ margin: 0 }}>
          Für den Versand fehlt noch der E-Mail-Zugang:{" "}
          <Link to="/einstellungen" search={{ bereich: "email" }}>
            Einstellungen › E-Mail
          </Link>
          .
        </p>
      )}
      {onBack && (
        <div className="actions">
          <button type="button" className="btn" onClick={onBack}>
            Zurück
          </button>
        </div>
      )}
    </>
  );
}
