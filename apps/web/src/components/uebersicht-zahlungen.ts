import { formatEuro, formatPercent } from "@haben/core";
import { daysUntil, formatDate, relativeDays } from "../lib/format.ts";
import type { FaelligeZahlung } from "../server/modules/bank/index.ts";
import type { Todo } from "./UebersichtAufgaben.tsx";

type Sammelziel = Pick<Todo, "to" | "action">;

/** Eines führt zum Beleg, mehrere sind wie die überfälligen Fristen ein Eintrag, der zum `ziel` führt */
function aufgabe(
  id: string,
  zahlungen: FaelligeZahlung[],
  eine: (z: FaelligeZahlung) => [string, string],
  mehrere: [string, string],
  ziel: Sammelziel,
): Todo[] {
  const [erste] = zahlungen;
  if (!erste) return [];
  const gemeinsam = { id, frist: erste.datum, tone: "warn", to: ziel.to } as const;
  if (zahlungen.length === 1) {
    const [title, detail] = eine(erste);
    return [{ ...gemeinsam, title, detail, action: "Öffnen", href: `/belege/${erste.documentId}` }];
  }
  return [{ ...gemeinsam, title: mehrere[0], detail: mehrere[1], action: ziel.action }];
}

/**
 * Ablaufendes Skonto und bald fällige, fällige und überfällige Eingangsbelege (#4377), die früheste Frist zuerst. `ueberweisen`: ob der Bereich
 * Überweisungen eingeblendet ist; sonst führen mehrere zur Belegliste.
 */
export function zahlungsAufgaben(zahlungen: FaelligeZahlung[], ueberweisen = true): Todo[] {
  const ziel: Sammelziel = ueberweisen ? { to: "/ueberweisungen", action: "Überweisen" } : { to: "/belege", action: "Ansehen" };
  const skonto = zahlungen.filter((z) => z.skonto);
  const faellig = zahlungen.filter((z) => !z.skonto);
  const wann = (datum: string) => `${relativeDays(daysUntil(datum))} (${formatDate(datum)})`;
  const abzug = (z: FaelligeZahlung) => `${formatPercent(z.skonto!.percent)} Skonto (${formatEuro(z.skonto!.amount)})`;
  const stand = (datum: string) => `fällig ${daysUntil(datum) < 0 ? "seit" : "am"} ${formatDate(datum)}`;
  return [
    ...aufgabe(
      "skonto",
      skonto,
      (z) => [`Skonto läuft ${relativeDays(daysUntil(z.datum))} ab: ${z.supplierName}`, `${formatEuro(z.open)} · ${abzug(z)} bis ${formatDate(z.datum)}`],
      [`${skonto.length} Belege mit ablaufendem Skonto`, skonto[0] ? `Zuerst ${wann(skonto[0].datum)}: ${skonto[0].supplierName}, ${abzug(skonto[0])}` : ""],
      ziel,
    ),
    ...aufgabe(
      "belege-faellig",
      faellig,
      (z) => [
        `Beleg von ${z.supplierName} ${daysUntil(z.datum) < 0 ? "überfällig" : `${relativeDays(daysUntil(z.datum))} fällig`}`,
        `${formatEuro(z.open)} · ${stand(z.datum)}`,
      ],
      [`${faellig.length} Belege zu überweisen`, faellig[0] ? `Zuerst: ${faellig[0].supplierName}, ${stand(faellig[0].datum)}` : ""],
      ziel,
    ),
  ];
}
