import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  brichSsoErneuerungAb,
  erneuereSsoVonHand,
  oeffneSsoPopupErneut,
  schliesseSsoErneuerungHinweis,
  ssoErneuerungStand,
  ssoErneuerungStandServer,
  ssoErneuerungText,
  subscribeSsoErneuerung,
} from "../lib/sso-erneuerung.ts";
import { useRevealWhen } from "../lib/use-page-head.ts";

/** Ein zentraler Zustand für alle Formulare; kein Seitenwechsel und kein Neuladen während der Anmeldung. */
export function SsoErneuerungStatus() {
  const status = useSyncExternalStore(subscribeSsoErneuerung, ssoErneuerungStand, ssoErneuerungStandServer);
  const abschluss = status.art === "fehler" || status.art === "manuell-erneuert" ? status : null;
  const ref = useRevealWhen<HTMLDivElement>(abschluss);
  const fokusImHinweis = useRef(false);
  useEffect(() => {
    if (status.art === "laeuft" || !fokusImHinweis.current) return;
    fokusImHinweis.current = false;
    if (document.activeElement === document.body) document.getElementById("inhalt")?.focus({ preventScroll: true });
  }, [status.art]);
  useEffect(() => {
    if (status.art !== "fehler") return;
    // Das Formular gibt den Fokus erst nach dem Busy-Ende zurück; danach muss der Fehler das Bild bestimmen.
    const frame = requestAnimationFrame(() => {
      document.getElementById("inhalt")?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [status, ref]);
  const fokusMerken = () => {
    fokusImHinweis.current = true;
  };
  if (status.art === "ruhig") return null;

  if (status.art === "laeuft") {
    return (
      <div ref={ref} className="banner banner-info" role="status" data-testid="sso-erneuern-status" onFocusCapture={fokusMerken}>
        <p>Die Anmeldung wird in einem separaten Fenster erneuert. Deine Eingaben bleiben auf dieser Seite erhalten.</p>
        <div className="actions">
          <button type="button" className="btn" onClick={brichSsoErneuerungAb}>
            Abbrechen
          </button>
          <button type="button" className="btn" onClick={oeffneSsoPopupErneut}>
            Anmeldefenster erneut öffnen
          </button>
        </div>
      </div>
    );
  }

  if (status.art === "manuell-erneuert") {
    return (
      <div ref={ref} className="banner banner-ok" role="status" data-testid="sso-erneuern-status" onFocusCapture={fokusMerken}>
        <p>Anmeldung erneuert. Führe den Vorgang jetzt erneut aus.</p>
        <div className="actions">
          <button type="button" className="btn" onClick={schliesseSsoErneuerungHinweis}>
            Hinweis schließen
          </button>
        </div>
      </div>
    );
  }

  const feststehend = status.grund === "konto" || status.grund === "rolle";
  return (
    <div ref={ref} className="banner banner-danger" role="alert" data-testid="sso-erneuern-status" onFocusCapture={fokusMerken}>
      <p>
        {ssoErneuerungText(status.grund)} Der Vorgang wurde nicht ausgeführt. Deine Eingaben bleiben erhalten.
        {feststehend ? " Bitte prüfe die Anmeldung, bevor du weiterarbeitest." : ""}
      </p>
      <div className="actions">
        <button type="button" className="btn" onClick={schliesseSsoErneuerungHinweis}>
          Hinweis schließen
        </button>
        {!feststehend && (
          <button type="button" className="btn" onClick={() => void erneuereSsoVonHand()}>
            Anmeldung erneuern
          </button>
        )}
      </div>
    </div>
  );
}
