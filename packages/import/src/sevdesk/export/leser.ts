import { parseDatevBuchungsstapel } from "../../datev.ts";
import { buildVouchers } from "./belege.ts";
import { parseDocumentXml } from "./document-xml.ts";
import { baseName, DEFAULT_LIMITS, unzipLimited, type Budget } from "./entpacken.ts";
import type { SevExportDocument, SevExportFile, SevExportOptions, SevExportResult, SevExportStack } from "./types.ts";

/*
 * Liest den Export „Buchungsdaten & Belegbilder“ von sevDesk (Steuern › Mein Steuerberater), ohne Datenbank.
 * Aufbau laut Testdaten (test-fixtures/sevdesk/README.md): `EXTF_Buchungsstapel_….csv`, `EXTF_GP_Stamm_….csv`
 * und je Richtung `DATEV_Rechnungsausgang_….zip` bzw. `DATEV_Rechnungseingang_….zip` mit `document.xml` und den
 * Belegdateien. Stapel liest der vorhandene DATEV-Leser; die Stammdaten bleiben ungelesen.
 *
 * Als sevDesk erkannt wird eine ZIP mit Buchungsstapel und Stammdaten oder Belegordner. Ein Accountable-Export
 * hat auch einen Stapel, aber `Belege.zip` statt der Ordner und keine Stammdaten.
 */

const STACK = /^EXTF_Buchungsstapel.*\.csv$/i;
const PARTNERS = /^EXTF_GP_Stamm.*\.csv$/i;
const FOLDER = /^DATEV_Rechnungs(ausgang|eingang).*\.zip$/i;

const wanted = (path: string) => [STACK, PARTNERS, FOLDER].some((pattern) => pattern.test(baseName(path)));
const named = (files: Record<string, Uint8Array>, pattern: RegExp) =>
  Object.keys(files)
    .filter((path) => pattern.test(baseName(path)))
    .sort();

/** Pfade je Dateiname, für die Dateisuche unter Ordnern der inneren ZIP. */
function pathsByName(files: Record<string, Uint8Array>) {
  const paths = new Map<string, string[]>();
  for (const path of Object.keys(files)) {
    const name = baseName(path);
    const list = paths.get(name) ?? [];
    list.push(path);
    paths.set(name, list);
  }
  return paths;
}

type Folders =
  | { ok: true; documents: SevExportDocument[]; files: Map<string, SevExportFile>; ambiguousFiles: Set<string>; incomplete: boolean }
  | { ok: false; reason: string };

function readFolders(outer: Record<string, Uint8Array>, budget: Budget, hints: string[]): Folders {
  const documents: SevExportDocument[] = [];
  const files = new Map<string, SevExportFile>();
  const ambiguousFiles = new Set<string>();
  const bekannteGuids = new Set<string>();
  const archives = named(outer, FOLDER);
  if (archives.length === 0) {
    hints.push("Der Export enthält keine Belegordner. Beleglinks bleiben ungeklärt.");
    return { ok: true, documents, files, ambiguousFiles, incomplete: true };
  }
  let incomplete = false;
  for (const archive of archives) {
    const inner = unzipLimited(outer[archive]!, budget, () => true);
    if (!inner.ok) {
      if (inner.limit) return { ok: false, reason: inner.reason };
      hints.push(`${archive}: ${inner.reason}`);
      incomplete = true;
      continue;
    }
    const xmlDateien = Object.keys(inner.files).filter((path) => baseName(path).toLowerCase() === "document.xml");
    const [xml] = xmlDateien;
    if (!xml) {
      hints.push(`${archive}: document.xml fehlt; die Belegdateien lassen sich keiner Buchung zuordnen.`);
      incomplete = true;
      continue;
    }
    const paths = pathsByName(inner.files);
    const parsed = parseDocumentXml(inner.files[xml]!, archive);
    if (!parsed.ok) return parsed;
    hints.push(...parsed.hints);
    if (parsed.hints.length > 0) incomplete = true;
    for (const document of parsed.documents) {
      if (bekannteGuids.has(document.guid)) {
        ambiguousFiles.add(document.guid);
        hints.push(`${archive}: GUID ${document.guid} steht schon in einem anderen document.xml; der erste Eintrag gilt.`);
        continue;
      }
      bekannteGuids.add(document.guid);
      documents.push(document);
      const pfade = paths.get(document.fileName) ?? [];
      if (xmlDateien.length > 1 || pfade.length > 1 || document.ambiguousFile) ambiguousFiles.add(document.guid);
      const bytes = inner.files[document.fileName] ?? inner.files[pfade[0] ?? ""];
      if (bytes) files.set(document.guid, { fileName: document.fileName, bytes });
      else hints.push(`${archive}: Datei ${document.fileName} (GUID ${document.guid}) steht in document.xml, fehlt aber in der ZIP.`);
    }
  }
  return { ok: true, documents, files, ambiguousFiles, incomplete };
}

