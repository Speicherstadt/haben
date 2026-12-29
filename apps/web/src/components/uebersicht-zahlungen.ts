import { formatEuro, formatPercent } from "@haben/core";
import { daysUntil, formatDate, relativeDays } from "../lib/format.ts";
import type { FaelligeZahlung } from "../server/modules/bank/index.ts";
import type { Todo } from "./UebersichtAufgaben.tsx";

/** Eines führt zum Beleg, mehrere sind wie die überfälligen Fristen ein Eintrag, der zu den Überweisungen führt */
function aufgabe(id: string, zahlungen: FaelligeZahlung[], eine: (z: FaelligeZahlung) => [string, string], mehrere: [string, string]): Todo[] {
  const [erste] = zahlungen;
  if (!erste) return [];
  const gemeinsam = { id, frist: erste.datum, tone: "warn", to: "/ueberweisungen" } as const;
  if (zahlungen.length === 1) {
    const [title, detail] = eine(erste);
    return [{ ...gemeinsam, title, detail, action: "Öffnen", href: `/belege/${erste.documentId}` }];
  }
  return [{ ...gemeinsam, title: mehrere[0], detail: mehrere[1], action: "Überweisen" }];
}

/** Ablaufendes Skonto und fällige Eingangsbelege (#4377), die früheste Frist zuerst */
export function zahlungsAufgaben(zahlungen: FaelligeZahlung[]): Todo[] {
  const skonto = zahlungen.filter((z) => z.skonto);
  const faellig = zahlungen.filter((z) => !z.skonto);
  const wann = (datum: string) => `${relativeDays(daysUntil(datum))} (${formatDate(datum)})`;
  const abzug = (z: FaelligeZahlung) => `${formatPercent(z.skonto!.percent)} Skonto (${formatEuro(z.skonto!.amount)})`;
  const stand = (datum: string) => (daysUntil(datum) < 0 ? `überfällig seit ${formatDate(datum)}` : "heute fällig");
  return [
    ...aufgabe(
      "skonto",
      skonto,
      (z) => [`Skonto läuft ${relativeDays(daysUntil(z.datum))} ab: ${z.supplierName}`, `${formatEuro(z.open)} · ${abzug(z)} bis ${formatDate(z.datum)}`],
      [`${skonto.length} Belege mit ablaufendem Skonto`, skonto[0] ? `Zuerst ${wann(skonto[0].datum)}: ${skonto[0].supplierName}, ${abzug(skonto[0])}` : ""],
    ),
    ...aufgabe(
      "belege-faellig",
      faellig,
      (z) => [`Beleg von ${z.supplierName} ${daysUntil(z.datum) < 0 ? "überfällig" : "fällig"}`, `${formatEuro(z.open)} · ${stand(z.datum)}`],
      [`${faellig.length} Belege fällig oder überfällig`, faellig[0] ? `Der älteste ${stand(faellig[0].datum)}: ${faellig[0].supplierName}` : ""],
    ),
  ];
}
