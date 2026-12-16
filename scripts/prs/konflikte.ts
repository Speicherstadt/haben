import { isDeepStrictEqual } from "node:util";
import { migrationsstand } from "./migrationsstand.ts";
import { migrationen } from "./regel.ts";
import { geaendert, vergleich } from "./vergleich.ts";
import type { Kandidat } from "./warteschlange.ts";

type Stand = { stand: { oid: string; naechste: number }; prs: Kandidat[] };
type Git = ReturnType<typeof vergleich>;
const ziel = (pr: Kandidat, main: string) => (pr.baseRefName === "main" ? main : pr.baseRef?.target.oid);

// Fremde Dateinamen und Funktionssignaturen erscheinen auch in der Markdown-Tabelle von GitHub Actions.
function namen(werte: string[]) {
  const kurz = werte.slice(0, 5).map((w) => w.replace(/[^a-zA-Z0-9ÄÖÜäöüß_.,() $/-]/g, "?").slice(0, 160));
  return kurz.join(", ") + (werte.length > kurz.length ? ` (+${werte.length - kurz.length})` : "");
}

function befund(gegen: string, merge: ReturnType<Git["merge"]>, gemeinsam: string[]) {
  return [
    ...(merge.weitere.length ? [`${gegen} – Dateikonflikt in ${namen(merge.weitere)}`] : []),
    ...(gemeinsam.length ? [`${gegen} – gleichzeitig geändert im Sollbestand – ${namen(gemeinsam)}`] : []),
    ...(merge.meta.length ? [`${gegen} – ${merge.weitere.length || gemeinsam.length ? "" : "nur "}Metadaten/Inventar – ${namen(merge.meta)}`] : []),
  ];
}

function schritte(git: Git, pr: Kandidat) {
  const dateien = git.sql(pr.headRefOid);
  const sql = pr.files.filter((f) => f.changeType === "ADDED" && dateien.has(f.path)).map((f) => ({ pfad: f.path, hash: dateien.get(f.path)! }));
  return { pr, sql, hinweise: [] as string[], geerbt: new Set<string>(), eltern: new Map<number, string>() };
}
type Schritte = ReturnType<typeof schritte>;

// Bei mehreren belegten Vorgängern muss einer alle anderen und die bisherige Basis enthalten.
function anteil(git: Git, schritt: Schritte, main: string, aktuell: NonNullable<ReturnType<Git["inventar"]>>) {
  const { pr, eltern } = schritt;
  const ref = ziel(pr, main);
  const start = ref && git.basis(ref, pr.headRefOid);
  if (!start) return;
  const refs = [start, ...eltern.values()];
  const basis = refs.length === 1 ? start : refs.find((kandidat) => refs.every((r) => r === kandidat || git.basis(r, kandidat) === r));
  if (!basis) return;
  const merge = git.merge(basis, main, pr.headRefOid);
  const alt = git.inventar(basis);
  const kopf = git.inventar(pr.headRefOid);
  if (!alt || !kopf) return;
  const objekte = geaendert(alt, kopf);
  const aufMain = geaendert(alt, aktuell);
  const gemeinsam = [...objekte].filter((name) => aufMain.has(name));
  return { ...schritt, basis, merge, objekte, hinweise: [...schritt.hinweise, ...befund("main", merge, gemeinsam)] };
}
type Anteil = NonNullable<ReturnType<typeof anteil>>;

