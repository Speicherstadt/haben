/*
 * Altstellen je Datei, gemeinsam für die Prüfungen in scripts/raster/ und scripts/kein-let/: altstellen.json erlaubt je
 * Datei eine Stelle (etwa eine Deklaration) so oft, wie sie beim Erfassen vorkam. Gezählt wird je Datei, damit Verschieben
 * innerhalb der Datei kein Fehler ist; weniger als erlaubt ist ein Hinweis, `--aufraeumen` senkt dann die Zahl.
 */

export type Finding = { line: number; declaration: string };
/** Datei → Deklaration → Anzahl */
export type Allowed = Record<string, Record<string, number>>;
export type Excess = Finding & { file: string; count: number; allowed: number };
export type Removable = { file: string; declaration: string; count: number; allowed: number };

export function count(findings: Finding[]): Record<string, number> {
  const declarations = findings.map(({ declaration }) => declaration);
  return Object.fromEntries([...new Set(declarations)].map((declaration) => [declaration, declarations.filter((d) => d === declaration).length]));
}

/** Stellen einer Deklaration, die in ihrer Datei öfter vorkommt, als altstellen.json erlaubt */
export function excessFindings(found: Record<string, Finding[]>, allowed: Allowed): Excess[] {
  return Object.entries(found).flatMap(([file, findings]) => {
    const counts = count(findings);
    return findings
      .map((finding) => ({ ...finding, file, count: counts[finding.declaration] ?? 0, allowed: allowed[file]?.[finding.declaration] ?? 0 }))
      .filter((finding) => finding.count > finding.allowed);
  });
}

/** Einträge in altstellen.json, die seltener oder nicht mehr vorkommen */
export function removableEntries(found: Record<string, Finding[]>, allowed: Allowed): Removable[] {
  return Object.entries(allowed).flatMap(([file, declarations]) => {
    const counts = count(found[file] ?? []);
    return Object.entries(declarations)
      .map(([declaration, allowedCount]) => ({ file, declaration, count: counts[declaration] ?? 0, allowed: allowedCount }))
      .filter((entry) => entry.count < entry.allowed);
  });
}

const sortedKeys = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b))) as Record<string, T>;

/** Liste nach --erfassen (alles, was es gibt) oder --aufraeumen (höchstens die bisherige Anzahl), sortiert */
export function allowedList(found: Record<string, Finding[]>, previous?: Allowed): Allowed {
  const entries = Object.entries(found).flatMap(([file, findings]) => {
    const counts = Object.entries(count(findings))
      .map(([declaration, n]) => [declaration, previous ? Math.min(n, previous[file]?.[declaration] ?? 0) : n] as const)
      .filter(([, n]) => n > 0);
    return counts.length > 0 ? [[file, sortedKeys(Object.fromEntries(counts))] as const] : [];
  });
  return sortedKeys(Object.fromEntries(entries));
}
