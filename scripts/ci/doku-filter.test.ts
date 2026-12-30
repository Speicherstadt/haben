import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

type Aenderung = { schreiben?: Record<string, string>; loeschen?: string[]; verschieben?: [string, string][] };

const GIT_UMGEBUNG = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

// Liest den echten Block aus der Workflow-Datei, damit der Test nicht gegen eine Kopie läuft
const filterSkript = (): string => {
  const zeilen = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8").split("\n");
  const start = zeilen.findIndex((z) => z.trim() === "- id: filter") + 2;
  const einzug = zeilen[start]!.length - zeilen[start]!.trimStart().length;
  const ende = zeilen.findIndex((z, i) => i >= start && z.trim() !== "" && z.length - z.trimStart().length < einzug);
  return zeilen.slice(start, ende).join("\n");
};

const ordner: string[] = [];
afterEach(() => {
  for (const o of ordner.splice(0)) rmSync(o, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, ...GIT_UMGEBUNG }, stdio: "pipe" });

const schreibe = (cwd: string, pfad: string, inhalt: string) => {
  mkdirSync(dirname(join(cwd, pfad)), { recursive: true });
  writeFileSync(join(cwd, pfad), inhalt);
};

const BESTAND = {
  "docs/seite.md": "alt\n",
  "website/astro.config.ts": "alt\n",
  "README.md": "alt\n",
  LICENSE: "alt\n",
  "src/a.ts": "alt\n",
  "packages/dokumente/src/cii.ts": "alt\n",
  "packages/core/src/geld.ts": "alt\n",
  "packages/import/src/bank.ts": "alt\n",
  "deploy/backup/backup.sh": "alt\n",
  "apps/web/drizzle/0001_start.sql": "alt\n",
  "apps/web/package.json": "alt\n",
  "bun.lock": "alt\n",
  ".github/workflows/ci.yml": "alt\n",
};

// Baut wie GitHub einen Merge-Commit, dessen erster Elternteil die Basis ist, und führt den Filter darauf aus; gibt
// die Ausgaben des Schritts zurück (code, erechnung, deploy)
const filterFuer = (aenderung: Aenderung, umgebung: Record<string, string> = {}): Record<string, string> => {
  const cwd = mkdtempSync(join(tmpdir(), "doku-filter-"));
  ordner.push(cwd);
  git(cwd, "init", "-q", "-b", "main");
  for (const [pfad, inhalt] of Object.entries(BESTAND)) schreibe(cwd, pfad, inhalt);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", "Basis");
  git(cwd, "switch", "-q", "-c", "pr");
  for (const [pfad, inhalt] of Object.entries(aenderung.schreiben ?? {})) schreibe(cwd, pfad, inhalt);
  for (const pfad of aenderung.loeschen ?? []) git(cwd, "rm", "-q", pfad);
  for (const [von, nach] of aenderung.verschieben ?? []) {
    mkdirSync(dirname(join(cwd, nach)), { recursive: true });
    git(cwd, "mv", von, nach);
  }
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", "Änderung");
  git(cwd, "switch", "-q", "main");
  git(cwd, "merge", "-q", "--no-ff", "-m", "Merge", "pr");

  // Ein Push auf main vergleicht mit dem Stand davor; das eigene Repository steht hier für origin
  git(cwd, "remote", "add", "origin", cwd);
  const vorher = git(cwd, "rev-parse", "HEAD^1").toString().trim();
  const ausgabe = join(cwd, ".git", "github-output");
  execFileSync("bash", ["-c", filterSkript()], { cwd, env: { ...process.env, VORHER: vorher, ...umgebung, GITHUB_OUTPUT: ausgabe }, stdio: "pipe" });
  return Object.fromEntries(
    readFileSync(ausgabe, "utf8")
      .trim()
      .split("\n")
      .map((zeile) => zeile.split("=") as [string, string]),
  );
};

