// Die Vorlagen für einzelne Plattformen (#414) beschreiben denselben Stack wie deploy/compose.yml. Kommt dort eine
// Umgebungsvariable der App oder des Backups hinzu oder fällt weg, muss jede Vorlage sie übernehmen oder hier bewusst
// auslassen.
import { type ComposeVolume, volumeZiele } from "./volume-ziele.ts";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

type ComposeService = { image?: string; environment?: Record<string, unknown> | string[]; volumes?: ComposeVolume[]; entrypoint?: string[] };
type Compose = { services: Record<string, ComposeService> };
/** Was die Tests von einem Container brauchen, gleich ob aus Compose oder einer Unraid-Vorlage */
type Dienst = { image: string; variablen: string[]; ziele: string[]; entrypoint: string };

const root = join(import.meta.dirname, "../..");
const text = (path: string) => readFileSync(join(root, path), "utf8");

// Liste („NAME=wert“ oder nur „NAME“) oder Objekt; Variablen, die Coolify selbst auswertet (SERVICE_URL_APP_3000), zählen nicht
const namen = (environment: ComposeService["environment"]) =>
  (Array.isArray(environment) ? environment.map((e) => e.split("=")[0]!) : Object.keys(environment ?? {})).filter((name) => !name.startsWith("SERVICE_"));
const ausCompose = (service: ComposeService): Dienst => ({
  image: service.image ?? "",
  variablen: namen(service.environment),
  ziele: volumeZiele(service.volumes),
  entrypoint: (service.entrypoint ?? []).join("\n"),
});
const compose = (path: string) => {
  const { services } = Bun.YAML.parse(text(path)) as Compose;
  return { app: ausCompose(services.app!), db: ausCompose(services.db!), backup: ausCompose(services.backup!) };
};

// Unraid (dockerMan): je Container eine XML-Datei mit <Repository> und <Config Type="Variable|Path" Target="…">
const unraidVorlage = (path: string): Dienst => {
  const xml = text(path);
  const configs = [...xml.matchAll(/<Config ([^>]*?)\/?>/g)].map((m) => ({
    type: m[1]!.match(/Type="([^"]*)"/)?.[1],
    target: m[1]!.match(/Target="([^"]*)"/)?.[1] ?? "",
  }));
  return {
    image: xml.match(/<Repository>([^<]*)<\/Repository>/)?.[1] ?? "",
    variablen: configs.filter((c) => c.type === "Variable").map((c) => c.target),
    ziele: configs.filter((c) => c.type === "Path").map((c) => c.target),
    entrypoint: "",
  };
};
const unraid = () => ({
  app: unraidVorlage("deploy/unraid/haben.xml"),
  db: unraidVorlage("deploy/unraid/haben-db.xml"),
  backup: unraidVorlage("deploy/unraid/haben-backup.xml"),
});

const haupt = compose("deploy/compose.yml");

test("reicht FILE_CHECK_TIME aus der .env an die App weiter und lässt die Uhrzeit ohne Angabe offen (#2834)", () => {
  const { services } = Bun.YAML.parse(text("deploy/compose.yml")) as Compose;
  expect(services.app?.environment).toMatchObject({ FILE_CHECK_TIME: `\${FILE_CHECK_TIME:-}` });
  expect(text("deploy/compose.env.example").split("\n")).toContain("FILE_CHECK_TIME=");
});

