import { MAX_BELEG_POSITIONEN } from "@haben/core";
import { flushSync } from "react-dom";
import { Icon } from "../../../components/Icon.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";
import { abspaltenPunkt } from "./-beleg-davon-privat.tsx";
import { flaechePunkt } from "./-beleg-flaeche-zeile.tsx";
import { istHandy, type PositionBlattSteuerung, usePositionBlatt } from "./-beleg-positionen-handy.tsx";
import { istAnteil, type PositionState } from "./-beleg-positionen.ts";
import { neuePositionenWieVorige } from "./-beleg-positionen-vorige.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

// Positionen anlegen und entfernen (#1975), mit dem Fokus danach (WCAG 2.4.3); am Handy über das Blatt der Position

/** Neue Zeile mit Kategorie, Konto, Satz und Privatanteil der vorigen; der Fokus springt in ihr Kategoriefeld, am Handy im Blatt */
export function positionHinzufuegen(f: DocumentFormState, blatt: PositionBlattSteuerung) {
  const zeilen = neuePositionenWieVorige(f.positionen, 1900);
  const neu = zeilen[0]!;
  flushSync(() => f.setPositionen((prev) => [...prev, ...zeilen]));
  f.setDirty(true);
  blatt.zeigen(neu.key);
  document.querySelector<HTMLInputElement>(`[data-position="${neu.key}"] .position-kategorie input`)?.focus();
}

/** Neue Position direkt unter einer (und ihrem Privatanteil), mit ihrer Kategorie, ihrem Konto, Satz und Privatanteil */
function positionDarunter(f: DocumentFormState, blatt: PositionBlattSteuerung, key: number) {
  const index = f.positionen.findIndex((x) => x.key === key);
  let ende = index + 1;
  while (ende < f.positionen.length && istAnteil(f.positionen[ende]!)) ende++;
  const zeilen = neuePositionenWieVorige(f.positionen.slice(0, ende), 1900);
  const neu = zeilen[0]!;
  flushSync(() => f.setPositionen((prev) => [...prev.slice(0, ende), ...zeilen, ...prev.slice(ende)]));
  f.setDirty(true);
  blatt.zeigen(neu.key);
  document.querySelector<HTMLInputElement>(`[data-position="${neu.key}"] .position-kategorie input`)?.focus();
}

/** Menüpunkt „Position darunter einfügen“, gesperrt ab MAX_BELEG_POSITIONEN mit Verweis auf den Hinweis */
function darunterPunkt(f: DocumentFormState, blatt: PositionBlattSteuerung, key: number, anzahl: number) {
  return {
    key: "darunter",
    label: "Position darunter einfügen",
    icon: "plus" as const,
    disabled: anzahl >= MAX_BELEG_POSITIONEN,
    beschreibung: anzahl >= MAX_BELEG_POSITIONEN ? "positionen-grenze" : undefined,
    onSelect: () => positionDarunter(f, blatt, key),
  };
}

/**
 * Nach dem Entfernen bleibt der Fokus in der Liste (WCAG 2.4.3): am Mülleimer der nächsten Position, sonst der vorigen;
 * steht nur noch eine da, in ihrer Kategorie; sonst an „Position hinzufügen“. Am Handy schließt das Blatt, der Fokus geht an den
 * Knopf der nächsten Position, sonst der vorigen, sonst an „Position hinzufügen“
 */
export function entfernenUndFokus(f: DocumentFormState, blatt: PositionBlattSteuerung, weg: (p: PositionState) => boolean) {
  const vorher = f.positionen;
  const anteil = vorher.find((p) => weg(p) && p.parentKey !== null && !vorher.some((x) => x.key === p.parentKey && weg(x)));
  if (anteil) {
    // Nur die Unterzeile „davon privat“ geht: Der Fokus kommt auf das Menü ihrer Position, wo sie sich wieder abspalten lässt
    flushSync(() => f.setPositionen(vorher.filter((p) => !weg(p))));
    f.setDirty(true);
    document.querySelector<HTMLElement>(`[data-position="${anteil.parentKey}"] .position-aktionen [aria-haspopup]`)?.focus();
    return;
  }
  const index = vorher.findIndex(weg);
  const bleiben = vorher.filter((p) => !weg(p));
  const betrieblich = bleiben.filter((p) => !istAnteil(p));
  const ziel = betrieblich.find((p) => vorher.indexOf(p) > index) ?? betrieblich.findLast((p) => vorher.indexOf(p) < index);
  const handy = istHandy();
  flushSync(() => {
    if (handy) blatt.schliessen();
    f.removePositionen(weg);
  });
  const zeile = ziel ? document.querySelector(handy ? `[data-position-knopf="${ziel.key}"]` : `[data-position="${ziel.key}"]`) : null;
  const knopf =
    (handy ? (zeile as HTMLElement | null) : zeile?.querySelector<HTMLElement>(".position-aktionen .btn-danger")) ??
    zeile?.querySelector<HTMLElement>(".position-kategorie input") ??
    document.querySelector<HTMLElement>(".positionen-neu");
  knopf?.focus();
}

/** Mülleimer (ab zwei Positionen) und ⋯ mit „Privatanteil abspalten“, bei Miete „nach Fläche“, und „Position darunter einfügen“ */
export function PositionAktionen({ f, data, p, nummer }: { f: DocumentFormState; data: Detail; p: PositionState; nummer: number }) {
  const blatt = usePositionBlatt();
  const betrieblich = f.positionen.filter((x) => !istAnteil(x)).length;
  // Mit der Position geht ihr Privatanteil
  const entfernen = () => entfernenUndFokus(f, blatt, (x) => x.key === p.key || x.parentKey === p.key);
  return (
    <div className="position-aktionen">
      {betrieblich > 1 && !f.readOnly ? (
        <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Position ${nummer} entfernen`} onClick={entfernen}>
          <Icon name="trash" size={16} />
        </button>
      ) : (
        <span className="btn-icon" aria-hidden="true" />
      )}
      {!f.readOnly && (
        <MoreActionsMenu
          label={`Mehr zu Position ${nummer}`}
          ghost
          schwebend
          items={[abspaltenPunkt(f, data, p), flaechePunkt(f, data, p), darunterPunkt(f, blatt, p.key, betrieblich)].filter(
            (item): item is ActionMenuItem => item !== null,
          )}
        />
      )}
    </div>
  );
}
