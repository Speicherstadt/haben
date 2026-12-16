/**
 * Fester Auftrag für den DATEV-Export: Zeitraum in Sekunden seit 1970 (Mitternacht Europe/Berlin), Einnahmen, Ausgaben,
 * Zahlungen, Kasse und Anlagen (EXTCD), festgeschriebene eingeschlossen, ohne Belegbilder (die holt der Abruf je Beleg),
 * und **nie festschreiben**.
 */
export const DATEV_EXPORT_QUERY = (from: string, to: string): Record<string, string> => ({
  startDate: String(berlinSeconds(from, false)),
  endDate: String(berlinSeconds(to, true)),
  scope: "EXTCD",
  exportByPaydate: "false",
  includeEnshrined: "true",
  enshrineDocuments: "false",
  includeDocumentImages: "false",
});

/** Beginn bzw. Ende eines Kalendertags in Europe/Berlin als Unix-Sekunden */
function berlinSeconds(day: string, end: boolean): number {
  const utc = Date.parse(`${day}T${end ? "23:59:59" : "00:00:00"}Z`);
  const offsetMinutes = berlinOffsetMinutes(new Date(utc));
  return Math.floor(utc / 1000) - offsetMinutes * 60;
}

function berlinOffsetMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" }).formatToParts(date);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const m = /GMT([+-]\d+)(?::(\d+))?/.exec(name);
  return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0) : 60;
}
