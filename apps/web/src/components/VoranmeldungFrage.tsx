import { periodKey, periodLabel, periodsLabel } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useRef, useSyncExternalStore } from "react";
import { folgen, wirkungText } from "../lib/voranmeldung-frage.ts";
import {
  schliesseVoranmeldungHinweis,
  subscribeVoranmeldung,
  type VoranmeldungStand,
  voranmeldungStand,
  voranmeldungStandServer,
} from "../lib/voranmeldung-rueckfrage.ts";
import { useRevealWhen } from "../lib/use-page-head.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

/** Rückfrage vor einer Buchung in eine abgegebene Voranmeldung und die Meldung danach (#4413), einmal im Layout für alle Seiten */
export function VoranmeldungFrage() {
  const stand = useSyncExternalStore(subscribeVoranmeldung, voranmeldungStand, voranmeldungStandServer);
  if (stand.art === "frage") return <Frage {...stand} />;
  if (stand.art === "gebucht") return <Gebucht {...stand} />;
  return null;
}

function Frage({ betroffen, aktion, ausloeser, antwort }: Extract<VoranmeldungStand, { art: "frage" }>) {
  const fokusDanach = useRef(ausloeser instanceof HTMLElement ? ausloeser : null);
  // ConfirmDialog schließt vor dem Bestätigen; die erste Antwort zählt
  const bestaetigt = useRef(false);
  const eine = betroffen.length === 1 ? betroffen[0]! : null;
  return (
    <ConfirmDialog
      open
      title={`Trotz abgegebener ${eine ? `Voranmeldung ${periodLabel(eine)}` : "Voranmeldungen"} ${aktion}?`}
      confirmLabel={`Trotzdem ${aktion}`}
      facts={betroffen.map((b) => ({ label: eine ? "Ändert sich dadurch" : periodLabel(b), value: wirkungText(b) }))}
      fokusDanach={fokusDanach}
      onClose={() => queueMicrotask(() => antwort(bestaetigt.current))}
      onConfirm={() => {
        bestaetigt.current = true;
      }}
    >
      {folgen(betroffen).map((text) => (
        <p key={text}>{text}</p>
      ))}
    </ConfirmDialog>
  );
}

/** Ab so vielen Zeiträumen führt ein Link zur Übersicht statt je einer zum Zeitraum */
const HOECHSTENS_LINKS = 3;

function Gebucht({ zeitraeume, aktion }: Extract<VoranmeldungStand, { art: "gebucht" }>) {
  const ref = useRevealWhen<HTMLDivElement>(zeitraeume);
  const viele = zeitraeume.length > HOECHSTENS_LINKS;
  return (
    <div ref={ref} className="banner banner-info" role="status">
      <p>
        {aktion === "buchen" ? "Gebucht" : "Festgeschrieben"}. Damit weicht Haben von{" "}
        {zeitraeume.length === 1 ? "der abgegebenen Voranmeldung" : "den abgegebenen Voranmeldungen"} {periodsLabel(zeitraeume)} ab. Brauchst du eine
        berichtigte Anmeldung, legst du sie auf der Seite des Zeitraums an.
      </p>
      <div className="actions">
        {viele ? (
          <Link className="btn" to="/umsatzsteuer">
            Zur Umsatzsteuer
          </Link>
        ) : (
          zeitraeume.map((zeitraum) => (
            <Link key={periodKey(zeitraum)} className="btn" to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(zeitraum) }}>
              Voranmeldung {periodLabel(zeitraum)}
            </Link>
          ))
        )}
        <button type="button" className="btn" onClick={schliesseVoranmeldungHinweis}>
          Hinweis schließen
        </button>
      </div>
    </div>
  );
}
