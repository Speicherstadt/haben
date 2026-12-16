/** Quelle des Vorschaubilds eines Belegs in der Liste (#2253); null zeigt das Symbol */
export function belegBild(id: string, mimeType: string): string | null {
  if (mimeType === "application/pdf") return `/api/vorschaubild/beleg/${id}`;
  // Bilder zeigt der Browser selbst; HEIC zeigt kaum einer, wie in BelegVorschau
  if (mimeType.startsWith("image/") && mimeType !== "image/heic") return `/api/beleg/${id}`;
  return null;
}

/** Quelle des Vorschaubilds einer Rechnung; ein Entwurf ohne Nummer hat noch kein PDF */
export function rechnungBild(id: string, nummer: string | null): string | null {
  return nummer ? `/api/vorschaubild/rechnung/${id}` : null;
}

/** Der Eintrag nach `id` in der Reihenfolge der Liste; null am Ende */
export function naechster(ids: string[], id: string): string | null {
  const stelle = ids.indexOf(id);
  return stelle < 0 ? null : (ids[stelle + 1] ?? null);
}

/** Steuersätze eines Dokuments in Hundertstel Prozent, jeder einmal, der höchste zuerst: „19 % · 7 %“; ohne Satz „–“ */
export function formatSaetze(saetze: number[]): string {
  const einmal = [...new Set(saetze)].sort((a, b) => b - a);
  return einmal.map((s) => `${(s / 100).toLocaleString("de-DE")} %`).join(" · ") || "–";
}
