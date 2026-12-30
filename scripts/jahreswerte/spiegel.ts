/*
 * Spiegel von gesetze-im-internet.de (#2338): Die Seite verwirft Verbindungen von GitHub-Runnern (#2329). Ein Job
 * außerhalb von GitHub (docs/entwicklung-jahreswerte.md, „Jahreswerte“; Skript in Speicherstadt/haben-normen) ruft die Seiten der
 * Normen aus `normen.json` auf `main` und der Sozialversicherungsrechengrößen des laufenden und nächsten Jahres täglich
 * ab und legt sie in Speicherstadt/haben-normen ab, das der Workflow auscheckt:
 *
 *   stand.json                                   { version: 1, abgerufen: ISO-Zeit, seiten: { <url>: Seite } }
 *   www.gesetze-im-internet.de/ustg_1980/__13b.html   die Bytes der Antwort, unverändert ("/" am Ende: index.html)
 *
 * Mit `--spiegel <ordner>` beantwortet `ausSpiegel` Abrufe dieses Hosts aus dem Ordner statt aus dem Netz. Alles, was der
 * Spiegel nicht sauber liefert, ist ein Netzwerkfehler und zählt wie eine unerreichbare Seite (unerreichbar.ts): ein
 * fehlendes oder kaputtes stand.json, ein Stand älter als drei Tage, eine fehlende URL, eine Seite, die beim Abruf nicht
 * antwortete, ein Eintrag ohne Status, eine fehlende Datei und ein Pfad außerhalb des Spiegels, auch über einen Symlink.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import type { Holen } from "./abruf.ts";

export const SPIEGEL_HOST = "www.gesetze-im-internet.de";
const HOECHSTALTER_MS = 3 * 24 * 60 * 60_000;

interface Seite {
  status?: number;
  content_type?: string;
  location?: string;
  /** Pfad im Spiegel, nur bei 200 */
  datei?: string;
  /** Grund, wenn die Seite beim Abruf nicht antwortete */
  fehler?: string;
}

interface Stand {
  abgerufen: number;
  seiten: Record<string, Seite>;
}

function leseStand(inhalt: Uint8Array | null): Stand | null {
  if (inhalt === null) return null;
  try {
    const stand = JSON.parse(new TextDecoder().decode(inhalt)) as { version?: unknown; abgerufen?: unknown; seiten?: unknown };
    const abgerufen = typeof stand.abgerufen === "string" ? Date.parse(stand.abgerufen) : Number.NaN;
    if (stand.version !== 1 || Number.isNaN(abgerufen) || typeof stand.seiten !== "object" || stand.seiten === null) return null;
    return { abgerufen, seiten: stand.seiten as Record<string, Seite> };
  } catch {
    return null;
  }
}

/** Nur Pfade unter dem Host, damit ein Eintrag in stand.json keine Datei außerhalb des Spiegels lesen kann */
const imSpiegel = (datei: string) => datei.startsWith(`${SPIEGEL_HOST}/`) && !datei.split("/").includes("..");

/** Liest eine Datei des Spiegels (Pfad relativ zum Ordner) oder null; wirft, wenn sie aus dem Ordner herausführt */
export type Lesen = (pfad: string) => Uint8Array | null;

/**
 * Dateien aus dem Ordner des Spiegels. Ein Symlink, der hinausführt, wird abgelehnt: Im Schritt des Workflows steht
 * GITHUB_TOKEN in der Umgebung, und wer auf den Spiegel schreiben darf, soll keine Dateien daneben in ein Issue bringen.
 */
export const spiegelLeser =
  (ordner: string): Lesen =>
  (pfad) => {
    const datei = join(ordner, pfad);
    if (!existsSync(datei)) return null;
    if (!realpathSync(datei).startsWith(realpathSync(ordner) + sep)) throw new Error(`Pfad außerhalb des Spiegels: ${pfad}`);
    return readFileSync(datei);
  };

function oderNull(lesen: Lesen, pfad: string): Uint8Array | null {
  try {
    return lesen(pfad);
  } catch {
    return null;
  }
}

/** `holen`, das Seiten von gesetze-im-internet.de aus dem Spiegel liefert, alle anderen über `holen` */
export function ausSpiegel(lesen: Lesen, heute: Date, holen: Holen): Holen {
  const stand = leseStand(oderNull(lesen, "stand.json"));
  return async (url, init) => {
    if (new URL(url).hostname !== SPIEGEL_HOST) return holen(url, init);
    if (!stand) throw new Error("Spiegel ohne lesbares stand.json");
    if (heute.getTime() - stand.abgerufen > HOECHSTALTER_MS)
      throw new Error(`Spiegel vom ${new Date(stand.abgerufen).toISOString().slice(0, 10)} ist älter als drei Tage`);
    const seite = stand.seiten[url];
    if (!seite) throw new Error("nicht im Spiegel");
    if (seite.fehler) throw new Error(`beim Spiegeln nicht erreichbar: ${seite.fehler}`);
    if (typeof seite.status !== "number") throw new Error("Spiegel ohne Status");
    if (seite.datei !== undefined && !imSpiegel(seite.datei)) throw new Error(`Pfad außerhalb des Spiegels: ${seite.datei}`);
    const inhalt = seite.datei === undefined ? new Uint8Array() : lesen(seite.datei);
    if (inhalt === null) throw new Error(`${seite.datei} fehlt im Spiegel`);
    const kopf = new Headers();
    if (seite.content_type) kopf.set("content-type", seite.content_type);
    if (seite.location) kopf.set("location", seite.location);
    return new Response(new Uint8Array(inhalt), { status: seite.status, headers: kopf });
  };
}