// SSO in einer Compose-Datei nachzutragen, die man im Feld einer Oberfläche bearbeitet, ist fehleranfällig; in den
// Unraid-Vorlagen stehen dafür eigene Felder
const sso = [
  "OIDC_ONLY",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "OIDC_SCOPES",
  "OIDC_DISPLAY_NAME",
  "OIDC_GROUPS_CLAIM",
  "OIDC_GROUP_INHABER",
  "OIDC_GROUP_STEUERBERATUNG",
  "OIDC_GROUP_VERTRIEB",
  // Das Firmenportal (#504) gibt es nur mit SSO
  "HABEN_FIRMENPORTAL_URL",
];
// Betreiber-Angaben (#949) gibt es für Instanzen, die jemand für andere betreibt: auf Compose und Coolify, nicht auf dem
// eigenen NAS (Synology, TrueNAS) oder Unraid; wer sie dort braucht, ergänzt sie nach docs/installation-konfiguration.md
const betreiber = [
  "HABEN_READONLY",
  "HABEN_READONLY_HINWEIS",
  "HABEN_NUR_OEFFENTLICHE_ZIELE",
  "HABEN_BETREIBER_DIR",
  "HABEN_BETREIBER_NAME",
  "HABEN_BETREIBER_SUPPORT_URL",
  "HABEN_BETREIBER_IMPRESSUM_URL",
  "HABEN_BETREIBER_DATENSCHUTZ_URL",
  "HABEN_SYSTEM_MAIL_FROM",
  "HABEN_SYSTEM_SMTP_URL",
  "HABEN_SYSTEM_SMTP_URL_FILE",
];
// Der feste Einrichtungscode (#3207) kommt auf Compose und Coolify über die .env; auf den NAS-Vorlagen und Unraid gilt
// weiter der Code aus dem Log, wer einen festen braucht, ergänzt ihn nach docs/installation-konfiguration.md
const einrichtungscode = ["HABEN_SETUP_CODE"];
// Nur wo Port 3000 im Netz erreichbar ist, muss die Adresse des Proxys genannt sein; in deploy/compose.yml steht Caddy davor
const offenerPort = ["HABEN_TRUSTED_PROXIES"];
// ERiC von Hand oder emuliert braucht eine Shell, der Kontoabruf eine eingehängte Schlüsseldatei, der Rest wird selten
// gebraucht; wer das braucht, ergänzt es nach docs/installation-konfiguration.md
const ohneShell = [
  "ERIC_HOME",
  "ERIC_SHA256",
  "ERIC_WORKER_COMMAND",
  "EXTRACTION_PROVIDER",
  "EXTRACTION_TIMEOUT_SECONDS",
  "EXTRACTION_MAX_PAGES",
  "EXTRACTION_INPUT",
  "EXTRACTION_EXTRA_BODY",
  "LAYOUTS_MAX_COUNT",
  "LAYOUTS_MAX_MB",
  "LAYOUTS_PACKAGES_URL",
  "ENABLE_BANKING_APP_ID",
  "ENABLE_BANKING_KEY_FILE",
];
// Belegdateien verschlüsseln (#3434): Das Umstellen des Bestands (haben dateien-umstellen bei angehaltener App) ist für
// Compose und die Quadlets beschrieben, nicht für die Oberflächen der Plattformen. Bis dahin fehlt der Schlüssel dort bei
// App und Backup; wer ihn setzt, braucht ihn bei beiden
const belegschluessel = ["STORAGE_ENCRYPTION_KEY"];
// Auf dem NAS und unter Unraid wird der Zugang am Postfach in Haben eingerichtet. Coolify erhält die Passwörter direkt.
const mailDateien = ["HABEN_MAIL_SMTP_PASSWORD_FILE", "HABEN_MAIL_IMAP_PASSWORD_FILE"];
const mail = [
  "HABEN_MAIL_SMTP_HOST",
  "HABEN_MAIL_SMTP_PORT",
  "HABEN_MAIL_SMTP_SECURE",
  "HABEN_MAIL_SMTP_USER",
  "HABEN_MAIL_SMTP_PASSWORD",
  "HABEN_MAIL_FROM",
  "HABEN_MAIL_IMAP_HOST",
  "HABEN_MAIL_IMAP_PORT",
  "HABEN_MAIL_IMAP_SECURE",
  "HABEN_MAIL_IMAP_USER",
  "HABEN_MAIL_IMAP_PASSWORD",
  "HABEN_MAIL_IMAP_FOLDER",
  ...mailDateien,
];

