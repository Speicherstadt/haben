import { formatEuro, kalenderjahrZeitraum } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import type { Verjaehrung } from "../server/modules/rechnungen/index.ts";
import type { Todo } from "./UebersichtAufgaben.tsx";

/**
 * Hinweis ab Herbst, keine Rechtsaussage (#4379). Eine Forderung führt zu ihrer Rechnung, mehrere zu den überfälligen.
 * `frist` ist der 31.12. und rückt die Aufgabe in den letzten zwei Wochen nach oben.
 */
export function verjaehrungsAufgaben(verjaehrung: Verjaehrung | null): Todo[] {
  if (!verjaehrung) return [];
  const { jahr, count, open, erste } = verjaehrung;
  const ende = kalenderjahrZeitraum(jahr).bis;
  const gemeinsam = { id: "verjaehrung", frist: ende, tone: "warn", action: "Prüfen", to: "/rechnungen" } as const;
  if (count === 1)
    return [
      {
        ...gemeinsam,
        title: `Rechnung ${erste.number} verjährt voraussichtlich am ${formatDate(ende)}`,
        detail: `${erste.customer} · ${formatEuro(open)} offen`,
        href: `/rechnungen/${erste.id}`,
      },
    ];
  return [
    {
      ...gemeinsam,
      title: `${count} Rechnungen verjähren voraussichtlich am ${formatDate(ende)}`,
      detail: `${formatEuro(open)} offen, die älteste ${erste.number} (${erste.customer})`,
      href: "/rechnungen?status=ueberfaellig",
    },
  ];
}
