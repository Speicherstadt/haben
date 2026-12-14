import werkbank from "../../.github/werkbank.json" with { type: "json" };

const heiklePfade = werkbank.heikel.map((muster) => new RegExp(muster));
export const MAINTAINER = "firsttris";
export const REPO = "Speicherstadt/haben";

/*
 * Vorschlag für die Rangliste der offenen Pull Requests (Skill `prs-abarbeiten`, Schritt 2) aus dem, was sich ohne
 * Lesen des Diffs entscheiden lässt. Platz 1 („Fertig“) erkennt kein Skript, weil er eine Prüfung voraussetzt; den
 * setzt der Agent nach dem Lesen. Ob ein roter Check auf `main` genauso rot ist, prüft der Agent ebenfalls.
 */

export type Check = {
  name?: string;
  workflowName?: string;
  startedAt?: string;
  conclusion?: string | null;
  status?: string | null;
  state?: string | null;
};
export type Kommentar = { author: { login: string }; body: string; createdAt: string };
export type PullRequest = {
  number: number;
  title: string;
  author: { login: string };
  assignees: { login: string }[];
  reviewRequests: { login?: string }[];
  isDraft: boolean;
  isCrossRepository: boolean;
  mergeable: string;
  headRefOid: string;
  createdAt: string;
  files: { path: string }[];
  statusCheckRollup: Check[];
  comments: Kommentar[];
  commits: { committedDate: string }[];
};

export type Ci = "grün" | "rot" | "läuft" | "nicht gelaufen";
export type Lage = {
  number: number;
  title: string;
  platz: 2 | 3 | 4 | 5 | 6 | 7;
  ci: Ci;
  roteChecks: string[];
  heikel: boolean;
  migrationen: string[];
  dateien: number;
  pruefende: string[];
  maintainerAngefragt: boolean;
  grund: string;
};

/** Die Zuweisung an den Autor selbst belegt kein Review. */
export function pruefende(pr: Pick<PullRequest, "author" | "assignees">): string[] {
  return pr.assignees.map((person) => person.login).filter((login) => login !== pr.author.login);
}

export function maintainerAngefragt(pr: Pick<PullRequest, "reviewRequests">): boolean {
  return pr.reviewRequests.some((person) => person.login === MAINTAINER);
}

/** Ab so vielen Dateien gilt ein Pull Request als groß (Platz 3) */
export const GROSS = 15;
const ROT = ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"];

// Ein Lauf in der Warteschlange hat bei gh noch kein startedAt (0001-01-01) und ist trotzdem der neueste
const start = (c: Check) => (c.status && c.status !== "COMPLETED" ? "\uffff" : (c.startedAt ?? ""));

/** Je Workflow und Name nur der zuletzt gestartete Lauf: ein abgebrochener Lauf, den ein neuer Push überholt hat, ist nicht rot */
function letzteLaeufe(checks: Check[]): Check[] {
  const letzte = new Map<string, Check>();
  checks.forEach((c, i) => {
    const schluessel = c.name ? `${c.workflowName ?? ""}/${c.name}` : `#${i}`;
    const bisher = letzte.get(schluessel);
    if (!bisher || start(c) >= start(bisher)) letzte.set(schluessel, c);
  });
  return [...letzte.values()];
}

export function ci(alle: Check[]): { ci: Ci; rot: string[] } {
  const checks = letzteLaeufe(alle);
  if (checks.every((c) => c.conclusion === "SKIPPED")) return { ci: "nicht gelaufen", rot: [] };
  const rot = checks.filter((c) => ROT.includes(c.conclusion ?? c.state ?? "")).map((c) => c.name ?? "?");
  if (rot.length > 0) return { ci: "rot", rot };
  const offen = checks.some((c) => (c.status && c.status !== "COMPLETED") || c.state === "PENDING");
  return { ci: offen ? "läuft" : "grün", rot: [] };
}

/** Neue Migrationen: SQL-Dateien in apps/web/drizzle/, nicht meta/ */
export function migrationen(files: { path: string }[]): string[] {
  return files.map((f) => f.path).filter((p) => /^apps\/web\/drizzle\/[^/]+\.sql$/.test(p));
}

