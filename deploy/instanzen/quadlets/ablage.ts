/**
 * Wo eine Instanz mit Quadlets liegt: Einstellungen in <basis>/<name>/, Units im Verzeichnis des Quadlet-Generators
 * bzw. (der Timer) bei den Units des Benutzers, Schlüssel als Podman-Secrets. Alle Namen beginnen mit haben-<name>-.
 */
import { existsSync } from "node:fs";
import { chmod, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Instanz, instanzen } from "../instanzen.ts";
import { abbrechen, type Kontext } from "../kontext.ts";
import { rohWerte } from "./umgebungsdatei.ts";

/** Einstellungen der App; HABEN_INSTANZ darin ordnet das Verzeichnis diesem Werkzeug zu */
export const ENV = "haben.env";
export const BACKUP_ENV = "backup.env";
/** Leere Datei über der Registrierungsnummer für FinTS im Image (neu.ts, FINTS_PRODUKT_DATEI) */
export const OHNE_FINTS = "ohne-fints";

const DIENSTE = ["app", "db", "backup"] as const;
export type Dienst = (typeof DIENSTE)[number];

export const einheit = (name: string, dienst: string) => `haben-${name}-${dienst}`;

const konfiguration = (k: Kontext) => k.shell.XDG_CONFIG_HOME || join(k.shell.HOME || homedir(), ".config");
export const quadletDir = (k: Kontext) => join(konfiguration(k), "containers", "systemd");
export const timerDir = (k: Kontext) => join(konfiguration(k), "systemd", "user");
export const containerDatei = (k: Kontext, name: string, dienst: Dienst) => join(quadletDir(k), `${einheit(name, dienst)}.container`);
export const timerDatei = (k: Kontext, name: string) => join(timerDir(k), `${einheit(name, "backup")}.timer`);

/** Nach Namen sortiert, wie instanzen() für Compose */
export async function quadletInstanzen(basis: string): Promise<Instanz[]> {
  const eintraege = existsSync(basis) ? (await readdir(basis)).filter((n) => !n.startsWith(".")).sort() : [];
  const gefunden = await Promise.all(
    eintraege.map(async (name): Promise<Instanz[]> => {
      const dir = join(basis, name);
      if (!existsSync(join(dir, ENV))) return [];
      const env = rohWerte(await readFile(join(dir, ENV), "utf8"));
      return env.get("HABEN_INSTANZ") === name ? [{ name, dir, env }] : [];
    }),
  );
  return gefunden.flat();
}

/**
 * Compose oder Quadlets gilt für die ganze Basis: Ein gemeinsamer Caddy kann nicht zugleich in Netzen von Docker und
 * Podman hängen. undefined, solange es unter der Basis weder Instanz noch Caddy gibt.
 */
export async function betriebsart(basis: string): Promise<"compose" | "quadlets" | undefined> {
  const proxy = join(basis, "proxy");
  if ((await quadletInstanzen(basis)).length > 0) return "quadlets";
  // Vor dem Caddyfile: Neben Instanzen mit Compose kann in proxy/ auch ein eigener Caddy mit anderer Compose-Datei liegen
  if (existsSync(join(proxy, "compose.yml")) || (await instanzen(basis)).length > 0) return "compose";
  return existsSync(join(proxy, "Caddyfile")) ? "quadlets" : undefined;
}

export async function instanzMit(k: Kontext, name: string): Promise<Instanz> {
  const i = (await quadletInstanzen(k.basis)).find((i) => i.name === name);
  if (!i) abbrechen(`Keine Instanz unter der Basis: ${name} (siehe liste); nichts geändert.`);
  return i;
}

/** Ersetzt eine Datei mit rename: Bricht das Schreiben ab, bleibt die alte vollständig. chmod, weil sonst die umask gälte */
export async function dateiErsetzen(pfad: string, text: string, mode = 0o644): Promise<void> {
  await writeFile(`${pfad}.neu`, text, { mode });
  await chmod(`${pfad}.neu`, mode);
  await rename(`${pfad}.neu`, pfad);
}

/** Das Image aus dem Text einer .container-Datei */
export const imageAus = (text: string): string | undefined => /^Image=(\S+)$/m.exec(text)?.[1];

/** Die Images der drei Container; null, wenn eine Datei oder ihre Zeile Image= fehlt */
export async function bilder(k: Kontext, name: string): Promise<string[] | null> {
  const images = await Promise.all(
    DIENSTE.map(async (d) => {
      const datei = containerDatei(k, name, d);
      return existsSync(datei) ? imageAus(await readFile(datei, "utf8")) : undefined;
    }),
  );
  return images.every((i) => i !== undefined) ? images : null;
}

/** Setzt den Tag der drei Images auf `version`, Registry und Name bleiben; gibt zurück, was die Dateien wiederherstellt */
export async function versionEintragen(k: Kontext, name: string, version: string): Promise<() => Promise<void>> {
  const vorher = await Promise.all(
    DIENSTE.map(async (d) => {
      const pfad = containerDatei(k, name, d);
      return { pfad, text: await readFile(pfad, "utf8") };
    }),
  );
  for (const { pfad, text } of vorher) await dateiErsetzen(pfad, text.replace(/^(Image=\S*\/[\w.-]+)(:\S*)?$/m, `$1:${version}`));
  return async () => {
    for (const { pfad, text } of vorher) await dateiErsetzen(pfad, text);
  };
}
