import { isDeepStrictEqual } from "node:util";

export const DRIZZLE = "apps/web/drizzle";
export const JOURNAL = `${DRIZZLE}/meta/_journal.json`;
export const BESTAND = "apps/web/src/server/db/trigger-inventory.json";

export type Eintrag = { idx: number; tag: string; when: number; breakpoints: boolean };
type Lesen = (pfad: string) => string;

export function journal(lesen: Lesen): Eintrag[] {
  const { entries }: { entries: Eintrag[] } = JSON.parse(lesen(JOURNAL));
  entries.forEach(({ idx, when, tag }, i) => {
    if (idx !== i || !/^\d{4}_[a-zA-Z0-9_]+$/.test(tag) || Number(tag.slice(0, 4)) !== i) throw new Error(`Ungültige Migrationsnummer bei ${tag}`);
    if (!Number.isSafeInteger(when) || when <= (entries[i - 1]?.when ?? 0)) throw new Error(`Zeitstempel steigt bei ${tag} nicht an`);
  });
  return entries;
}

export const snapshot = (tag: string) => `${DRIZZLE}/meta/${tag.slice(0, 4)}_snapshot.json`;

// Nur vollständige Paare aus SQL und Snapshot dürfen neu sein, auch nach der Erzeugung im temporären Verzeichnis.
export function anhang(basis: Eintrag[], stand: Eintrag[], diff: string) {
  if (!isDeepStrictEqual(basis, stand.slice(0, basis.length))) throw new Error("Bestehende Einträge im Journal wurden geändert");
  const neu = stand.slice(basis.length);
  const erwartet = new Set(neu.flatMap(({ tag }) => [`A\t${DRIZZLE}/${tag}.sql`, `A\t${snapshot(tag)}`]));
  if (neu.length) erwartet.add(`M\t${JOURNAL}`);
  for (const zeile of diff.split("\n").filter(Boolean)) {
    if (!erwartet.delete(zeile)) throw new Error(`Geänderte oder nicht zugeordnete Migration: ${zeile}`);
  }
  if (erwartet.size) throw new Error(`Im Journal aufgeführt, aber nicht neu: ${[...erwartet].join(", ")}`);
  return neu;
}

function stand(lesen: Lesen, tag: string) {
  const { id, prevId, ...schema } = JSON.parse(lesen(snapshot(tag)));
  if (!id || !prevId || id === prevId) throw new Error(`Ungültiger Snapshot für ${tag}`);
  return { id, prevId, schema };
}

export function schritte(lesen: Lesen, vorher: Eintrag, neu: Eintrag[]) {
  // Bei --custom übernimmt Drizzle das vorherige Schema mit neuer ID.
  const staende = [vorher, ...neu].map(({ tag }) => stand(lesen, tag));
  return neu.map(({ tag, breakpoints }, i) => {
    const davor = staende[i]!;
    const danach = staende[i + 1]!;
    if (davor.id !== danach.prevId) throw new Error(`Falscher Vorgänger für ${tag}`);
    return { tag, name: tag.slice(5), custom: isDeepStrictEqual(davor.schema, danach.schema), breakpoints };
  });
}

// Das Inventar ist sortiert. Ein Textkonflikt zwischen benachbarten Einträgen ist harmlos, eine zweite Änderung
// derselben Funktion dagegen könnte die erste auch bei grünem Datenbanklauf unbemerkt überschreiben.
function objekte(lesen: Lesen) {
  const { functions, triggers, defaults, sealedTables, ...rest } = JSON.parse(lesen(BESTAND));
  const map = new Map<string, unknown>([["PostgreSQL und Erweiterungen", rest]]);
  for (const f of functions) map.set(`Funktion ${f.name}`, f);
  for (const t of triggers) map.set(`Trigger ${t.table}.${t.name}`, t);
  for (const d of defaults) map.set(`Standardwert ${d.table}.${d.column}`, d);
  for (const t of sealedTables) map.set(`Versiegelte Tabelle ${t}`, t);
  return map;
}

export function sollbestand(basisLesen: Lesen, mainLesen: Lesen, kopfLesen: Lesen) {
  const basis = objekte(basisLesen);
  const main = objekte(mainLesen);
  const kopf = objekte(kopfLesen);
  const erwartet = new Map(main);
  for (const name of new Set([...basis.keys(), ...kopf.keys()])) {
    if (isDeepStrictEqual(kopf.get(name), basis.get(name))) continue;
    if (!isDeepStrictEqual(main.get(name), basis.get(name))) throw new Error(`Auf beiden Zweigen geändert: ${name}`);
    if (kopf.has(name)) erwartet.set(name, kopf.get(name));
    else erwartet.delete(name);
  }
  return (lesen: Lesen) => {
    const ist = objekte(lesen);
    for (const name of new Set([...ist.keys(), ...erwartet.keys()])) {
      if (!isDeepStrictEqual(ist.get(name), erwartet.get(name))) throw new Error(`Unerwartete Änderung im Sollbestand: ${name}`);
    }
  };
}