// Überschrift der Vorlage „Selbstprüfung“, so wie sie in Pull Requests ankommt: auch mit Backticks oder als HTML eingefügt (dann <code> statt Backticks)
const SELBSTPRUEFUNG = /^\s*(?:#{2,3}\s*|<h[23][^>]*>\s*)Selbstprüfung \((?:`|<code>)?beitrag-pruefen(?:`|<\/code>)?\)/m;
const NACHTRAG = /Nachtrag (?:zur )?Selbstprüfung \((?:`|<code>)?beitrag-pruefen(?:`|<\/code>)?\)/;

/** Selbstprüfung (beitrag-pruefen), die den Head als Stand nennt oder per Nachtrag (im selben oder einem eigenen Kommentar) bis zu ihm reicht */
export function selbstpruefungAktuell(kommentare: Kommentar[], head: string): boolean {
  const kurz = head.slice(0, 7);
  if (!kommentare.some((k) => SELBSTPRUEFUNG.test(k.body))) return false;
  return kommentare.some((k) => (SELBSTPRUEFUNG.test(k.body) || NACHTRAG.test(k.body)) && k.body.includes(kurz));
}

export function lage(pr: PullRequest, maintainer: string[]): Lage {
  const { ci: stand, rot } = ci(pr.statusCheckRollup);
  const dateien = pr.files.map((f) => f.path);
  const heikel = dateien.some((datei) => !datei.endsWith(".md") && heiklePfade.some((pfad) => pfad.test(datei)));
  const neu = migrationen(pr.files);
  const letzterCommit =
    pr.commits
      .map((c) => c.committedDate)
      .sort()
      .at(-1) ?? pr.createdAt;
  // Beim eigenen Pull Request eines Maintainers sind seine Kommentare die des Autors, keine Befunde an ihn
  const unsere = pr.comments
    .filter((k) => k.author.login !== pr.author.login && maintainer.includes(k.author.login))
    .map((k) => k.createdAt)
    .sort();
  const unserLetzter = unsere.at(-1);
  const basis = {
    number: pr.number,
    title: pr.title,
    ci: stand,
    roteChecks: rot,
    heikel,
    migrationen: neu,
    dateien: dateien.length,
    pruefende: pruefende(pr),
    maintainerAngefragt: maintainerAngefragt(pr),
  };

  // Nachbesserungen auf unsere Befunde kommen vor fehlenden Prüfungen (prs-abarbeiten, Platz 7)
  if (unserLetzter && letzterCommit > unserLetzter) return { ...basis, platz: 4, grund: "neue Commits seit unserem letzten Kommentar" };
  if (unserLetzter) return { ...basis, platz: 6, grund: "unser Kommentar ist das Letzte, wartet auf den Autor" };
  if (pr.isCrossRepository && !selbstpruefungAktuell(pr.comments, pr.headRefOid))
    return { ...basis, platz: 7, grund: "Selbstprüfung fehlt oder nennt den letzten Commit nicht" };
  if (pr.mergeable === "CONFLICTING") return { ...basis, platz: 5, grund: "Konflikt mit main" };
  if (stand === "rot") return { ...basis, platz: 5, grund: `rot: ${rot.join(", ")} (auf main genauso?)` };
  if (heikel || neu.length > 0 || dateien.length >= GROSS)
    return { ...basis, platz: 3, grund: [heikel && "heikel", neu.length > 0 && "Migration", dateien.length >= GROSS && "groß"].filter(Boolean).join(", ") };
  return { ...basis, platz: 2, grund: "klein, nicht heikel" };
}

/** Ohne Entwürfe, nach Platz, gleich einfache nach Alter */
export function rangliste(prs: PullRequest[], maintainer: string[]): Lage[] {
  const alter = new Map(prs.map((pr) => [pr.number, pr.createdAt]));
  return prs
    .filter((pr) => !pr.isDraft)
    .map((pr) => lage(pr, maintainer))
    .sort((a, b) => a.platz - b.platz || (alter.get(a.number) ?? "").localeCompare(alter.get(b.number) ?? ""));
}
