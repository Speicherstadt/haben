import { germanDay, parsePeriodKey, periodKey, periodLabel, type VatPeriod } from "@haben/core";

/* Monat der Vorprüfung in der Adresse (#4061), JJJJ-MM */

const verschoben = ({ year, month }: VatPeriod, schritt: number): VatPeriod => {
  const n = year * 12 + month - 1 + schritt;
  return { year: Math.floor(n / 12), month: (n % 12) + 1 };
};

const laufenderMonat = (heute: string): VatPeriod => parsePeriodKey(heute.slice(0, 7))!;

/** Der Monat aus der Adresse; ohne gültigen Monat der letzte abgelaufene */
export function vorpruefungMonat(monat: string | undefined, heute = germanDay(new Date())): VatPeriod {
  const gewaehlt = monat ? parsePeriodKey(monat) : null;
  return gewaehlt && gewaehlt.month <= 12 ? gewaehlt : verschoben(laufenderMonat(heute), -1);
}

/** Zur Auswahl: der laufende und die zwölf Monate davor, dazu der gezeigte; Pfeile bis zum laufenden Monat */
export function monatswahl(gezeigt: VatPeriod, heute = germanDay(new Date())) {
  const laufend = laufenderMonat(heute);
  const monate = Array.from({ length: 13 }, (_, i) => verschoben(laufend, -i));
  if (!monate.some((m) => periodKey(m) === periodKey(gezeigt))) monate.push(gezeigt);
  const schritt = (name: string, n: number) => {
    const ziel = verschoben(gezeigt, n);
    return { label: `${name} ${periodLabel(ziel)}`, monat: periodKey(ziel) };
  };
  return {
    optionen: monate.map((m) => ({ value: periodKey(m), label: periodLabel(m) })),
    zurueck: gezeigt.year > 2000 ? schritt("Vormonat", -1) : null,
    vor: periodKey(gezeigt) < periodKey(laufend) ? schritt("Folgemonat", 1) : null,
  };
}
