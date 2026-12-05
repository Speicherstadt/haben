# Regeln von Hand (Schritt 4)

Teil von Skill `beitrag-pruefen`.

Je Punkt ✓, ✗ mit Datei und Zeile, oder „betrifft nicht“:

- **Tests:** Zu jeder geänderten Funktion ein Test, der das neue Verhalten zeigt; ein Bugfix beginnt mit einem Test, der ohne den Fix rot ist (Commit-Reihenfolge ansehen); Buchung und Steuer mit SKR03 und SKR04, Ist und Soll; Postgres-Test neben dem Modul für Server und Datenbank, Playwright für das, was ein Nutzer klickt; neue Seiten in `e2e/seiten.spec.ts` und `e2e/barrierefreiheit.spec.ts`.
- **Keine Tests geschwächt:** im Diff nach entfernten `it(`/`test(`, `.skip`, `.only`, `.todo`, `test.fixme`, gelockerten Erwartungen (`toBeCloseTo` statt `toBe`, weniger Felder in `toEqual`), geänderten Erwartungswerten ohne Grund in der Beschreibung, erhöhten Timeouts, `--passWithNoTests` suchen. Was übersprungen wurde, muss in der Beschreibung stehen.
- **Doku:** Die Nutzerseite in `docs/`, die das Verhalten beschreibt, ist geändert und stimmt mit dem Code überein; neue Seiten mit `description:` und in `mkdocs.yml`; README nur bei neuem oder wegfallendem Bereich. Bei neuen Feldern der Belegvorlagen: Feldvertrag, `bun scripts/feldvertrag/schreiben.ts` gelaufen, kein Feld einer veröffentlichten Version entfernt, umbenannt oder umgetypt.
- **Geld und Zahlen:** ganze Cent, Basispunkte, Tausendstel; keine `parseFloat`, `toFixed`, `Number(…)`, `/ 100` oder `* 1.19` an Beträgen; Rundung wie in der Quelle.
- **GoBD:** keine bestehende Migration geändert (`git diff --name-status origin/main...pr-<nr> -- apps/web/drizzle`: nur `A`), `drizzle/meta/` erzeugt und nicht von Hand, keine Spalte einer versiegelten Tabelle umbenannt, gelöscht oder neu berechnet, kein Trigger gelockert; neue Tabellen mit Audit-Trigger und, wo nötig, `TRUNCATE`-Trigger; Schreiben über `withActor`; Korrekturen als neue Datensätze. Fasst der Diff Audit-Log, Hash-Kette, Siegel, Sperren, Dateispeicher oder Prüfwert an, nutzt er die vorhandenen Bausteine statt eigener (`docs/entwicklung.md`, „GoBD-Bausteine gibt es einmal“): `grep` im Diff nach `audit_log`, `sha256`/`createHash`, neuen Trigger-Funktionen.
- **Pakete:** Baut der Diff in der App etwas nach, wofür es ein Paket gibt (ELSTER-XML, PDF oder E-Rechnung, Parser für Kontoauszüge, Fachlogik ohne Datenbank), statt das Paket zu erweitern (`docs/entwicklung.md`, „Jedes Paket ist die einzige Stelle für sein Thema“)?
- **Übrige Konventionen:** Geheimnisse nur in `ciphertext`, ERiC nur im Kindprozess, Server-Funktionen dünn, funktional ohne Klassen, Deutsch für Kommentare, Doku und Oberfläche.
- **Namen** (`docs/entwicklung.md`, Konventionen, „Namen“): Jeden neuen Namen gegen seine Nachbarn und die übliche Schreibweise halten. Neue Namen stehen in den Zeilen mit `+` in `git diff -U0 origin/main...pr-<nr>` und in neuen oder umbenannten Dateien (`git diff --name-status origin/main...pr-<nr>`, Zeilen mit `A` und bei `R` der Zielpfad). Besonders ansehen:
    - Spalten in `apps/web/src/server/db/schema.ts`, neben den übrigen Spalten derselben Tabelle;
    - Werte in `pgEnum(`, `enum: [`, der Konstante hinter `enum:`, `check(… in (…))` und `z.enum([`, neben den Werten desselben Felds;
    - Felder und Pfade der REST-API (`apps/web/src/server/modules/api/`) und Werkzeuge in `apps/web/src/server/modules/mcp/tools.ts`, neben derselben Ressource bzw. den vorhandenen Werkzeugen;
    - Felder im Feldvertrag (`packages/dokumente/src/layout-schema.ts`);
    - Funktionen, Typen, Komponenten und Konstanten, neben den Namen derselben Datei.

  Befund mit dem Nachbarn oder dem Satz der Regel (Datei und Zeile) und dem passenden Namen. Vorhandene Namen auf `main` sind keiner. Ein Name in Schema, REST-API, MCP oder Feldvertrag ändert sich nach dem Merge nur mit Migration oder neuer Version (`docs/api.md`, `docs/belegvorlagen.md`); dort ist ein Befund vor dem Merge nötig.
- **Länge:** Jede Funktion, die „PR-Regeln“ als neu oder gewachsen über 80 Zeilen nennt, ist ein Befund „vor dem Merge nötig“, auch mit Grund in der Beschreibung; teilen darf die prüfende Person selbst (Kleinigkeit). Alte lange Funktionen, die der Pull Request nicht verlängert, sind kein Befund; teilt er sie mit, prüfen, dass sich das Verhalten nicht ändert (`docs/mitwirken.md`, „Wenn eine Prüfung anschlägt“).
- **Oberfläche:** `DESIGN.md` eingehalten und bei neuer Gestaltungsregel mitgeändert; Screenshots vorher und nachher, hell und dunkel, wo nötig am Handy.
- **Pull Request:** Titel `Bereich: was sich ändert (#Issue)`; Beschreibung nennt alles, was sich ändert, das Ergebnis statt des Wegs, was lokal lief und was übersprungen wurde, `Umgesetzt #…` oder `Refs #…`; KI-Kennzeichnung (`Co-Authored-By:` in Commits, „🤖 Generated with …“ in der Beschreibung), wenn ein Agent beteiligt war; Entwurf oder „Ready for review“; CI-Stand.
