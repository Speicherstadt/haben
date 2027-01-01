import { formatEuro, type Ruecklage } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import type { SteuerRuecklageBericht } from "../server/modules/liquiditaet/index.ts";
import { type Notice, useAction } from "./use-action.ts";
import { useFokusNachSperre } from "./use-fokus-nach-sperre.ts";

export function ergebnisText({ bedarf, fehlt }: Ruecklage): string {
  if (fehlt === null) return `Zurückzulegen: ${formatEuro(bedarf)}`;
  return fehlt > 0 ? `Es fehlen ${formatEuro(fehlt)}` : "Gedeckt";
}

export function ergebnisZusatz(gewerbe: SteuerRuecklageBericht["gewerbe"]): string {
  return typeof gewerbe === "string" ? "(ohne Gewerbesteuer)" : "";
}

/** Meldung nach dem Speichern mit dem Ergebnis: Es steht über den Feldern, am Handy außer Sicht und ohne Ansage */
export function ruecklageMeldung(text: string, { ergebnis, gewerbe }: Pick<SteuerRuecklageBericht, "ergebnis" | "gewerbe">): string {
  if (!ergebnis) return text;
  const zusatz = ergebnisZusatz(gewerbe);
  return `${text} ${ergebnisText(ergebnis)}${zusatz ? ` ${zusatz}` : ""}.`;
}

export interface RuecklageSpeichern {
  busy: boolean;
  notice: Notice;
  speichern: (save: () => Promise<unknown>, text: string) => Promise<void>;
}

/**
 * Speichern in der Karte „Steuer-Rücklage“ für ihre beiden Formulare. Die Meldung steht nur an dem, das zuletzt gespeichert
 * hat: Beide nennen das Ergebnis, und die ältere spränge sonst mit dem neuen Betrag noch einmal ins Bild.
 */
export function useRuecklageSpeichern(bericht: SteuerRuecklageBericht): (formular: "satz" | "gewinnanteile") => RuecklageSpeichern {
  const router = useRouter();
  const { busy, notice, run } = useAction();
  useFokusNachSperre(busy);
  const [zuletzt, setZuletzt] = useState<{ formular: "satz" | "gewinnanteile"; text: string | null } | null>(null);
  // Rechnet mit dem Bericht nach dem Speichern. Ein neues Objekt nur bei neuem Text: NoticeBanner rollt bei jedem neuen zur Meldung.
  const meldung = zuletzt?.text ? ruecklageMeldung(zuletzt.text, bericht) : null;
  const erfolg = useMemo(() => (meldung ? { tone: "ok" as const, text: meldung } : null), [meldung]);
  return (formular) => ({
    busy,
    notice: zuletzt?.formular === formular ? (notice ?? erfolg) : null,
    speichern: async (save, text) => {
      setZuletzt({ formular, text: null });
      const ok = await run(async () => {
        await save();
        // Erst mit dem neuen Stand melden: Ohne sync lädt der Router im Hintergrund nach, und die Meldung nennte das alte Ergebnis
        await router.invalidate({ sync: true });
      });
      if (ok) setZuletzt({ formular, text });
    },
  });
}
