import { formatEuro, MONTHS } from "@haben/core";
import type { EuerYear, Issue } from "./typen.ts";

const monatsName = (monat: number): string => MONTHS[monat - 1] ?? String(monat);

/** Zeile „Aufwendungen für ein häusliches Arbeitszimmer“ der Anlage EÜR (Jahresdokumentation E77, Anleitung 2026) */
const zeileArbeitszimmer = (year: number): number => (year <= 2023 ? 63 : year <= 2025 ? 65 : 66);

type Arbeitszimmerstand = Pick<EuerYear, "year" | "figures" | "jahrespauschale" | "tagespauschaleAusschluss">;

/**
 * Tagespauschale neben dem Arbeitszimmer (#2391): Beide Beträge dürfen gebucht sein, in die Erklärung geht nur einer (§ 4 Abs. 5
 * Satz 1 Nr. 6c Satz 3 EStG). Ohne diesen Satz wundert man sich über die Differenz zur gebuchten Tagespauschale.
 */
function tagespauschaleText(data: Arbeitszimmerstand): string | null {
  const tagespauschale = data.figures.tagespauschale ?? 0;
  const arbeitszimmer = data.figures.arbeitszimmer ?? 0;
  // Nr. 6c Satz 3 sagt „soweit“: Der Ausschluss trifft nur die Monate mit Mittelpunkt. Der Betrag kommt aus den
  // gebuchten Pauschalen, nicht aus dem Verhältnis von Monaten zu zwölft, damit die Zahl zum Beleg passt.
  const { betrag: ausschluss, monate } = data.tagespauschaleAusschluss;
  if (tagespauschale <= 0 || (arbeitszimmer <= 0 && ausschluss === 0)) return null;
  if (ausschluss === 0 && data.jahrespauschale > 0) {
    // Beide Pauschalen liegen im Jahr, aber in verschiedenen Monaten: Dann bleibt jede voll stehen, und der
    // Satz „soweit“ greift nicht. Ein „0,00 Euro gehen nicht ein“ wäre hier irreführend.
    return `Für das Arbeitszimmer sind ${formatEuro(arbeitszimmer)} und für die Tagespauschale ${formatEuro(tagespauschale)} gebucht, aber in verschiedenen Monaten. Der Abzug der Tagespauschale ist nur unzulässig, soweit sich die Zeiträume decken (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG); hier bleibt deshalb jede der beiden Pauschalen in der Summe stehen.`;
  }
  if (ausschluss === 0) {
    // Der Betrag auf dem Arbeitszimmer kommt aus Belegen, nicht aus der Pauschale. Nr. 6b greift trotzdem, aber
    // ein Beleg trägt keinen Zeitraum: Welche Monate sich decken, weiß Haben hier nicht, und es verspricht
    // deshalb nichts, was es nicht rechnen kann.
    return `Auf dem Arbeitszimmer liegen ${formatEuro(arbeitszimmer)} aus Belegen, dazu ${formatEuro(tagespauschale)} Tagespauschale; eine Jahrespauschale ist nicht gebucht. Der Abzug der Tagespauschale ist nicht zulässig, soweit ein Abzug nach Nr. 6b vorgenommen wird (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG). Welchen Zeitraum die Belege betreffen, lässt sich aus ihnen nicht ablesen; Haben nimmt deshalb nichts aus der Summe und lässt beides stehen. Prüfe, ob sich die Zeiträume decken.`;
  }
  // Ohne eigenen Betrag kommt der Ausschluss aus der Jahrespauschale eines anderen Betriebs; sie ist personenbezogen
  const gebucht =
    arbeitszimmer > 0
      ? `Für das Arbeitszimmer sind ${formatEuro(arbeitszimmer)} und für die Tagespauschale ${formatEuro(tagespauschale)} gebucht.`
      : `Für die Tagespauschale sind ${formatEuro(tagespauschale)} gebucht, die Jahrespauschale für das Arbeitszimmer in einem anderen Betrieb.`;
  const bleibt = tagespauschale - ausschluss;
  return `${gebucht} Beides zusammen geht nicht: Der Abzug der Tagespauschale ist nicht zulässig, soweit ein Abzug für das Arbeitszimmer vorgenommen wird (§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3 EStG). Betroffen sind ${monate.map(monatsName).join(", ")}. In die Anlage EÜR gehen deshalb ${formatEuro(ausschluss)} der Tagespauschale nicht ein${bleibt > 0 ? `, ${formatEuro(bleibt)} bleiben` : ", die Tagespauschale fällt ganz aus der Summe"}.`;
}

/** Belege neben der Jahrespauschale (#2944): Sie stehen in der Spalte „nicht abziehbar“ (arbeitszimmerNebenPauschale) und sperren nicht */
function belegeText({ year, figures, jahrespauschale }: Arbeitszimmerstand): string | null {
  const belege = figures.arbeitszimmerNichtAbziehbar ?? 0;
  if (belege === 0) return null;
  const liegt = belege > 0 ? `liegen ${formatEuro(belege)}` : `liegt eine Erstattung von ${formatEuro(-belege)}`;
  const pauschale =
    jahrespauschale > 0
      ? `, gebucht ist auch die Jahrespauschale von ${formatEuro(jahrespauschale)}`
      : ", die Jahrespauschale ist in einem anderen Betrieb gebucht und gilt für alle";
  // Gesetz, Anleitung und BMF-Schreiben regeln nur Aufwendungen; ein Beleg sagt nicht, für welches Jahr er erstattet
  const erstattung =
    belege < 0
      ? " Hast du die erstatteten Kosten in einem früheren Jahr abgezogen, kann die Erstattung den Gewinn erhöhen; kläre das mit deiner Steuerberatung."
      : "";
  return `Auf dem Arbeitszimmer ${liegt} aus Belegen${pauschale}. Abziehbar ist nur die Pauschale (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG). Die Belege stehen in Zeile ${zeileArbeitszimmer(year)} als nicht abziehbar und zählen nicht zu den Betriebsausgaben.${erstattung} Willst du stattdessen die tatsächlichen Kosten abziehen, hebe die Jahrespauschale auf.`;
}

/** Hinweise zum häuslichen Arbeitszimmer in der Anlage EÜR; keiner sperrt die Übermittlung */
export function arbeitszimmerIssues(data: Arbeitszimmerstand): Issue[] {
  return [tagespauschaleText(data), belegeText(data)].flatMap((text) => (text ? [{ tone: "hinweis" as const, text, link: "/pauschalen" as const }] : []));
}
