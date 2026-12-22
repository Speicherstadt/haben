import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useAction } from "../../lib/use-action.ts";
import type { Detail } from "./-bank-daten.ts";

/**
 * Ausführen mit Neuladen; ist der Umsatz danach ganz zugeordnet, weiter zum nächsten offenen, wie bei den Belegen.
 * `busy` bleibt danach wahr, bis neue Details im Panel stehen: Bis dahin zeigt es den alten Rest, und ein zweiter Klick
 * buchte noch einmal. Auf das Neuladen zu warten (`invalidate({ sync: true })`) reicht nicht, ein Klick in die Liste
 * beendet es vorher.
 */
export function useAusfuehren(detail: Detail, nextOpenId: string | undefined) {
  const router = useRouter();
  const navigate = useNavigate({ from: "/bank" });
  const action = useAction();
  const [stand, setStand] = useState({ detail, erledigt: false });
  if (stand.detail !== detail) setStand({ detail, erledigt: false });
  const runAndAdvance = (work: () => Promise<unknown>, completes: boolean) =>
    action.run(async () => {
      await work();
      setStand((bisher) => ({ ...bisher, erledigt: true }));
      if (completes && nextOpenId) await navigate({ search: (prev) => ({ ...prev, umsatz: nextOpenId }), replace: true });
      // Der Wechsel allein lädt die Liste nicht neu (bank.tsx, loaderDeps); nach der Buchung braucht sie den neuen Stand
      await router.invalidate();
    });
  const run = (work: () => Promise<unknown>) => runAndAdvance(work, false);
  return { busy: action.busy || stand.erledigt, notice: action.notice, run, runAndAdvance };
}