type Stacks = { ok: true; stacks: SevExportStack[] } | { ok: false; reason: string };

function readStacks(outer: Record<string, Uint8Array>, options: SevExportOptions, hints: string[]): Stacks {
  const stacks: SevExportStack[] = [];
  for (const name of named(outer, STACK)) {
    const bytes = outer[name]!;
    let stack: SevExportStack["stack"];
    try {
      stack = parseDatevBuchungsstapel(bytes);
    } catch (error) {
      return { ok: false, reason: `${name}: ${error instanceof Error ? error.message : String(error)}` };
    }
    const fromHeader = stack.header.kontenrahmen === "SKR03" || stack.header.kontenrahmen === "SKR04" ? stack.header.kontenrahmen : null;
    if (fromHeader && fromHeader !== options.kontenrahmen)
      hints.push(`${name}: Kopf nennt ${fromHeader}, eingestellt ist ${options.kontenrahmen}; es gilt der Kopf.`);
    hints.push(...stack.warnings.map((w) => `${name}: ${w}`));
    stacks.push({ name, bytes, stack, kontenrahmen: fromHeader ?? options.kontenrahmen });
  }
  markNebenstapel(stacks, hints);
  return { ok: true, stacks };
}

/** sevDesk legt Buchungen außerhalb des exportierten Jahres in diesen Ordner (Version 1.0 belegt, #472) */
const NEBENSTAPEL = /(^|\/)abweichende Wirtschaftsjahre\//i;
/** Exportierter Zeitraum laut Kopf, sonst laut Buchungen */
function zeitraumOf({ stack }: SevExportStack): string {
  const dates = stack.bookings.map((b) => b.date).sort();
  return `${stack.header.dateFrom || dates[0] || "?"} bis ${stack.header.dateTo || dates.at(-1) || "?"}`;
}

/**
 * Nebenstapel bekommen die Zeiträume der übrigen Stapel: Kürzere Exporte desselben Jahres haben je eigene Nebenstapel,
 * die sich nicht gegenseitig sperren. Ohne übrige Stapel ist die Herkunft unklar; das nennt ein Hinweis.
 */
function markNebenstapel(stacks: SevExportStack[], hints: string[]) {
  const zeitraeume = [...new Set(stacks.filter((s) => !NEBENSTAPEL.test(s.name)).map(zeitraumOf))].sort();
  for (const s of stacks) {
    if (!NEBENSTAPEL.test(s.name)) continue;
    s.nebenstapelVon = zeitraeume.join(", ") || "unklar";
    if (zeitraeume.length === 0) hints.push(`${s.name}: Stapel eines abweichenden Wirtschaftsjahres ohne den Stapel des exportierten Zeitraums.`);
  }
}

export function readSevdeskExport(archive: Uint8Array, options: SevExportOptions): SevExportResult {
  const budget: Budget = { limits: { ...DEFAULT_LIMITS, ...options.limits }, entries: 0, bytes: 0 };
  const outer = unzipLimited(archive, budget, wanted);
  if (!outer.ok) return { ok: false, reason: outer.reason };
  if (named(outer.files, STACK).length === 0) {
    return { ok: false, reason: "Kein Export „Buchungsdaten & Belegbilder“ von sevDesk: EXTF_Buchungsstapel_….csv fehlt." };
  }
  if (named(outer.files, PARTNERS).length === 0 && named(outer.files, FOLDER).length === 0) {
    return {
      ok: false,
      reason:
        "Die ZIP-Datei sieht nicht nach dem Export „Buchungsdaten & Belegbilder“ von sevDesk aus: Stammdaten (EXTF_GP_Stamm_….csv) und Belegordner (DATEV_Rechnungsausgang_….zip, DATEV_Rechnungseingang_….zip) fehlen.",
    };
  }
  const hints: string[] = [];
  const folders = readFolders(outer.files, budget, hints);
  if (!folders.ok) return folders;
  const stacks = readStacks(outer.files, options, hints);
  if (!stacks.ok) return stacks;
  const vouchers = buildVouchers(stacks.stacks, folders.documents, hints, folders.incomplete);
  const partnerFiles = named(outer.files, PARTNERS).map((name) => ({ name, bytes: outer.files[name]! }));
  return {
    ok: true,
    export: {
      stacks: stacks.stacks,
      partnerFiles,
      vouchers,
      documents: folders.documents,
      files: folders.files,
      ambiguousFiles: folders.ambiguousFiles,
      hints,
    },
  };
}
