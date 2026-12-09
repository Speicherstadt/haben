import { useBlocker } from "@tanstack/react-router";
import { useCallback, useRef } from "react";
import { verlassenNachfragen } from "../lib/verlassen-nachfragen.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

/**
 * Rückfrage „Ohne Speichern verlassen?“ (#2550), wenn ein Formular ungespeicherte Änderungen hat und die Seite wechselt:
 * Navigation, Zurück im Browser, Schnellsuche und Tastenkürzel. Schließen und Neuladen des Tabs fragt der Browser selbst.
 * `geaendert` heißt „seit dem Öffnen geändert“, nicht „Speichern ist aktiv“: Ein neuer Entwurf ohne Eingaben fragt nicht.
 *
 * Wer gespeichert hat oder die Seite mit Absicht verlässt (Speichern, Festschreiben, Kopieren, Löschen), navigiert mit
 * `ignoreBlocker: true`: Der Zustand `geaendert` ist beim Aufruf von `navigate` noch der alte, der Blocker griffe sonst.
 * `aus` für ein Formular im Dialog eines anderen Formulars, das die Seite nie verlässt.
 */
export function VerlassenNachfragen({ geaendert, aus = false }: { geaendert: boolean; aus?: boolean }) {
  // Ein Ref statt der Werte in den Funktionen: Eine neue Funktion je Render meldete den Blocker jedes Mal neu an
  const aktuell = useRef(geaendert);
  aktuell.current = geaendert;
  const shouldBlockFn = useCallback(
    ({ current, next }: { current: { pathname: string }; next: { pathname: string } }) =>
      verlassenNachfragen({ geaendert: aktuell.current, von: current.pathname, nach: next.pathname }),
    [],
  );
  const enableBeforeUnload = useCallback(() => aktuell.current, []);
  const blocker = useBlocker({
    shouldBlockFn,
    enableBeforeUnload,
    disabled: aus,
    withResolver: true,
  });
  const gesperrt = blocker.status === "blocked";
  return (
    <ConfirmDialog
      open={gesperrt}
      title="Ohne Speichern verlassen?"
      confirmLabel="Ohne Speichern verlassen"
      danger
      // „Abbrechen“ ruft onClose vor onConfirm auf; erst danach darf `reset` gelten, denn die erste Antwort entscheidet
      onConfirm={() => blocker.proceed?.()}
      onClose={() => queueMicrotask(() => blocker.reset?.())}
    >
      <p>Das Formular hat ungespeicherte Änderungen. Beim Verlassen gehen sie verloren.</p>
    </ConfirmDialog>
  );
}