function doppelt(git: Git, a: Schritte, b: Schritte) {
  const gemeinsam = a.sql.filter((s) => b.sql.some((t) => t.hash === s.hash));
  if (!gemeinsam.length) return;
  const vorgaenger = git.basis(a.pr.headRefOid, b.pr.headRefOid);
  const eltern = vorgaenger === a.pr.headRefOid ? a : vorgaenger === b.pr.headRefOid ? b : undefined;
  if (eltern && a.pr.headRefOid !== b.pr.headRefOid) {
    const kind = eltern === a ? b : a;
    kind.eltern.set(eltern.pr.number, eltern.pr.headRefOid);
    for (const s of kind.sql) if (eltern.sql.some((t) => t.hash === s.hash && t.pfad === s.pfad)) kind.geerbt.add(s.pfad);
    if (!kind.geerbt.size) kind.hinweise.push("Umbenanntes SQL prüfen");
    return;
  }
  a.hinweise.push(`SQL identisch mit #${b.pr.number}, prüfen`);
  b.hinweise.push(`SQL identisch mit #${a.pr.number}, prüfen`);
}

function paare(git: Git, teile: Anteil[]) {
  for (const [i, a] of teile.entries())
    for (const b of teile.slice(i + 1)) {
      if (a.eltern.has(b.pr.number) || b.eltern.has(a.pr.number)) continue;
      const gemeinsam = [...a.objekte].filter((name) => b.objekte.has(name));
      // Bei ungelösten Dateikonflikten keinen Baum mit Konfliktmarken zum nächsten Vergleich heranziehen.
      const merge = a.merge.weitere.length || b.merge.weitere.length ? { baum: "", weitere: [], meta: [] } : git.merge(b.basis, a.merge.baum, b.pr.headRefOid);
      if (merge.meta.length || merge.weitere.length || gemeinsam.length) {
        a.hinweise.push(...befund(`#${b.pr.number}`, merge, gemeinsam));
        b.hinweise.push(...befund(`#${a.pr.number}`, merge, gemeinsam));
      }
    }
}

export function analysieren({ prs, stand: { oid } }: Stand, quelle?: string): Kandidat[] {
  const kandidaten = prs.filter((pr) => migrationen(pr.files).length);
  if (!kandidaten.length) return prs;
  const git = vergleich([oid, ...kandidaten.flatMap((p) => [p.headRefOid, ziel(p, oid) ?? oid])], quelle);
  try {
    const aktuell = git.inventar(oid);
    if (!aktuell) throw new Error("Sollbestand von main nicht lesbar.");
    const bekannt = new Set(git.sql(oid).values());
    const alle = kandidaten.map((pr) => schritte(git, pr));
    for (const [i, a] of alle.entries()) for (const b of alle.slice(i + 1)) doppelt(git, a, b);
    const teile = alle.map((s) => anteil(git, s, oid, aktuell)).filter((t) => t !== undefined);
    paare(git, teile);
    return prs.map((pr) => {
      if (!kandidaten.includes(pr)) return pr;
      const teil = teile.find((t) => t.pr === pr);
      if (!teil) return { ...pr, analyse: { hinweise: [], gruende: ["Basis oder Sollbestand prüfen"], geerbt: new Set<string>() } };
      const { hinweise, geerbt, eltern, sql } = teil;
      const vorhanden = sql.filter((s) => bekannt.has(s.hash));
      if (vorhanden.length) hinweise.push(`SQL bereits auf main, prüfen: ${namen(vorhanden.map((s) => s.pfad))}`);
      const gruende = [...eltern.keys()].map((n) => `Enthält #${n}`);
      return { ...pr, analyse: { hinweise, gruende, geerbt } };
    });
  } finally {
    git.aufraeumen();
  }
}

function schluessel({ stand, prs }: Stand) {
  return { stand, prs: prs.map(({ mergeable: _, ...pr }) => pr) };
}

export function vorschau(lesen: () => Stand = migrationsstand, pruefen: (s: Stand) => Kandidat[] = analysieren) {
  for (const versuch of [1, 2]) {
    const start = lesen();
    const prs = pruefen(start);
    if (isDeepStrictEqual(schluessel(start), schluessel(lesen()))) return { stand: start.stand, prs };
    if (versuch === 1) console.error("Stand geändert, lese die offenen PRs erneut.");
  }
  throw new Error("PR oder Basis während der Analyse geändert. Bitte erneut starten.");
}
