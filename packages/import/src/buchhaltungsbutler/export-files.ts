import { unzipSync } from "fflate";
import { type EntpackBudget, entpackBudget, EntpackGrenzeError, unzipBegrenzt } from "../entpack-grenze.ts";
import { decodeText } from "../decode.ts";
import { parseCsv } from "../csv.ts";
import type { BuchhaltungsbutlerFile, BuchhaltungsbutlerRow } from "./types.ts";
import { BuchhaltungsbutlerError } from "./types.ts";

export interface ExportPart {
  name: string;
  bytes: Uint8Array;
}

export interface ExportFiles {
  datev: Uint8Array;
  /** Dateiname des Buchungsstapels ohne Ordner, auch wenn er aus einer .zip kommt */
  datevName: string;
  /** BB Standardexport; ohne ihn kommen die Belegdaten aus den Beleginfo-Feldern des Buchungsstapels */
  bb: Uint8Array | null;
  /** Belege.zip, oder die schon entpackten Dateien des Ordners „Belege“ nach Pfad; null ohne beides (nur mit `ohneBelege`) */
  receipts: Uint8Array | Record<string, Uint8Array> | null;
  /** Dateien, die Haben nicht liest, etwa der Stamm der Debitoren und Kreditoren */
  ignored: string[];
}

const REQUIRED_BB_COLUMNS = [
  "Datum",
  "Betrag",
  "Sollkonto",
  "Habenkonto",
  "Steuerschlüssel",
  "Buchungsnummer",
  "Rechnungsnummern",
  "Gegenpartei",
  "Umsatzsteuer",
  "Beleglinks",
] as const;

export function readBbRows(bytes: Uint8Array): BuchhaltungsbutlerRow[] {
  const rows = parseCsv(decodeText(bytes), ";").filter((row) => row.some((field) => field.trim() !== ""));
  const titles = rows.shift()?.map((title) => title.trim()) ?? [];
  for (const required of REQUIRED_BB_COLUMNS) {
    if (!titles.includes(required)) throw new BuchhaltungsbutlerError(`BB Standardexport: Spalte „${required}“ fehlt.`);
  }
  return rows.map((fields, index) => {
    if (fields.length > titles.length) throw new BuchhaltungsbutlerError(`BB Standardexport, Zeile ${index + 2}: mehr Felder als Spalten.`);
    const row: BuchhaltungsbutlerRow = { __row: String(index + 2) };
    titles.forEach((title, i) => {
      if (title) row[title] = (fields[i] ?? "").trim();
    });
    return row;
  });
}

/** Belege aus Belege.zip: nach Dateiname ohne Ordner (NFC), dazu die Dateien im älteren Muster <Buchungsnummer>.pdf */
export interface ReceiptArchive {
  byName: Map<string, BuchhaltungsbutlerFile>;
  /** Dateinamen je GUID aus document.xml, dem Verzeichnis des DATEV-Belegtransfers; leer, wenn es fehlt */
  byGuid: Map<string, string[]>;
  /** Nur Dateien, die wie <Buchungsnummer>.pdf/.xml oder <Buchungsnummer>_<lfd>.pdf/.xml heißen */
  byBooking: Map<string, BuchhaltungsbutlerFile[]>;
}

/**
 * BuchhaltungsButler legt die Belege unter ihrem Originalnamen ab (Rechnung-EU-2026011.pdf); welche Datei zu welcher Buchung
 * gehört, steht in „Beleg-Dateinamen“ des BB Standardexports und als „Original-Dateiname“ im DATEV-Buchungsstapel.
 * Eine Datei kann an mehreren Buchungen hängen und liegt trotzdem nur einmal im ZIP.
 */
