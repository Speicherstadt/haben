// Die verschlüsselte Datenbank (#3450) gibt es für Compose (deploy/compose.db-sperre.yml) und als Drop-in für die Quadlets
// (#3905). Beide geben haben-db dieselben Rechte am Host; ohne sie bleibt die Datenbank ohne besondere Rechte.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

type Dienst = {
  environment: Record<string, string>;
  cap_add: string[];
  security_opt: string[];
  devices: string[];
  device_cgroup_rules: string[];
  healthcheck: { test: string[] };
};

const root = join(import.meta.dirname, "../..");
const text = (pfad: string) => readFileSync(join(root, "deploy", pfad), "utf8");
const compose = (Bun.YAML.parse(text("compose.db-sperre.yml")) as { services: { db: Dienst } }).services.db;

const zeilen = (pfad: string) =>
  text(pfad)
    .split("\n")
    .filter((zeile) => /^\w+=/.test(zeile));
const werte = (pfad: string, name: string) => zeilen(pfad).flatMap((zeile) => (zeile.startsWith(`${name}=`) ? [zeile.slice(name.length + 1)] : []));

const SPERRE = "quadlet/haben-db-sperre.conf";

test("haben-db darf im Testbetrieb einhängen und das Dateisystem vergrößern", () => {
  // Ohne SYS_RESOURCE scheitert das Entsperren, sobald das Volume gewachsen ist (fs/ext4/resize.c, ext4_resize_begin)
  expect(compose.cap_add).toEqual(["SYS_ADMIN", "SYS_RESOURCE"]);
});

test("das Drop-in gibt haben-db dieselben Rechte und Geräte wie die Compose-Datei", () => {
  const args = werte(SPERRE, "PodmanArgs");
  // Docker gibt MKNOD von selbst, Podman nicht
  expect(werte(SPERRE, "AddCapability").flatMap((wert) => wert.split(" "))).toEqual([...compose.cap_add, "MKNOD"]);
  expect(werte(SPERRE, "AddDevice")).toEqual(compose.devices.map((geraet) => geraet.split(":")[0]));
  expect(args.filter((arg) => arg.startsWith("--security-opt="))).toEqual(compose.security_opt.map((wert) => `--security-opt=${wert}`));
  // Die Nummer von device-mapper hängt vom Host ab; ohne sie startet der Container in beiden Fällen nicht
  const regeln = compose.device_cgroup_rules.map((regel) => regel.replace(/\$\{DB_DM_MAJOR[^}]*\}/, "DM_MAJOR"));
  expect(args.filter((arg) => arg.startsWith("--device-cgroup-rule="))).toEqual(regeln.map((regel) => `--device-cgroup-rule="${regel}"`));
  expect(args).toHaveLength(compose.security_opt.length + regeln.length);
});

test("das Drop-in schaltet die Sperre ein und liefert die Dateien für den TLS-Port als Secrets", () => {
  expect(werte(SPERRE, "Environment")).toEqual(Object.entries(compose.environment).map(([name, wert]) => `${name}=${wert}`));
  expect(werte(SPERRE, "HealthCmd")).toEqual(compose.healthcheck.test.slice(1));
  expect(werte(SPERRE, "Secret")).toEqual(
    [
      ["cert", "tls.crt"],
      ["key", "tls.key"],
      ["token", "token"],
    ].map(([name, datei]) => `haben-db-unlock-${name},type=mount,target=/run/haben-db/${datei},mode=0400`),
  );
});

test("das Drop-in schaltet SELinux ab und gibt haben-db sonst nichts", () => {
  expect(werte(SPERRE, "SecurityLabelDisable")).toEqual(["true"]);
  const namen = new Set(zeilen(SPERRE).map((zeile) => zeile.split("=")[0]));
  expect([...namen].sort()).toEqual(["AddCapability", "AddDevice", "Environment", "HealthCmd", "PodmanArgs", "Secret", "SecurityLabelDisable"]);
});

test("ohne das Drop-in hat haben-db keine besonderen Rechte", () => {
  const namen = zeilen("quadlet/haben-db.container").map((zeile) => zeile.split("=")[0]);
  for (const name of ["AddCapability", "AddDevice", "PodmanArgs", "SecurityLabelDisable"]) expect(namen).not.toContain(name);
  expect(text("quadlet/haben-db.container")).not.toContain("HABEN_DB_LOCK");
});
