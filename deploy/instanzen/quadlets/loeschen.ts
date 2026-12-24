/**
 * export und loeschen mit Quadlets. Der Export läuft in einem eigenen Container mit denselben Einstellungen, Secrets und
 * Volumes wie die App; geprüft und nachgewiesen wird er wie bei Compose (vollexport.ts).
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Instanz } from "../instanzen.ts";
import { abbrechen, type Kontext } from "../kontext.ts";
import { netzFuer, proxyDir } from "../proxy.ts";
import { NACHWEIS } from "../sperren.ts";
import { statusAus } from "../status.ts";
import { exportPruefen, exportZiel, nachweis, pruefen } from "../vollexport.ts";
import { BACKUP_ENV, containerDatei, einheit, ENV, instanzMit, OHNE_FINTS, quadletDir, timerDatei } from "./ablage.ts";
import { pruefeImage } from "./betrieb.ts";
import { namen, podman, systemctl, unitsEinlesen } from "./podman.ts";
import { proxyEntfernen } from "./proxy.ts";
import { appStatus } from "./zustand.ts";

const DATEIEN = new Set([ENV, BACKUP_ENV, OHNE_FINTS, NACHWEIS]);
/** Ohne haben-<name>-backups und dessen Zustand: Das Backup bleibt, wie bei Compose */
const DATEN = ["db", "belege", "backup-export", "eric", "eric-log"];
const EIGENE_VOLUMES = ["db", "belege", "eric", "eric-log", "backups"];

/** Läuft die App mit den Dateien, die jetzt auf der Platte stehen, und mit der Datenbank und den Belegen dieser Instanz? */
async function pruefeQuellen(k: Kontext, name: string): Promise<string[]> {
  await pruefeImage(k, name);
  const [app, db] = [einheit(name, "app"), einheit(name, "db")];
  const stand = await systemctl(k, ["show", `${app}.service`, `${db}.service`, "--property=ActiveState,NeedDaemonReload"]);
  if (stand.code !== 0 || (stand.stdout.match(/^ActiveState=active$/gm) ?? []).length !== 2) abbrechen(`${name}: App und Datenbank müssen laufen.`);
  if (/^NeedDaemonReload=yes$/m.test(stand.stdout))
    abbrechen(`${name}: Die Units sind geändert, aber nicht eingelesen. Erst: systemctl --user daemon-reload und ${app} neu starten.`);
  const format = "{{.Id}}{{range .Mounts}} {{.Name}}:{{.Destination}}{{end}}";
  const r = await podman(k, ["container", "inspect", "--format", format, app, db]);
  const container = r.stdout.trim().split("\n");
  const mounts = container.map((z) => z.split(" "));
  if (r.code !== 0 || !mounts[0]?.includes(`${einheit(name, "belege")}:/var/lib/haben/belege`) || !mounts[1]?.includes(`${db}:/var/lib/postgresql/data`))
    abbrechen(`${name}: Die Volumes für Datenbank und Belege gehören nicht eindeutig zur Instanz.`);
  const url = URL.parse((await podman(k, ["exec", app, "printenv", "DATABASE_URL"])).stdout.trim());
  if (url?.hostname !== db || url.pathname !== "/haben" || url.search) abbrechen(`${name}: Der Export braucht die Datenbank dieser Instanz (${db}).`);
  return container;
}

/** Fingerabdruck der gesperrten Instanz: dieselben Container, Units und Einstellungen; null, wenn sie nicht gesperrt ist */
async function stand(k: Kontext, i: Instanz): Promise<string | null> {
  const container = await pruefeQuellen(k, i.name);
  if (statusAus(await appStatus(k, i.name))?.readonly !== true) return null;
  const dateien = [containerDatei(k, i.name, "app"), containerDatei(k, i.name, "db"), join(i.dir, ENV)];
  const inhalte = await Promise.all(dateien.map((d) => readFile(d, "utf8")));
  return createHash("sha256")
    .update(JSON.stringify([await realpath(i.dir), container, inhalte]))
    .digest("hex");
}

/** Argumente für podman run aus der Unit der App, damit der Export dieselben Schlüssel und Belege sieht */
export function laufArgumente(unit: string, name: string): string[] {
  const zeilen = unit.split("\n").flatMap((z) => {
    const m = /^(Volume|Secret|EnvironmentFile|Environment)=(.+)$/.exec(z);
    return m?.[1] && m[2] ? [[m[1], m[2]] as const] : [];
  });
  const option = { Volume: "-v", Secret: "--secret", EnvironmentFile: "--env-file", Environment: "-e" } as Record<string, string>;
  // Volume=haben-firma1-belege.volume meint die Unit, das Volume heißt ohne die Endung
  const wert = (art: string, w: string) => (art === "Volume" ? w.replace(/^([\w-]+)\.volume:/, "$1:") : w);
  return ["--network", `haben-${name}`, ...zeilen.flatMap(([art, w]) => [option[art] ?? "", wert(art, w)])];
}