describe("Filter des Jobs changes in ci.yml", () => {
  it("überspringt die Prüfungen bei geändertem oder neuem Markdown, docs/ und LICENSE", () => {
    expect(filterFuer({ schreiben: { "docs/seite.md": "neu\n", "docs/neu.md": "neu\n", "README.md": "neu\n", LICENSE: "neu\n" } }).code).toBe("false");
  });

  it("überspringt die Prüfungen bei der Website der Doku, die docs.yml baut und prüft", () => {
    const ausgabe = filterFuer(
      { schreiben: { "website/astro.config.ts": "neu\n", "website/package.json": "neu\n", "website/bun.lock": "neu\n" } },
      { EREIGNIS: "pull_request" },
    );
    expect(ausgabe).toMatchObject({ code: "false", erechnung: "false", deploy: "false", migrationen: "false", bild: "false", sso: "false", webkit: "false" });
  });

  it("prüft bei Code neben der Website, bei ähnlichen Namen und bei gelöschten Dateien darin", () => {
    expect(filterFuer({ schreiben: { "website/astro.config.ts": "neu\n", "src/a.ts": "neu\n" } }).code).toBe("true");
    expect(filterFuer({ schreiben: { "apps/web/src/website/a.ts": "neu\n" } }).code).toBe("true");
    expect(filterFuer({ schreiben: { "website-alt/a.ts": "neu\n" } }).code).toBe("true");
    expect(filterFuer({ loeschen: ["website/astro.config.ts"] }).code).toBe("true");
  });

  it("prüft bei geändertem Code", () => {
    expect(filterFuer({ schreiben: { "src/a.ts": "neu\n", "docs/seite.md": "neu\n" } }).code).toBe("true");
  });

  // scripts/jahreswerte/normen.json nennt Seiten unter docs/, und normen.test.ts verlangt, dass es sie gibt
  it("prüft, wenn eine Seite unter docs/ gelöscht wird", () => {
    expect(filterFuer({ loeschen: ["docs/seite.md"] }).code).toBe("true");
  });

  it("prüft, wenn eine Seite innerhalb von docs/ verschoben wird", () => {
    expect(filterFuer({ verschieben: [["docs/seite.md", "docs/umzug/seite.md"]] }).code).toBe("true");
  });

  it("prüft, wenn Code nach docs/ verschoben wird", () => {
    expect(filterFuer({ verschieben: [["src/a.ts", "docs/a.md"]] }).code).toBe("true");
  });

  it("prüft auch nicht zugeordnetes Markdown im Migrationsverzeichnis", () => {
    const ausgabe = filterFuer({ schreiben: { "apps/web/drizzle/alt.md": "Rest" } });
    expect(ausgabe).toMatchObject({ code: "true", tests: "true", migrationen: "true" });
  });

  // kosit und zugferd prüfen nur, was packages/dokumente mit @speicherstadt/einvoice erzeugt (neue Version: bun.lock); backup und db-upgrade nur Images und Migrationen
  it.each([
    ["Code in apps/web", { schreiben: { "src/a.ts": "neu\n" } }, "false", "false"],
    ["Code in packages/import", { schreiben: { "packages/import/src/bank.ts": "neu\n" } }, "false", "false"],
    ["Abhängigkeit nur in apps/web/package.json", { schreiben: { "apps/web/package.json": "neu\n" } }, "false", "false"],
    ["Code in packages/dokumente", { schreiben: { "packages/dokumente/src/cii.ts": "neu\n" } }, "true", "false"],
    ["neue Datei in packages/dokumente", { schreiben: { "packages/dokumente/templates/neu.typ": "neu\n" } }, "true", "false"],
    ["Code in packages/core", { schreiben: { "packages/core/src/geld.ts": "neu\n" } }, "true", "false"],
    ["gelöschte Datei in packages/dokumente", { loeschen: ["packages/dokumente/src/cii.ts"] }, "true", "false"],
    ["aus packages/dokumente verschoben", { verschieben: [["packages/dokumente/src/cii.ts", "src/cii.ts"]] }, "true", "false"],
    ["neue Migration", { schreiben: { "apps/web/drizzle/0002_neu.sql": "neu\n" } }, "false", "true"],
    ["deploy/", { schreiben: { "deploy/backup/backup.sh": "neu\n" } }, "false", "true"],
    ["bun.lock", { schreiben: { "bun.lock": "neu\n" } }, "true", "true"],
    ["ci.yml", { schreiben: { ".github/workflows/ci.yml": "neu\n" } }, "true", "true"],
    ["nur Doku", { schreiben: { "docs/seite.md": "neu\n" } }, "false", "false"],
  ] as [string, Aenderung, string, string][])("%s: erechnung=%s, deploy=%s", (_name, aenderung, erechnung, deploy) => {
    const ausgabe = filterFuer(aenderung);
    expect(ausgabe.erechnung).toBe(erechnung);
    expect(ausgabe.deploy).toBe(deploy);
  });

  it.each([
    ["apps/web/drizzle/meta/_journal.json", "true"],
    ['apps/web/drizzle/0002_"rest".sql', "true"],
    ["packages/core/src/zahlungsplan.ts", "true"],
    ["apps/web/src/server/db/schema.ts", "true"],
    ["apps/web/src/server/db/auth-schema.ts", "true"],
    ["apps/web/src/server/db/trigger-inventory.json", "true"],
    ["scripts/migrationen/kette.ts", "true"],
    ["apps/web/src/server/test-db.ts", "true"],
    [".github/workflows/ci.yml", "true"],
    ["src/a.ts", "false"],
    ["docs/seite.md", "false"],
  ])("wählt die Migrationsprüfung für %s", (pfad, erwartet) => {
    expect(filterFuer({ schreiben: { [pfad]: "neu" } }).migrationen).toBe(erwartet);
  });

  it("prüft das Synology-Paket nur bei Änderungen in deploy/ und Abhängigkeiten, nicht bei jeder Migration", () => {
    expect(filterFuer({ schreiben: { "apps/web/drizzle/0002_neu.sql": "neu\n" } }).synology).toBe("false");
    expect(filterFuer({ schreiben: { "deploy/synology/start.sh": "neu\n" } }).synology).toBe("true");
    expect(filterFuer({ schreiben: { "bun.lock": "neu\n" } }).synology).toBe("true");
  });

  it("wählt container, dev-compose und e2e-sso auf main nach denselben Regeln wie im Pull Request", () => {
    const push = { EREIGNIS: "push" };
    expect(filterFuer({ schreiben: { "src/a.ts": "neu\n" } }, push)).toMatchObject({ code: "true", bild: "false", sso: "false", deploy: "false" });
    expect(filterFuer({ schreiben: { Containerfile: "neu\n" } }, push)).toMatchObject({ bild: "true", sso: "false" });
    expect(filterFuer({ schreiben: { "apps/firmenportal/src/server.ts": "neu\n" } }, push)).toMatchObject({ bild: "false", sso: "true" });
  });

  // container und dev-compose nur bei Image, Compose-Datei oder Abhängigkeiten
  it.each([
    ["Code in apps/web", { schreiben: { "src/a.ts": "neu\n" } }, "false"],
    ["Containerfile", { schreiben: { Containerfile: "neu\n" } }, "true"],
    ["compose.yml", { schreiben: { "compose.yml": "neu\n" } }, "true"],
    ["deploy/", { schreiben: { "deploy/backup/backup.sh": "neu\n" } }, "true"],
    ["scripts/container/", { schreiben: { "scripts/container/laufzeit.ts": "neu\n" } }, "true"],
    ["bun.lock", { schreiben: { "bun.lock": "neu\n" } }, "true"],
  ] as [string, Aenderung, string][])("%s: bild=%s", (_name, aenderung, bild) => {
    expect(filterFuer(aenderung, { EREIGNIS: "pull_request" }).bild).toBe(bild);
  });

  // e2e-sso und e2e-webkit im Pull Request nur bei passenden Änderungen
  it.each([
    ["gewöhnlicher Code", { schreiben: { "src/a.ts": "neu\n" } }, "false", "false"],
    ["Firmenportal", { schreiben: { "apps/firmenportal/src/server.ts": "neu\n" } }, "true", "false"],
    ["SSO-Route", { schreiben: { "apps/web/src/routes/sso/erneuern.tsx": "neu\n" } }, "true", "false"],
    ["Auth-API", { schreiben: { "apps/web/src/routes/api/auth/$.ts": "neu\n" } }, "true", "false"],
    ["SSO-Komponente", { schreiben: { "apps/web/src/components/SsoSignIn.tsx": "neu\n" } }, "true", "false"],
    ["SSO-Lib", { schreiben: { "apps/web/src/lib/sso-erneuerung.ts": "neu\n" } }, "true", "false"],
    ["Anmeldung", { schreiben: { "apps/web/src/server/auth-session.ts": "neu\n" } }, "true", "false"],
    ["SSO-Spec", { schreiben: { "apps/web/e2e/sso-only.spec.ts": "neu\n" } }, "true", "false"],
    // Firma wechseln mit Gruppen (#3918): prüft nur e2e/sso-firmen.spec.ts im SSO-Durchlauf
    ["Dropdown am Firmennamen", { schreiben: { "apps/web/src/components/NavMarke.tsx": "neu\n" } }, "true", "false"],
    ["Firmen je Gruppe", { schreiben: { "apps/web/src/lib/firmen.ts": "neu\n" } }, "true", "false"],
    ["OptionSheet", { schreiben: { "apps/web/src/components/OptionSheet.tsx": "neu\n" } }, "false", "true"],
    ["Combobox", { schreiben: { "apps/web/src/components/Combobox.tsx": "neu\n" } }, "false", "true"],
    ["sheet-inset", { schreiben: { "apps/web/src/lib/sheet-inset.ts": "neu\n" } }, "false", "true"],
    ["styles.css", { schreiben: { "apps/web/src/styles.css": "neu\n" } }, "false", "true"],
    ["auswahl-blatt.spec.ts", { schreiben: { "apps/web/e2e/auswahl-blatt.spec.ts": "neu\n" } }, "false", "true"],
    ["durchlaeufe.ts", { schreiben: { "apps/web/e2e/durchlaeufe.ts": "neu\n" } }, "true", "true"],
    // handy-webkit hängt am Grundbestand (playwright.config.ts)
    ["grundbestand.setup.ts", { schreiben: { "apps/web/e2e/grundbestand.setup.ts": "neu\n" } }, "false", "true"],
    ["Grundbestand", { schreiben: { "apps/web/e2e/grundbestand/bank.ts": "neu\n" } }, "false", "true"],
    ["bun.lock", { schreiben: { "bun.lock": "neu\n" } }, "true", "true"],
    ["ci.yml", { schreiben: { ".github/workflows/ci.yml": "neu\n" } }, "true", "true"],
  ] as [string, Aenderung, string, string][])("%s: sso=%s, webkit=%s", (_name, aenderung, sso, webkit) => {
    const ausgabe = filterFuer(aenderung, { EREIGNIS: "pull_request" });
    expect(ausgabe.sso).toBe(sso);
    expect(ausgabe.webkit).toBe(webkit);
  });

  it("überspringt Vitest-Jobs nur bei reinen E2E-Änderungen ohne von Vitest importierte E2E-Helfer", () => {
    expect(filterFuer({ schreiben: { "apps/web/e2e/layouts.ts": "neu\n" } })).toMatchObject({ code: "true", tests: "false" });
    expect(filterFuer({ schreiben: { "apps/web/e2e/vorbereiten.ts": "neu\n", "docs/seite.md": "neu\n" } })).toMatchObject({ code: "true", tests: "false" });
    // Diese E2E-Dateien werden von Vitest-Tests importiert oder gelesen
    for (const pfad of [
      "apps/web/e2e/vorab.ts",
      "apps/web/e2e/keep-alive.ts",
      "apps/web/e2e/durchlaeufe.ts",
      "apps/web/e2e/zuschnitt.ts",
      "apps/web/e2e/dauer-reporter.ts",
      "apps/web/e2e/dauern.ts",
      "apps/web/e2e/server-env.ts",
      "apps/web/e2e/ustid-bestaetigung.ts",
      "apps/web/e2e/seiten.spec.ts",
      "apps/web/e2e/barrierefreiheit.spec.ts",
      "apps/web/e2e/laufzeiten.json",
    ]) {
      expect(filterFuer({ schreiben: { [pfad]: "neu\n" } }).tests, pfad).toBe("true");
    }
    expect(filterFuer({ schreiben: { "apps/web/e2e/layouts.ts": "neu\n", "src/a.ts": "neu\n" } }).tests).toBe("true");
    expect(filterFuer({ schreiben: { "apps/web/e2e/layouts.ts": "neu\n" }, loeschen: ["docs/seite.md"] }).tests).toBe("true");
  });

  it("prüft auf main alles, wenn der Stand vor dem Push fehlt, und lässt bild, sso und webkit leer", () => {
    const ausgabe = filterFuer({ schreiben: { "src/a.ts": "neu\n" } }, { EREIGNIS: "push", VORHER: "0000000000000000000000000000000000000000" });
    expect(ausgabe).toEqual({ code: "true", erechnung: "true", deploy: "true" });
  });
});