/** `budget`: dasselbe wie für readExportFiles, wenn Belege.zip aus einem Export-ZIP kommt (entpack-grenze.ts) */
export function readReceiptFiles(source: NonNullable<ExportFiles["receipts"]>, budget?: EntpackBudget): ReceiptArchive {
  const byName = new Map<string, BuchhaltungsbutlerFile>();
  const byBooking = new Map<string, BuchhaltungsbutlerFile[]>();
  const byGuid = new Map<string, string[]>();
  for (const [path, content] of Object.entries(source instanceof Uint8Array ? unzip(source, "Belege.zip", budget) : source)) {
    if (path.endsWith("/") || isMetadata(path)) continue;
    // macOS und Google Drive schreiben Umlaute zerlegt (NFD), der Buchungsstapel zusammengesetzt (NFC)
    const filename = baseName(path).normalize("NFC");
    if (isBediManifest(filename, content)) {
      for (const [guid, names] of readBediManifest(content)) byGuid.set(guid, names);
      continue;
    }
    const extension = /\.(pdf|xml)$/i.exec(filename)?.[1]?.toLowerCase();
    if (!extension) throw new BuchhaltungsbutlerError(`Belege.zip: „${path}“ ist weder eine PDF- noch eine XML-Datei.`);
    const role = extension === "xml" ? "xml" : "pdf";
    if (role === "pdf" && new TextDecoder().decode(content.subarray(0, 5)) !== "%PDF-") {
      throw new BuchhaltungsbutlerError(`Belege.zip: ${path} ist keine PDF-Datei.`);
    }
    if (role === "xml" && !new TextDecoder().decode(content.subarray(0, 200)).trimStart().startsWith("<")) {
      throw new BuchhaltungsbutlerError(`Belege.zip: ${path} ist keine XML-Datei.`);
    }
    if (byName.has(filename)) throw new BuchhaltungsbutlerError(`Belege.zip: Dateiname „${filename}“ kommt mehrfach vor.`);
    const file: BuchhaltungsbutlerFile = { filename, bytes: content, role };
    byName.set(filename, file);
    const match = /^(\d+)(?:_\d+)?\.(?:pdf|xml)$/i.exec(filename);
    if (match) {
      const bookingId = String(Number(match[1]));
      byBooking.set(bookingId, [...(byBooking.get(bookingId) ?? []), file]);
    }
  }
  for (const list of byBooking.values()) list.sort((a, b) => a.filename.localeCompare(b.filename, "de", { numeric: true }));
  return { byName, byGuid, byBooking };
}

/** Das Verzeichnis des DATEV-Belegtransfers (GUID zu Dateiname) liegt als document.xml neben den Belegen und ist kein Beleg. */
function isBediManifest(filename: string, content: Uint8Array): boolean {
  return filename.toLowerCase() === "document.xml" && new TextDecoder().decode(content.subarray(0, 600)).includes("xml.datev.de/bedi");
}

/**
 * Dateinamen je Beleg-GUID aus document.xml (DATEV-Belegtransfer, Schema document_v040.xsd): `<document guid="…">` mit je
 * einer `<extension xsi:type="File" name="…"/>` pro Datei. Der Buchungsstapel verweist darauf in „Beleglink“ mit
 * `BEDI "<guid>"`. Die Namen stehen hier in UTF-8, im Stapel in Windows-1252, das etwa den Halbgeviertstrich nicht kennt.
 */