export async function exportieren(k: Kontext, angaben: string[]): Promise<void> {
  const [name, pfad] = angaben;
  if (angaben.length !== 2 || !name || !pfad) abbrechen("Aufruf: export <name> <verzeichnis>");
  const i = await instanzMit(k, name);
  const ziel = await exportZiel(i, pfad);
  const vorher = await stand(k, i);
  await mkdir(ziel, { mode: 0o700, recursive: true });
  if (!(await lstat(ziel)).isDirectory() || (await readdir(ziel)).length) abbrechen("Nimm ein leeres Exportverzeichnis ohne Verlinkung.");
  const merker = join(i.dir, NACHWEIS);
  await rm(merker, { force: true });
  const unit = await readFile(containerDatei(k, name, "app"), "utf8");
  const image = /^Image=(\S+)$/m.exec(unit)?.[1] ?? "";
  // Benutzer 1000 im Container ist auf dem Host eine andere ID: für den Lauf übergeben, danach zurückholen
  if ((await podman(k, ["unshare", "chown", "1000:1000", ziel])).code !== 0) abbrechen(`${ziel} ließ sich nicht an den Benutzer im Container übergeben.`);
  const r = await podman(k, ["run", "--rm", ...laufArgumente(unit, name), "-v", `${ziel}:/export:Z`, "--entrypoint", "haben", image, "export", "/export"], {
    sichtbar: true,
  });
  const zurueck = await podman(k, ["unshare", "chown", "-R", "0:0", ziel]);
  if (r.code !== 0) abbrechen(`${name}: Vollexport fehlgeschlagen. Prüfe, ob das Image haben export unterstützt.`);
  if (zurueck.code !== 0) abbrechen(`Die Archive gehören noch dem Benutzer im Container: podman unshare chown -R 0:0 ${ziel}`);
  const summen = await pruefen(k, ziel);
  if (vorher === null) k.fehler(`${name}: Zum Löschen musst du die Instanz erst sperren und dann erneut exportieren.`);
  else {
    if (vorher !== (await stand(k, i))) abbrechen(`${name}: Die Instanz hat sich beim Export geändert. Exportiere erneut.`);
    await writeFile(merker, nachweis(ziel, vorher, summen), { flag: "wx", mode: 0o600 });
  }
  k.aus(`${name}: Alle Jahresarchive in ${ziel} geprüft.`);
}

export async function loeschen(k: Kontext, angaben: string[], bestaetigt: boolean): Promise<void> {
  const [name] = angaben;
  if (!bestaetigt || angaben.length !== 1 || !name) abbrechen("Aufruf: loeschen <name> --ja. Nur nach einem geprüften Vollexport.");
  const i = await instanzMit(k, name);
  const dateien = await readdir(i.dir, { withFileTypes: true });
  if (dateien.some((d) => !d.isFile() || !DATEIEN.has(d.name)))
    abbrechen(`${name}: Weitere Dateien oder Verzeichnisse in ${i.dir}. Sichere sie zuerst an einem anderen Ort.`);
  await exportPruefen(k, i, stand);

  const timer = `${einheit(name, "backup")}.timer`;
  const dienste = ["app", "backup", "db"].map((d) => einheit(name, d));
  if ((await systemctl(k, ["disable", "--now", timer])).code !== 0 || (await systemctl(k, ["stop", ...dienste])).code !== 0)
    abbrechen(`${name}: Die Dienste ließen sich nicht stoppen. Daten und Dateien bleiben.`);
  const volumes = await namen(k, "volume");
  const daten = DATEN.map((v) => einheit(name, v)).filter((v) => volumes.has(v));
  if ((await podman(k, ["volume", "rm", ...daten])).code !== 0)
    abbrechen(`${name}: Nicht alle Datenvolumes entfernt. Prüfe podman volume ls. Verzeichnis und Units bleiben.`);

  await systemctl(k, ["stop", `haben-${name}-network`, ...EIGENE_VOLUMES.map((v) => `${einheit(name, v)}-volume`)]);
  const units = [...dienste.map((d) => `${d}.container`), ...EIGENE_VOLUMES.map((v) => `${einheit(name, v)}.volume`), `haben-${name}.network`];
  for (const unit of units) await rm(join(quadletDir(k), unit), { force: true });
  await rm(timerDatei(k, name), { force: true });
  await unitsEinlesen(k);
  // Ein mit Fehlercode beendeter Dienst stünde sonst weiter in systemctl --failed
  await systemctl(k, ["reset-failed", ...dienste]);
  await podman(k, ["network", "rm", `haben-${name}`]);
  // Das Backup bleibt und lässt sich nur mit seinem Passwort öffnen
  const secrets = ["db-password", "database-url", "migration-database-url", "auth-secret", "encryption-key", "oidc-client-secret"].map((s) => einheit(name, s));
  const vorhanden = await namen(k, "secret");
  await podman(k, ["secret", "rm", ...secrets.filter((s) => vorhanden.has(s))]);
  // Kein rekursives Löschen: Auch währenddessen hinzugekommene Dateien bleiben erhalten
  for (const datei of dateien) await rm(join(i.dir, datei.name));
  await rmdir(i.dir);
  k.aus(`${name}: Instanz gelöscht. Export, Backup und das Secret ${einheit(name, "restic-password")} bleiben erhalten.`);
  if (!existsSync(join(proxyDir(k), "sites", `${name}.caddy`))) k.aus(`Dein eigener Proxy nennt noch ${netzFuer(name)}: dort Block und Netz entfernen.`);
  await proxyEntfernen(k, name).catch((error: Error) =>
    abbrechen(`${name}: Die Instanz ist gelöscht, ihr Netz zum Caddy noch nicht aufgeräumt. ${error.message}`),
  );
}
