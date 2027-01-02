import { BWA_GEWINNERMITTLUNG, zeitraumMitTagen } from "./bwa-export.ts";
import type { BwaForm } from "./bwa-kennzahlen.ts";
import type { PlanKostenart } from "./bwa-plan.ts";
import { planAnsicht, planAusgenommen, planKostenartText } from "./bwa-plan-ansicht.ts";
import { planHerkunft, planReglerText, type PlanHerkunftBasis } from "./bwa-plan-vergleich.ts";
import type { Zeitraum } from "./bwa-zeitraum.ts";
import { toCsv, type Cents } from "./money.ts";
import { MONTHS } from "./period.ts";
import { datumText } from "./sv-meldeportal/typen.ts";

/*
 * Export der Planung als CSV und PDF (#1611): die Tabelle der Planungsseite mit allen Monaten und dem Jahr, dazu Kopf,
 * Planherkunft, „Nicht eingeplant“ und Hinweise. Texte stehen hier einmal, für CSV und PDF.
 */

export interface PlanExport extends PlanHerkunftBasis {
  /** Der gespeicherte Plan oder der Vorschlag, aus dem er entstünde */
  art: "plan" | "vorschlag";
  form: BwaForm;
  firma: string;
  /** Bezeichnung des Wirtschaftsjahres, etwa „2027“ oder „2026/27“ */
  jahr: string;
  zeitraum: Zeitraum;
  verteilung: "saisonal" | "gleichmaessig";
  /** Das Wirtschaftsjahr hat seit dem Anlegen andere Tage */
  zeitraumGeaendert: boolean;
  /** Tag, an dem die Zahlen gelten */
  stand: string;
}

/** „Plan 2027“ oder „Vorschlag 2027“, wie auf der Seite */
export const planTitel = ({ art, jahr }: Pick<PlanExport, "art" | "jahr">): string => `${art === "plan" ? "Plan" : "Vorschlag"} ${jahr}`;

/** Der Regler für alles und, wo er abweicht, je Kostenart: „gesamt +5,0 %, Raumkosten +3,0 %“ */
function veraenderungText({ regler, reglerJeKostenart }: PlanExport): string {
  const abweichend = (Object.entries(reglerJeKostenart) as [PlanKostenart, number][]).filter(([, wert]) => wert !== regler);
  if (regler === 0 && abweichend.length === 0) return "keine";
  return [`gesamt ${planReglerText(regler)}`, ...abweichend.map(([k, wert]) => `${planKostenartText(k)} ${planReglerText(wert)}`)].join(", ");
}

/** Kopf der Datei: je Angabe Bezeichnung und Wert */
export function planKopf(e: PlanExport): { label: string; wert: string }[] {
  return [
    { label: "Firma", wert: e.firma || "–" },
    { label: "Gewinnermittlung", wert: BWA_GEWINNERMITTLUNG[e.form] },
    { label: "Wirtschaftsjahr", wert: zeitraumMitTagen(e.zeitraum) },
    { label: "Vorbelegt aus", wert: `Buchungen ${zeitraumMitTagen(e.basis)}` },
    { label: "Verteilung", wert: e.verteilung === "saisonal" ? "wie bisher gebucht" : "gleichmäßig auf die Monate" },
    { label: "Veränderung", wert: veraenderungText(e) },
    { label: "Stand", wert: datumText(e.stand) },
  ];
}

export const PLAN_ZEITRAUM_GEAENDERT = "Das Wirtschaftsjahr wurde nach dem Anlegen des Plans geändert, die Monate passen nicht mehr.";

export const planExportHinweise = (e: PlanExport): string[] => [
  ...(e.art === "vorschlag" ? ["Dieser Vorschlag ist noch nicht als Plan angelegt. Er ändert sich mit neuen Buchungen und Vorgaben."] : []),
  ...(e.zeitraumGeaendert ? [PLAN_ZEITRAUM_GEAENDERT] : []),
  "Beträge ohne Umsatzsteuer. Der Plan bucht nichts.",
];

/** Kurzer Name eines Monats, „Jan“; mit Jahr „Jan 2027“ */
export const planMonatText = (monat: string, mitJahr = false): string =>
  `${MONTHS[Number(monat.slice(5, 7)) - 1]!.slice(0, 3)}${mitJahr ? ` ${monat.slice(0, 4)}` : ""}`;

export const planExportZeilen = (e: PlanExport) => planAnsicht(e.form, e.zeilen, e.monate);

/** Woraus die Zeilen der Tabelle bestehen, in deren Reihenfolge, je Zeile die größten zuerst */
export function planExportHerkunft(e: PlanExport): { zeile: string; herkunft: string; bezeichnung: string; betrag: Cents }[] {
  const jeZeile = planHerkunft(e.form, e, e.zeitraum);
  return planExportZeilen(e).flatMap(({ key, label }) =>
    (jeZeile[key] ?? []).map(({ herkunft, bezeichnung, betrag }) => ({ zeile: label, herkunft, bezeichnung: bezeichnung || "–", betrag })),
  );
}

/** Was nicht zählt, mit dem Grund und der Zeile, in der es stünde */
export const planExportAusgenommen = (e: PlanExport): { zeile: string; posten: string; grund: string; betrag: Cents }[] =>
  planAusgenommen(e.form, e.zeilen).map(({ zeile, label, jahr }) => ({
    zeile: label,
    posten: zeile.bezeichnung || planKostenartText(zeile.kostenart),
    grund: zeile.ausgenommen!,
    betrag: jahr,
  }));

/**
 * Die Planung als eine CSV-Datei wie bwaToCsv: Kopf, Tabelle auf den Cent, Planherkunft, „Nicht eingeplant“ und Hinweise, je
 * Teil mit eigener Kopfzeile und durch eine Leerzeile getrennt. Die Monate tragen ihr Jahr: Ein Wirtschaftsjahr kann zwei berühren.
 */
export function planToCsv(e: PlanExport): string {
  const rows: (string | Cents)[][] = [[planTitel(e)], ...planKopf(e).map((k) => [k.label, k.wert])];
  rows.push([], ["Position", "Jahr (EUR)", ...e.monate.map((monat) => `${planMonatText(monat, true)} (EUR)`)]);
  for (const z of planExportZeilen(e)) rows.push([z.label, z.jahr, ...z.monate]);

  const herkunft = planExportHerkunft(e);
  if (herkunft.length > 0) rows.push([], ["Planherkunft"], ["Zeile", "Herkunft", "Bezeichnung", "Jahr (EUR)"]);
  for (const h of herkunft) rows.push([h.zeile, h.herkunft, h.bezeichnung, h.betrag]);

  const ausgenommen = planExportAusgenommen(e);
  if (ausgenommen.length > 0) rows.push([], ["Nicht eingeplant"], ["Zeile", "Posten", "Grund", "Jahr (EUR)"]);
  for (const a of ausgenommen) rows.push([a.zeile, a.posten, a.grund, a.betrag]);

  rows.push([], ["Hinweise"], ...planExportHinweise(e).map((h) => ["Hinweis", h]));
  return toCsv(rows);
}
