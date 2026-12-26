import { useLayoutEffect } from "react";

/**
 * Ändert sich die Reihenfolge einer Liste, hängt React Zeilen im DOM um, und das Element mit dem Fokus verliert ihn dabei.
 * In der Komponente mit der Liste aufgerufen, gibt der Hook ihn zurück, auch mitten im Tippen in einem Feld der Liste.
 */
export function useFokusBeimUmsortieren() {
  // Beim Rendern gelesen: Im Effekt sind die Zeilen schon umgehängt
  const vorher = typeof document === "undefined" ? null : document.activeElement;
  useLayoutEffect(() => {
    if (vorher instanceof HTMLElement && vorher.isConnected && document.activeElement === document.body) vorher.focus({ preventScroll: true });
  });
}