const vorlagen = [
  {
    name: "deploy/synology/compose.yml",
    dienste: compose("deploy/synology/compose.yml"),
    // Setzt der Einstiegspunkt der App aus den erzeugten Schlüsseln
    ausSchluesseln: ["DATABASE_URL", "BETTER_AUTH_SECRET", "HABEN_ENCRYPTION_KEY"],
    ausgelassen: [...sso, ...betreiber, ...einrichtungscode, ...ohneShell, ...belegschluessel, ...mail],
    // Backup und Restore lesen diese Geheimnisse aus Dateien im Volume schluessel
    backupAlsDatei: { PGPASSWORD: "PGPASSFILE", RESTIC_PASSWORD: "RESTIC_PASSWORD_FILE" } as Record<string, string>,
  },
  {
    name: "deploy/truenas/compose.yml",
    dienste: compose("deploy/truenas/compose.yml"),
    // Wie die Synology-Vorlage
    ausSchluesseln: ["DATABASE_URL", "BETTER_AUTH_SECRET", "HABEN_ENCRYPTION_KEY"],
    ausgelassen: [...sso, ...betreiber, ...einrichtungscode, ...ohneShell, ...belegschluessel, ...mail],
    backupAlsDatei: { PGPASSWORD: "PGPASSFILE", RESTIC_PASSWORD: "RESTIC_PASSWORD_FILE" } as Record<string, string>,
  },
  {
    name: "deploy/coolify/compose.yml",
    dienste: compose("deploy/coolify/compose.yml"),
    ausSchluesseln: [],
    // Ohne Datei zum Einhängen und ohne x86_64-Laufzeit auf dem Server
    ausgelassen: [
      "ERIC_HOME",
      "ERIC_WORKER_COMMAND",
      "ENABLE_BANKING_APP_ID",
      "ENABLE_BANKING_KEY_FILE",
      "HABEN_SYSTEM_SMTP_URL_FILE",
      ...belegschluessel,
      ...mailDateien,
    ],
    backupAlsDatei: {} as Record<string, string>,
  },
  {
    name: "deploy/unraid/*.xml",
    dienste: unraid(),
    ausSchluesseln: [],
    ausgelassen: [...betreiber, ...einrichtungscode, ...ohneShell, ...belegschluessel, ...mail],
    backupAlsDatei: {} as Record<string, string>,
  },
];

test.each(["deploy/truenas/compose.yml", "deploy/unraid/*.xml"])("%s fragt nach der Adresse des Proxys, weil Port 3000 im Netz erreichbar ist", (name) => {
  expect(vorlagen.find((v) => v.name === name)?.dienste.app.variablen).toContain("HABEN_TRUSTED_PROXIES");
});

describe.each(vorlagen)("$name", ({ dienste, ausSchluesseln, ausgelassen, backupAlsDatei }) => {
  const bekannt = [...dienste.app.variablen, ...ausSchluesseln, ...ausgelassen];

  test("übernimmt jede Umgebungsvariable der App aus deploy/compose.yml oder lässt sie bewusst aus", () => {
    expect(haupt.app.variablen.filter((name) => !bekannt.includes(name))).toEqual([]);
  });

  test("nennt keine Variable der App, die es in deploy/compose.yml nicht gibt", () => {
    expect(bekannt.filter((name) => !haupt.app.variablen.includes(name) && !offenerPort.includes(name))).toEqual([]);
  });

  // Ein zweites System als Repository (docs/installation-backup-ziel.md) braucht etwa für S3
  // AWS_ACCESS_KEY_ID und AWS_SECRET_ACCESS_KEY; fehlen sie in der Vorlage, schlägt das Backup dorthin fehl
  test("übernimmt jede Umgebungsvariable des Backups aus deploy/compose.yml", () => {
    const fehlend = haupt.backup.variablen
      .filter((name) => !belegschluessel.includes(name))
      .filter((name) => !dienste.backup.variablen.includes(backupAlsDatei[name] ?? name));
    expect(fehlend).toEqual([]);
  });

  test("setzt die Variablen aus den Schlüsseln im Einstiegspunkt der App", () => {
    for (const name of ausSchluesseln) expect(dienste.app.entrypoint).toContain(`export ${name}=`);
  });

  test("nutzt dieselben Images und hängt dieselben Verzeichnisse der App ein", () => {
    for (const name of ["db", "app", "backup"] as const) expect(dienste[name].image).toBe(haupt[name].image);
    const ziele = (dienst: Dienst) => dienst.ziele.filter((ziel) => ziel.startsWith("/var/lib/haben")).sort();
    expect(ziele(dienste.app)).toEqual(ziele(haupt.app));
  });
});

