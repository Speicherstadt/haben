/** Laufende Positionen im Angebot (#4218): Intervall, Überschrift ihrer Summe und freiwillige Laufzeit */
export const LAUFEND = {
  de: {
    interval: (weeks: number | null, months: number | null) => {
      if (weeks !== null) return weeks === 1 ? "wöchentlich" : `alle ${weeks} Wochen`;
      if (months === 1) return "monatlich";
      if (months === 3) return "vierteljährlich";
      if (months === 12) return "jährlich";
      return months! % 12 === 0 ? `alle ${months! / 12} Jahre` : `alle ${months} Monate`;
    },
    title: (interval: string) => `Laufende Leistungen, ${interval}`,
    minTerm: (months: number) => `Mindestlaufzeit ${months === 1 ? "1 Monat" : `${months} Monate`}`,
    notice: (weeks: number | null, months: number | null) =>
      `Kündigungsfrist ${weeks !== null ? (weeks === 1 ? "1 Woche" : `${weeks} Wochen`) : months === 1 ? "1 Monat" : `${months} Monate`}`,
  },
  en: {
    interval: (weeks: number | null, months: number | null) => {
      if (weeks !== null) return weeks === 1 ? "weekly" : `every ${weeks} weeks`;
      if (months === 1) return "monthly";
      if (months === 3) return "quarterly";
      if (months === 12) return "yearly";
      return months! % 12 === 0 ? `every ${months! / 12} years` : `every ${months} months`;
    },
    title: (interval: string) => `Recurring services, ${interval}`,
    minTerm: (months: number) => `Minimum term ${months === 1 ? "1 month" : `${months} months`}`,
    notice: (weeks: number | null, months: number | null) =>
      `Notice period ${weeks !== null ? (weeks === 1 ? "1 week" : `${weeks} weeks`) : months === 1 ? "1 month" : `${months} months`}`,
  },
};
