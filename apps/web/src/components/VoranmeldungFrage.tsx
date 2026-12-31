import { periodKey, periodLabel, periodsLabel, type VatPeriod } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { Fragment, useRef, useSyncExternalStore } from "react";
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
  if (stand.art === "frage") return <Frage key={stand.id} {...stand} />;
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

/** Mehr Zeiträume verlinkt ein einziger Link zur Seite Umsatzsteuer */
const HOECHSTENS_LINKS = 3;

function ZeitraumLinks({ zeitraeume }: { zeitraeume: readonly VatPeriod[] }) {
  if (zeitraeume.length > HOECHSTENS_LINKS) return <Link to="/umsatzsteuer">{periodsLabel(zeitraeume)}</Link>;
  return zeitraeume.map((zeitraum, index) => (
    <Fragment key={periodKey(zeitraum)}>
      {index > 0 && (index === zeitraeume.length - 1 ? " und " : ", ")}
      <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(zeitraum) }}>
        {periodLabel(zeitraum)}
      </Link>
    </Fragment>
  ));
}

function Gebucht({ zeitraeume, aktion }: Extract<VoranmeldungStand, { art: "gebucht" }>) {
  const ref = useRevealWhen<HTMLDivElement>(zeitraeume);
  // Mit dem Hinweis verschwindet der Knopf; der Fokus geht zum Inhalt statt an den Anfang der Seite
  const schliessen = () => {
    schliesseVoranmeldungHinweis();
    document.getElementById("inhalt")?.focus({ preventScroll: true });
  };
  return (
    <div ref={ref} className="banner banner-info banner-aktion" role="status">
      <span>
        {aktion === "buchen" ? "Gebucht" : "Festgeschrieben"}. Das ändert die Kennzahlen{" "}
        {zeitraeume.length === 1 ? "der abgegebenen Voranmeldung" : "der abgegebenen Voranmeldungen"} <ZeitraumLinks zeitraeume={zeitraeume} />. Brauchst du
        eine berichtigte Anmeldung, legst du sie auf der Seite des Zeitraums an.
      </span>
      <button type="button" className="btn btn-sm" onClick={schliessen}>
        Hinweis schließen
      </button>
    </div>
  );
}
