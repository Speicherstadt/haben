import { type EntpackBudget, EntpackGrenzeError, unzipBegrenzt } from "../entpack-grenze.ts";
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
  receipts: Uint8Array;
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
export function readReceiptFiles(bytes: Uint8Array, budget?: EntpackBudget): ReceiptArchive {
  const byName = new Map<string, BuchhaltungsbutlerFile>();
  const byBooking = new Map<string, BuchhaltungsbutlerFile[]>();
  const byGuid = new Map<string, string[]>();
  for (const [path, content] of Object.entries(unzip(bytes, "Belege.zip", budget))) {
    if (path.endsWith("/") || path.split("/").includes("__MACOSX") || baseName(path).startsWith("._")) continue;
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

export function readExportFiles(parts: ExportPart[], budget?: EntpackBudget): ExportFiles {
  const files: ExportPart[] = [];
  for (const part of parts) {
    const lower = part.name.toLowerCase();
    if (lower.endsWith(".zip") && !lower.endsWith("belege.zip")) {
      for (const [name, bytes] of Object.entries(unzip(part.bytes, part.name, budget))) {
        // Ordnereinträge und Metadaten von macOS (__MACOSX/, ._Datei) sind keine Exportdateien
        if (name.endsWith("/") || name.split("/").includes("__MACOSX") || baseName(name).startsWith("._")) continue;
        files.push({ name, bytes });
      }
    } else {
      files.push(part);
    }
  }
  // Auch mit Jahr im Namen (EXTF_Buchungsstapel_2025.csv), wenn ein Stapel je Jahr aufgeteilt wurde
  const datev = uniqueFile(files, (name) => /^extf_(.*_)?buchungsstapel(_.*)?\.csv$/.test(name), "EXTF-Buchungsstapel")!;
  const bb = uniqueFile(files, (name) => name.startsWith("bb_") && name.endsWith(".csv"), "BB Standardexport", true);
  const receipts = uniqueFile(files, (name) => name.endsWith("belege.zip"), "Belege.zip")!;
  return { datev: datev.bytes, datevName: baseName(datev.name), bb: bb?.bytes ?? null, receipts: receipts.bytes };
}

function uniqueFile(parts: ExportPart[], matches: (name: string) => boolean, label: string, optional = false): ExportPart | null {
  // Nach dem Dateinamen ohne Ordner, auch wenn die .zip einen Ordner enthält
  const found = parts.filter((part) => matches(baseName(part.name).toLowerCase()));
  if (optional && found.length === 0) return null;
  if (found.length !== 1) throw new BuchhaltungsbutlerError(`${label}: erwartet ${optional ? "höchstens" : "genau"} eine Datei, gefunden ${found.length}.`);
  return found[0]!;
}

function unzip(bytes: Uint8Array, name: string, budget?: EntpackBudget): Record<string, Uint8Array> {
  try {
    return unzipBegrenzt(bytes, budget);
  } catch (error) {
    if (error instanceof EntpackGrenzeError) throw new BuchhaltungsbutlerError(`${name}: ${error.message}`);
    throw new BuchhaltungsbutlerError(`${name}: ZIP-Datei kann nicht gelesen werden (${error instanceof Error ? error.message : String(error)}).`);
  }
}

const baseName = (path: string) => path.split("/").pop() ?? path;
