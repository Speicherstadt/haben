import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { neuPruefenErlaubt, nichtAngemeldet } from "../lib/anmeldestatus.ts";
import { AuthKarte } from "./AuthKarte.tsx";

/** true im Inhalt des App-Layouts (`_app.tsx`); außerhalb, etwa bei einer unbekannten Adresse, fehlt die Navigation */
export const ImAppLayout = createContext(false);

function Fehlerseite({ titel, text }: { titel: string; text: string }) {
  const imLayout = useContext(ImAppLayout);
  const inhalt = (
    <>
      <p className="muted">{text}</p>
      <div className="actions">
        <Link to="/" className="btn">
          Zur Übersicht
        </Link>
      </div>
    </>
  );
  // Ohne Navigation steht die Meldung in derselben Karte wie die Anmeldung, sonst klebte sie oben links am Fenster
  if (!imLayout) return <AuthKarte titel={titel}>{inhalt}</AuthKarte>;
  return (
    <div className="fehlerseite">
      <h1>{titel}</h1>
      {inhalt}
    </div>
  );
}

export function NichtGefunden() {
  return <Fehlerseite titel="Seite nicht gefunden" text="Diese Adresse gibt es nicht, oder der Datensatz wurde gelöscht." />;
}

/** Letzte neue Prüfung des Anmeldestatus nach einer Ablehnung ohne Sitzung (nur im Browser, aus dem Effekt) */
const neuGeprueft = { zuletzt: 0 };

/**
 * Ohne die Meldung des Fehlers: Bei einer ungültigen Adresse ist sie nur das JSON der Prüfung. Lehnt ein Loader ohne
 * gültige Sitzung ab, etwa nach einer Navigation, die nur die Suche ändert und deshalb den gemerkten Anmeldestatus nahm
 * (#2250), prüft `router.invalidate` das App-Layout neu: Es leitet dann wie beim Seitenwechsel zur Anmeldung, nach Ablauf
 * der SSO-Frist zur erneuten Anmeldung (#2048)
 */
export function SeitenFehler({ error }: Pick<ErrorComponentProps, "error">) {
  const router = useRouter();
  const abgelehnt = nichtAngemeldet(error);
  // Je Fehler nur einmal, auch wenn React den Effekt im Entwicklungsmodus doppelt ausführt
  const behandelt = useRef<unknown>(null);
  const [aufgegeben, setAufgegeben] = useState(false);
  useEffect(() => {
    if (!abgelehnt || behandelt.current === error) return;
    behandelt.current = error;
    if (neuPruefenErlaubt(neuGeprueft)) void router.invalidate();
    else setAufgegeben(true);
  }, [abgelehnt, error, router]);
  if (abgelehnt && !aufgegeben) return <SeitenLaden />;
  return <Fehlerseite titel="Seite konnte nicht geladen werden" text="Die Adresse ist ungültig, oder beim Laden ist ein Fehler aufgetreten." />;
}

/** Ruhige Ladeansicht für den Wechsel auf eine noch nicht geladene Seite; der Text blendet verzögert ein, damit schnelle Wechsel nicht flackern */
export function SeitenLaden() {
  return (
    <div className="seitenladen" role="status" aria-live="polite">
      <p className="muted">Seite wird geladen …</p>
    </div>
  );
}