describe.each(["deploy/synology/compose.yml", "deploy/truenas/compose.yml"])("%s – Datenbankzugänge", (datei) => {
  const vorlage = (Bun.YAML.parse(text(datei)) as Compose).services;

  test("gibt schluessel und app dieselben Datenbankadressen, ab Werk leer", () => {
    for (const dienst of [vorlage.schluessel!, vorlage.app!]) expect(dienst.environment).toMatchObject({ DATABASE_URL: "", MIGRATION_DATABASE_URL: "" });
  });

  test.each([
    { fall: "ohne getrennte Zugänge liest die App", adresse: "", besitzer: "1000:1000" },
    { fall: "mit getrennten Zugängen liest nur root", adresse: "postgres://haben_app:test@db:5432/haben", besitzer: "0:0" },
  ])("$fall das Passwort des Eigentümers", ({ adresse, besitzer }) => {
    const ordner = mkdtempSync(join(tmpdir(), "haben-schluessel-"));
    writeFileSync(join(ordner, "db-passwort"), "test-db-passwort");
    // chown braucht root; hier zählt nur, wem jede Datei zuletzt gehört
    writeFileSync(join(ordner, "chown"), '#!/bin/sh\nbesitzer=$1\nshift\nfor name in "$@"; do echo "$name $besitzer" >> besitzer.log; done\n', { mode: 0o700 });
    const skript = (vorlage.schluessel!.entrypoint?.[2] ?? "").replaceAll("$$", "$").replaceAll("/run/haben", ordner);
    const lauf = spawnSync("bash", ["-c", skript], {
      env: { ...process.env, DATABASE_URL: adresse, PATH: `${ordner}:${process.env.PATH}` },
      encoding: "utf8",
      timeout: 5_000,
    });
    expect(lauf.stderr).toBe("");
    expect(lauf.status).toBe(0);
    const zeilen = readFileSync(join(ordner, "besitzer.log"), "utf8").trimEnd().split("\n");
    expect(Object.fromEntries(zeilen.map((zeile) => zeile.split(" ")))).toEqual({
      "db-passwort": besitzer,
      "auth-secret": "1000:1000",
      "encryption-key": "1000:1000",
      "backup-passwort": "1000:1000",
    });
    expect(statSync(join(ordner, "db-passwort")).mode & 0o777).toBe(0o400);
  });

  test.each([
    { fall: "ohne getrennte Zugänge", adresse: "", migration: "", erwartet: "postgres://haben:test-db-passwort@db:5432/haben" },
    {
      fall: "mit getrennten Zugängen",
      adresse: "postgres://haben_app:test-app-passwort@db:5432/haben",
      migration: "postgres://haben:test-db-passwort@db:5432/haben",
      erwartet: "postgres://haben_app:test-app-passwort@db:5432/haben",
    },
  ])("übergibt die Datenbankzugänge $fall an haben-entrypoint", ({ adresse, migration, erwartet }) => {
    const ordner = mkdtempSync(join(tmpdir(), "haben-vorlage-"));
    try {
      writeFileSync(join(ordner, "db-passwort"), "test-db-passwort");
      writeFileSync(join(ordner, "auth-secret"), "test-auth-secret");
      writeFileSync(join(ordner, "encryption-key"), "test-encryption-key");
      writeFileSync(
        join(ordner, "haben-entrypoint"),
        '#!/bin/sh\nprintf "%s\\n" "$DATABASE_URL" "$MIGRATION_DATABASE_URL" "$BETTER_AUTH_SECRET" "$HABEN_ENCRYPTION_KEY"\n',
        { mode: 0o700 },
      );
      // Compose löst $$ zu $ auf; nur der Schlüsselpfad zeigt hier auf künstliche Dateien.
      const skript = (vorlage.app!.entrypoint?.[2] ?? "").replaceAll("$$", "$").replaceAll("/run/haben", ordner);
      const lauf = spawnSync("sh", ["-c", skript], {
        env: { ...process.env, DATABASE_URL: adresse, MIGRATION_DATABASE_URL: migration, PATH: `${ordner}:${process.env.PATH}` },
        encoding: "utf8",
        timeout: 5_000,
      });
      expect(lauf.error).toBeUndefined();
      expect(lauf.status).toBe(0);
      expect(lauf.stderr).toBe("");
      expect(lauf.stdout.trimEnd().split("\n")).toEqual([erwartet, migration, "test-auth-secret", "test-encryption-key"]);
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});

describe("deploy/compose.yml – S3-Region", () => {
  // Ohne diese Zeile käme die Region aus der .env nie an; restic signierte bei Cloudflare R2 still mit us-east-1
  test("reicht AWS_DEFAULT_REGION an backup und restore durch", () => {
    const { services } = Bun.YAML.parse(text("deploy/compose.yml")) as { services: Record<string, { environment?: Record<string, string> }> };
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Variable für Compose, kein Template-String
    const erwartet = "${AWS_DEFAULT_REGION:-}";
    expect(services.backup!.environment?.AWS_DEFAULT_REGION).toBe(erwartet);
    expect(services.restore!.environment?.AWS_DEFAULT_REGION).toBe(erwartet);
  });
});
