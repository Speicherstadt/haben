import { useEffect, useState } from "react";

/** Der Dialog verschwindet ohne close() aus dem Dokument: Den Fokus gibt sonst niemand an den Auslöser zurück (WCAG 2.4.3) */
export function useFokusZurueck() {
  const [ausloeser] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && ausloeser instanceof HTMLElement && ausloeser.isConnected) ausloeser.focus();
      });
    },
    [ausloeser],
  );
}
