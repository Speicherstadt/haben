import { getGlobalStartContext } from "@tanstack/react-start";
import { createRouter } from "@tanstack/react-router";
import { NichtGefunden, SeitenFehler } from "./components/Fehlerseiten.tsx";
import { routeTree } from "./routeTree.gen.ts";

export function getRouter() {
  const router = createRouter({
    routeTree,
    ssr: { nonce: getGlobalStartContext()?.nonce },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultNotFoundComponent: NichtGefunden,
    defaultErrorComponent: SeitenFehler,
    // Jede Seite entsteht je Pfad-Parameter neu: Beim Wechsel zu einem anderen Eintrag (etwa über die Schnellsuche) gehören
    // Formular, Meldungen und Rückfragen sonst weiter zum vorigen (#1839, #1843). Suchparameter wie ?jahr= lassen die Seite stehen
    defaultRemountDeps: ({ params }) => params,
  });
  // Beim Neuladen derselben Seite (`router.invalidate()` nach dem Speichern) merkt sich der Router die Rollposition zu Beginn
  // und setzt sie, sobald die neuen Daten zu sehen sind: Wer dazwischen weiterrollt, spränge zurück. Bei `onLoad` sind die
  // Daten da, aber noch nicht zu sehen; das zweite `onBeforeLoad` lässt ihn die Position dort noch einmal merken.
  // TanStack/router#9416 behebt das. Mit einer Version, die es enthält, zeigt rollposition.spec.ts, ob diese Zeilen entfallen können
  router.subscribe("onLoad", (geladen) => {
    if (geladen.fromLocation?.state.__TSR_key === geladen.toLocation.state.__TSR_key) router.emit({ ...geladen, type: "onBeforeLoad" });
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