function readBediManifest(content: Uint8Array): Map<string, string[]> {
  const xml = new TextDecoder().decode(content);
  // Je Abschnitt bis „</document>“ das letzte öffnende Tag. Tags nur bis zum nächsten „<“: Ein offenes Tag ließ den Ausdruck
  // sonst jedes Mal den Rest der Datei durchsuchen, und eine kleine präparierte document.xml hielt den Server minutenlang auf.
  const entries = xml
    .split("</document>")
    .slice(0, -1)
    .flatMap((chunk) => {
      const open = [...chunk.matchAll(/<document\b([^<>]*)>/g)].at(-1);
      const guid = open && attribute(open[1]!, "guid")?.toLowerCase();
      if (!guid) return [];
      const names = [...chunk.slice(open.index + open[0].length).matchAll(/<extension\b([^<>]*)>/g)].flatMap(([, a]) => attribute(a!, "name") ?? []);
      return [[guid, names.map((name) => name.normalize("NFC"))] as const];
    });
  return new Map(entries);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function attribute(attributes: string, name: string): string | null {
  const value = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  if (!value) return null;
  return (value[1] ?? value[2]!).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (entity, code: string) => {
    if (code[0] !== "#") return ENTITIES[code] ?? entity;
    const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    // Außerhalb von Unicode bleibt die Referenz stehen; die Datei findet sich dann nicht
    return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}

/**
 * Der Export als einzelne Dateien oder in einer .zip, wie BuchhaltungsButler sie liefert: Buchungsstapel und daneben die
 * Belege als Ordner „Belege“ oder als innere Belege.zip, beides auch unter einem Ordner um alles. Mit `ohneBelege` darf der
 * Stapel allein kommen: Zum Buchen genügt er, zum Archivieren der Belege nicht.
 */
export function readExportFiles(
  parts: ExportPart[],
  budget: EntpackBudget = entpackBudget(parts.reduce((sum, part) => sum + part.bytes.length, 0)),
  ohneBelege = false,
): ExportFiles {
  const files: ExportPart[] = [];
  // Belege je Ordner „Belege“, nach dem Pfad des Ordners
  const folders = new Map<string, Record<string, Uint8Array>>();
  for (const part of parts) {
    if (!isExportZip(part)) {
      files.push(part);
      continue;
    }
    for (const [name, bytes] of Object.entries(unzip(part.bytes, part.name, budget))) {
      if (isMetadata(name)) continue;
      const folder = /^(?:[^/]+\/)?belege\//i.exec(name)?.[0];
      if (folder) {
        const key = `${part.name}: ${folder}`;
        const entries = folders.get(key) ?? {};
        entries[name] = bytes;
        folders.set(key, entries);
      } else if (/\.(pdf|xml)$/i.test(name)) {
        throw new BuchhaltungsbutlerError(`${part.name}: „${name}“ liegt außerhalb des Ordners „Belege“.`);
      } else if (!name.endsWith("/")) {
        files.push({ name, bytes });
      }
    }
  }
  // Auch mit Jahr im Namen (EXTF_Buchungsstapel_2025.csv), wenn ein Stapel je Jahr aufgeteilt wurde
  const datev = uniqueFile(files, isStackName, "EXTF-Buchungsstapel")!;
  const bb = uniqueFile(files, (name) => name.startsWith("bb_") && name.endsWith(".csv"), "BB Standardexport", true);
  const zips = files.filter((file) => isReceiptZip(file.name));
  const receipts = [...folders.values(), ...zips.map((zip) => zip.bytes)];
  if (receipts.length > 1 || (receipts.length === 0 && !ohneBelege)) {
    const found = [...folders.keys(), ...zips.map((zip) => zip.name)];
    throw new BuchhaltungsbutlerError(
      `Belege: erwartet genau einen Ordner „Belege“ oder eine Belege.zip, gefunden ${found.length}${found.length > 0 ? ` (${found.join(", ")})` : ""}.`,
    );
  }
  const used = new Set([datev, bb, ...zips]);
  const ignored = files.filter((file) => !used.has(file)).map((file) => baseName(file.name));
  return { datev: datev.bytes, datevName: baseName(datev.name), bb: bb?.bytes ?? null, receipts: receipts[0] ?? null, ignored };
}

const isStackName = (name: string) => name.startsWith("extf_") && name.endsWith(".csv") && /_buchungsstapel(_|\.csv$)/.test(name);

const isReceiptZip = (name: string) => name.toLowerCase().endsWith("belege.zip");

/** Heißt eine .zip auf …belege.zip, entscheidet der Inhalt: Der ganze Export enthält eine CSV, die Belege nie. */
function isExportZip(part: ExportPart): boolean {
  if (!part.name.toLowerCase().endsWith(".zip")) return false;
  if (!isReceiptZip(part.name)) return true;
  const names: string[] = [];
  try {
    // Nur das Verzeichnis lesen, nichts entpacken
    unzipSync(part.bytes, {
      filter: ({ name }) => {
        names.push(name);
        return false;
      },
    });
  } catch {
    // Ein kaputtes ZIP meldet readReceiptFiles
  }
  return names.some((name) => !isMetadata(name) && /^(extf|bb)_.*\.csv$/i.test(baseName(name)));
}

/** Metadaten von macOS (__MACOSX/, ._Datei, .DS_Store) */
const isMetadata = (path: string) => path.split("/").includes("__MACOSX") || baseName(path).startsWith("._") || baseName(path) === ".DS_Store";

function uniqueFile(parts: ExportPart[], matches: (name: string) => boolean, label: string, optional = false): ExportPart | null {
  // Nach dem Dateinamen ohne Ordner, auch wenn die .zip einen Ordner enthält
  const found = parts.filter((part) => matches(baseName(part.name).toLowerCase()));
  if (optional && found.length === 0) return null;
  if (found.length !== 1) throw new BuchhaltungsbutlerError(`${label}: erwartet ${optional ? "höchstens" : "genau"} eine Datei, gefunden ${found.length}.`);
  return found[0]!;
}

function unzip(bytes: Uint8Array, name: string, budget?: EntpackBudget): Record<string, Uint8Array> {
  try {
    const entries: Record<string, Uint8Array> = {};
    for (const [path, content] of Object.entries(unzipBegrenzt(bytes, budget))) {
      const readable = utf8Name(path);
      if (Object.hasOwn(entries, readable)) throw new Error(`„${readable}“ steht zweimal darin`);
      entries[readable] = content;
    }
    return entries;
  } catch (error) {
    if (error instanceof EntpackGrenzeError) throw new BuchhaltungsbutlerError(`${name}: ${error.message}`);
    throw new BuchhaltungsbutlerError(`${name}: ZIP-Datei kann nicht gelesen werden (${error instanceof Error ? error.message : String(error)}).`);
  }
}

const baseName = (path: string) => path.split("/").pop() ?? path;

/**
 * macOS packt Namen in UTF-8, ohne es im ZIP zu vermerken; fflate liest sie dann als Latin-1 („Ã¼“ statt „ü“). Ergeben die
 * Zeichen als Bytes gültiges UTF-8, gilt das.
 */
function utf8Name(name: string): string {
  const codes = Array.from(name, (c) => c.codePointAt(0)!);
  if (codes.every((c) => c < 0x80) || codes.some((c) => c > 0xff)) return name;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(codes));
  } catch {
    return name;
  }
}
