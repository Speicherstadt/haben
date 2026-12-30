import { formatEuro, kalenderjahrZeitraum } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import type { invoiceSummary } from "../server/modules/rechnungen/index.ts";
import type { Todo } from "./UebersichtAufgaben.tsx";

type Verjaehrung = Awaited<ReturnType<typeof invoiceSummary>>["verjaehrung"];

/**
 * Hinweis ab Herbst, keine Rechtsaussage (#4379). Eine Forderung führt zu ihrer Rechnung, mehrere zu den offenen bis zur jüngsten von ihnen.
 * `frist` ist der 31.12. und rückt die Aufgabe in den letzten zwei Wochen nach oben.
 */
export function verjaehrungsAufgaben(verjaehrung: Verjaehrung): Todo[] {
  if (!verjaehrung) return [];
  const { jahr, count, open, erste, bis } = verjaehrung;
  const ende = kalenderjahrZeitraum(jahr).bis;
  // § 214 Abs. 1 BGB; § 204: eine Mahnung allein hemmt die Verjährung nicht; § 212 Abs. 1 Nr. 1: Eine Teilzahlung kann ein Anerkenntnis sein
  const folge =
    "danach darf der Kunde die Zahlung verweigern; eine Mahnung allein hält das nicht auf, nach einer Teilzahlung kann die Frist neu begonnen haben (§ 212 BGB)";
  const gemeinsam = { id: "verjaehrung", frist: ende, tone: "warn", action: "Prüfen", to: "/rechnungen" } as const;
  if (count === 1)
    return [
      {
        ...gemeinsam,
        title: `Rechnung ${erste.number} verjährt voraussichtlich am ${formatDate(ende)}`,
        detail: `${erste.customer} · ${formatEuro(open)} offen, ${folge}`,
        href: `/rechnungen/${erste.id}`,
      },
    ];
  return [
    {
      ...gemeinsam,
      title: `${count} Rechnungen verjähren voraussichtlich am ${formatDate(ende)}`,
      detail: `${formatEuro(open)} offen, ${folge}`,
      href: `/rechnungen?status=offen&bis=${bis}`,
    },
  ];
}
