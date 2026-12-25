import { companyFilename } from "@haben/dokumente";
import { LISTEN_ZIP_GRENZE } from "../../../lib/listen-zip.ts";
import { today } from "../../today.ts";
import { csv, type CsvValue, money } from "./csv.ts";
import { type ArchiveFile, toReadableStream, zipArchive } from "./export-zip.ts";

/*
 * ZIP einer gefilterten Liste (#4059): die Dateien jedes Eintrags und eine CSV mit denselben Einträgen. Anders als das
 * Jahresarchiv geht sie meist an andere weiter, etwa an einen Kunden: lesbare Namen mit Umlauten, keine Prüfsummen.
 */

export interface ListenDatei {
  endung: string;
  inhalt: Uint8Array;
}

export interface ListenEintrag {
  nummer: string | null;
  /** YYYY-MM-DD */
  datum: string | null;
  name: string | null;
  /** Cent, in Euro wie in der Liste */
  net: number | undefined;
  tax: number | undefined;
  gross: number;
  /** Liest die Dateien erst beim Packen, damit immer nur die eines Eintrags im Speicher liegen; leer ohne Datei */
  dateien: () => Promise<ListenDatei[]>;
}

const KOPF = ["Nummer", "Datum", "Name", "Netto", "Steuer", "Brutto", "Datei"];

/**
 * Zusammengesetzte Umlaute (NFC), wie Windows sie erwartet und macOS sie auch liest; ohne Steuerzeichen und ohne
 * unsichtbare Zeichen, die etwa die Schreibrichtung umdrehen und so eine andere Endung vortäuschen
 */
const lesbar = (text: string) =>
  text
    .normalize("NFC")
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\p{C}/gu, "");

/** „2026-04-14_RE-2026-0034-Müller-GmbH“, ohne Endung; Zeichen für Pfade ersetzt und die Länge begrenzt companyFilename */
function dateistamm({ datum, nummer, name }: ListenEintrag): string {
  const vorn = [datum ?? "ohne-Datum", nummer].filter(Boolean).join("_");
  return companyFilename(lesbar(vorn), lesbar(name ?? ""), "pdf").slice(0, -".pdf".length);
}

/** Hängt -2, -3 … an, bis der Name frei ist. Groß und klein zählen gleich, wie unter Windows und macOS */
function freierStamm(vergeben: Set<string>, stamm: string, n = 1): string {
  const name = n === 1 ? stamm : `${stamm}-${n}`;
  if (vergeben.has(name.toLowerCase())) return freierStamm(vergeben, stamm, n + 1);
  vergeben.add(name.toLowerCase());
  return name;
}

/** Die Dateien eines Eintrags; null, wenn eine davon nicht lesbar ist: Der Download läuft dann schon, die CSV sagt es */
async function lies(eintrag: ListenEintrag): Promise<ListenDatei[] | null> {
  try {
    return await eintrag.dateien();
  } catch (error) {
    console.error("Liste als ZIP: Datei nicht lesbar", error);
    return null;
  }
}

async function* listenDateien(eintraege: readonly ListenEintrag[], csvName: string): AsyncGenerator<ArchiveFile> {
  const vergeben = new Set<string>();
  const zeilen: CsvValue[][] = [];
  for (const eintrag of eintraege) {
    const dateien = await lies(eintrag);
    const stamm = dateien?.length ? freierStamm(vergeben, dateistamm(eintrag)) : "";
    const benannt = (dateien ?? []).map((datei) => ({ ...datei, path: `${stamm}.${datei.endung}` }));
    for (const { path, inhalt, endung } of benannt) yield { path, content: inhalt, compress: endung === "xml" };
    const vermerk = dateien === null ? "Datei nicht lesbar" : benannt.map((datei) => datei.path).join(" | ") || "keine Datei";
    zeilen.push([eintrag.nummer, eintrag.datum, eintrag.name, money(eintrag.net), money(eintrag.tax), money(eintrag.gross), vermerk]);
  }
  yield { path: csvName, content: csv(KOPF, zeilen), compress: true };
}

export const listenZip = (eintraege: readonly ListenEintrag[], csvName: string, now: Date): AsyncGenerator<Uint8Array> =>
  zipArchive(listenDateien(eintraege, csvName), now, { pruefsummen: false });

/** Der Download oder der Satz, warum es keinen gibt */
export type ListenZip = { fehler: string } | { strom: ReadableStream<Uint8Array>; filename: string };

/** Prüft die Grenze, bevor etwas gelesen wird: Ein stiller Teil der Liste fiele erst beim Empfänger auf */
export function listeAlsZip(
  eintraege: readonly ListenEintrag[],
  { art, firma, now, grenze = LISTEN_ZIP_GRENZE }: { art: "Rechnungen" | "Belege"; firma: string; now: Date; grenze?: number | undefined },
): ListenZip {
  if (eintraege.length === 0) return { fehler: `Zu diesem Filter gibt es keine ${art} zum Herunterladen.` };
  if (eintraege.length > grenze) {
    return { fehler: `Eine ZIP fasst höchstens ${grenze} ${art}, der Filter zeigt ${eintraege.length}. Bitte verkleinere den Zeitraum.` };
  }
  return {
    strom: toReadableStream(listenZip(eintraege, `${art.toLowerCase()}.csv`, now)),
    filename: companyFilename(`${art}-${today(now)}`, firma, "zip"),
  };
}
