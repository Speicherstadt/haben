---
title: "Entwicklung: lokale Umgebung und Docker Compose"
description: >-
  Haben lokal starten: mit Bun und PostgreSQL oder mit Docker Compose, mit Testdaten, Lasttest und mehreren
  Umgebungen nebeneinander.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Lokale Umgebung

```sh
git clone https://github.com/Speicherstadt/haben.git
cd haben
bun install
cp apps/web/.env.example apps/web/.env
```

In `apps/web/.env` trägst du mindestens `DATABASE_URL`, `BETTER_AUTH_SECRET` und `HABEN_ENCRYPTION_KEY` ein (beide mit `openssl rand -base64 32`). `BETTER_AUTH_URL` bleibt `http://localhost:3000`. Alle Variablen erklärt [Konfiguration](installation-konfiguration.md#umgebungsvariablen).

> [!NOTE]
> Leere Zeilen wie `ELSTER_HERSTELLER_ID=` gelten als nicht gesetzt. Ohne ERiC (`ERIC_HOME` oder unter Einstellungen geladen nach `ERIC_DIR`) arbeitet Haben mit dem simulierten ELSTER-Client, ohne `ANTHROPIC_API_KEY`, `EXTRACTION_BASE_URL` oder Zugang in den Einstellungen ohne KI-Auslesung. Für die Auslesung mit einem eigenen Modell genügt ein lokales Ollama mit `EXTRACTION_BASE_URL=http://localhost:11434/v1` und `EXTRACTION_MODEL=qwen2.5vl:7b`.

Läuft die Instanz hinter einem Proxy mit eigener Domain, lehnt Vite fremde Hostnamen ab („Blocked request. This host … is not allowed"). Die erlaubten Hosts gehören nicht in `vite.config.ts`, sondern in die Umgebungsvariable — sie gilt dann nur für die eigene Umgebung:

```sh
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.example.org bun run dev
```

Mehrere Domains mit Komma trennen, ein führender Punkt schließt Subdomains ein. `localhost` ist immer erlaubt.

Datenbank anlegen und Migrationen anwenden. Das Migrationsskript liest `DATABASE_URL` wie der Dev-Server aus `apps/web/.env`; eine Variable in der Umgebung geht vor:

```sh
createdb haben
export DATABASE_URL=postgres://haben:haben@localhost:5432/haben
bun run db:migrate
bun run dev        # http://localhost:3000
```

Den Einrichtungscode für das erste Konto schreibt der Server ins Terminal; mit `HABEN_SETUP_CODE` in `apps/web/.env` bleibt er fest.

## Testdaten

Statt sich von Hand einzurichten, füllt `bun run dev:daten` eine Datenbank ohne Konto mit Testdaten: das Konto `max@example.com` (Passwort `ein-sehr-langes-e2e-passwort`), Firmendaten, Kunden und Lieferanten, Rechnungen als Entwurf, festgeschrieben und überfällig mit Mahnung, Angebot, Auftragsbestätigung mit Lieferschein, Serienrechnung, Dauerbeleg mit Vertrag, Belege und Bankumsätze, genug für Screenshots und zum Ausprobieren jedes Belegeditors.

Der Befehl liest `DATABASE_URL` wie der Dev-Server und migriert; eine Datenbank mit Konto lässt er unberührt. Für frische Daten eine neue Datenbank anlegen:

```sh
createdb haben_testdaten
DATABASE_URL=postgres://haben:haben@localhost:5432/haben_testdaten bun run dev:daten
DATABASE_URL=postgres://haben:haben@localhost:5432/haben_testdaten bun run dev
```

Belegdateien landen ohne weitere Angabe in `apps/web/data/belege` (`DOCUMENTS_DIR`, von Git ignoriert).

### Lasttest

`bun run dev:daten --last` legt dazu einen großen Bestand an: gut 5.000 Rechnungen, ebenso viele Belege und 20.000 Umsätze über drei Jahre, das meiste bezahlt und zugeordnet. Die Kopien entstehen in der Datenbank ohne Siegel und Änderungsprotokoll, taugen also nur zum Messen. Der Benutzer der Datenbank braucht dafür Superuser-Rechte (`session_replication_role`).

`bun run dev:lasttest` meldet sich dann an der laufenden App an (Adresse als Argument, sonst `http://localhost:3000`) und nennt je Seite die Zeit und die Größe der Antwort.

Gemessen wird mit der gebauten App (`bun run build`, dann `bun apps/web/.output/server/index.mjs`) und PostgreSQL 19 wie im Betrieb: Ältere Versionen haben JIT eingeschaltet und brauchen für manche Abfragen Sekunden länger. Eine feste Grenze gibt es nicht, weil die Zeiten vom Rechner abhängen; verglichen wird mit dem Stand vor der Änderung auf demselben Rechner.

## Mit Docker Compose

Ohne Bun und PostgreSQL auf dem eigenen Rechner startet `compose.yml` im Hauptordner die ganze Entwicklungsumgebung:

```sh
git clone https://github.com/Speicherstadt/haben.git
cd haben
docker compose up   # http://localhost:3000
```

Compose startet PostgreSQL 19 (dasselbe Image `tristanteu/haben-db` wie im Betrieb), installiert die Abhängigkeiten, wendet die Migrationen an und startet den Dev-Server. Der Projektordner ist in den Container eingehängt; Änderungen am Code lädt der Dev-Server beim Speichern neu.

Nach einer Änderung an `bun.lock` reicht ein Neustart (`docker compose restart app`); nach einer Änderung an `deploy/dev/` oder einer neuen Bun-Version baut `docker compose up --build` den Container neu. Den Einrichtungscode für das erste Konto zeigt das Log (`docker compose logs app`). [Testdaten](#testdaten) statt der Einrichtung legt im laufenden Container an, mit den Schlüsseln aus dem Volume:

```sh
docker compose exec -u bun app sh -c 'set -a; . /var/lib/haben/schluessel.env; bun run dev:daten'
```

- **Schlüssel:** `BETTER_AUTH_SECRET` und `HABEN_ENCRYPTION_KEY` erzeugt der Container beim ersten Start zufällig und legt sie im Volume `daten` ab, zusammen mit den Belegen und einem heruntergeladenen ERiC. Feste Schlüssel stehen nicht im Repository.
- **`apps/web/.env`** ist nicht nötig. Liegt sie vor, gelten ihre übrigen Werte auch im Container (etwa `ANTHROPIC_API_KEY` oder `HABEN_SETUP_CODE`); Datenbank, Adresse, Schlüssel, Belegordner und ERiC setzt `compose.yml`.
- **`node_modules`** liegen in eigenen Volumes, damit der Container seine nativen Pakete für Linux hat, auch wenn der Rechner macOS ist. Fehlen die Ordner auf dem Rechner, legt Docker sie unter Linux leer und mit Besitzer root an; ein späteres `bun install` ohne Container scheitert dann an den Rechten.

    Wer beides nutzen will, führt `bun install` deshalb zuerst auf dem Rechner aus. Ein neuer Workspace braucht ein eigenes Volume in `compose.yml`; ein Fork trägt die Volumes seiner eigenen Pakete in `compose.override.yml` ein, das Docker Compose von selbst dazunimmt.
- **Ports:** Die App lauscht auf `127.0.0.1:3000`, die Datenbank auf `127.0.0.1:5432` (Benutzer und Passwort `haben`). Läuft dort schon etwas, wählen `HABEN_DEV_PORT` und `HABEN_DEV_DB_PORT` andere Ports, etwa `HABEN_DEV_DB_PORT=5433 docker compose up`.
- **Linux:** Der Benutzer im Container hat die ID 1000. Ist die eigene eine andere (`id -u`), baut `HABEN_DEV_UID=$(id -u) HABEN_DEV_GID=$(id -g) docker compose up --build` den Container passend, sonst kann der Dev-Server Dateien wie `src/routeTree.gen.ts` nicht schreiben.

    Die Volumes übernimmt der Container beim nächsten Start für die neue ID. Befehle im Container startest du als dieser Benutzer, damit neue Dateien dir gehören: `docker compose exec -u bun app bun …`.

Die Datenbank im Container eignet sich auch für die Tests vom Rechner aus. Die Testdatenbanken legst du einmal an:

```sh
docker compose exec db createdb -U haben haben_test
docker compose exec db createdb -U haben haben_e2e
```

`docker compose down` hält die Umgebung an, die Daten bleiben erhalten. `docker compose down -v` löscht Datenbank, Belege und Schlüssel.

### Prüfungen ohne Bun auf dem Rechner

Ist Bun nicht installiert, laufen die Prüfungen im selben Container. `run` startet dafür einen eigenen Container neben dem Dev-Server und die Datenbank mit; `-u bun` sorgt dafür, dass neue Dateien dir gehören:

```sh
docker compose run --rm --build app haben-dev bun install --frozen-lockfile   # einmal, wenn `docker compose up` noch nie lief
docker compose run --rm -u bun app bun run lint
docker compose run --rm -u bun app bun run typecheck
docker compose run --rm -u bun app bun run build
docker compose exec db createdb -U haben haben_test                 # einmal, die Datenbank muss laufen
docker compose run --rm -u bun -e TEST_DATABASE_URL=postgres://haben:haben@db:5432/haben_test app bun run test
```

Im Container ist `db` der Name des Datenbankservers, nicht `localhost`. Die Ende-zu-Ende-Tests brauchen die Browser von Playwright, die der Container nicht hat; sie laufen in der CI oder mit Bun auf dem Rechner.

Mit [getrennten Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen) bleibt `DATABASE_URL` die App-Anmeldung; `MIGRATION_DATABASE_URL` führt Migration und Rechtevergabe aus. `TEST_DATABASE_URL` braucht weiterhin einen Betreiber mit Superuser- und `CREATEDB`-Rechten für die isolierten Testdatenbanken. Für den abgesicherten Browserlauf bleibt `E2E_DATABASE_URL` die Betreiberbasis; `E2E_APP_DATABASE_URL` ergänzt die echte Serveranmeldung. Der E2E-Reset legt ausschließlich Testrollen namens `haben_e2e_app` oder `haben_e2e_app_<kennung>` an. Ohne die zusätzliche Adresse bleibt der bisherige Testweg erhalten.

Die Website der Doku (`website/`, eigene `bun.lock`) braucht Bun und git, für das Änderungsdatum unter jeder Seite. Ohne Bun baut und prüft sie dieser Container; in einem Git-Worktree findet git dort das Repository nicht, dann bleibt die Prüfung der CI:

```sh
docker run --rm -v "$PWD":/docs -w /docs/website oven/bun:1.5.0 sh -c 'apt-get update -qq && apt-get install -qq -y git >/dev/null && git config --global --add safe.directory /docs && bun install --frozen-lockfile && bun run build && bun run check:dist; s=$?; chown -R "$(stat -c %u:%g /docs)" node_modules dist .astro; exit $s'
```

Die Adresse der Website (Canonical, `og:url`, Sitemap, `robots.txt`) liest der Build aus der Variable `DOKU_URL`, ohne sie gilt `https://haben.app/`. Ein anderes Repository mit eigener Doku, etwa Haben AT, setzt sie am Repository (nicht an der Organisation) auf seine Adresse mit abschließendem Schrägstrich; lokal geht das mit `export DOKU_URL=…`.

### Mehrere Umgebungen nebeneinander

`compose.yml` heißt fest `haben-dev`; ein zweiter Klon oder ein Git-Worktree mit demselben Namen würde Container und Datenbank des ersten übernehmen. Für jede weitere Umgebung deshalb einen eigenen Projektnamen und freie Ports wählen:

```sh
HABEN_DEV_PORT=3001 HABEN_DEV_DB_PORT=5433 docker compose -p haben-mein-branch up
```

Projektname und Ports gelten für jeden Befehl dieser Umgebung, auch für `run`, `exec` und `down`; `run` startet die Datenbank mit und stieße auf dem Standardport mit einer laufenden Umgebung zusammen. `docker compose -p haben-mein-branch down -v` räumt die Umgebung samt Daten wieder ab.

Tests mit Bun auf dem Rechner brauchen keine eigene Umgebung: Vitest und Playwright legen ihre Datenbanken neben dem Namen in `TEST_DATABASE_URL` und `E2E_DATABASE_URL` an ([Tests](entwicklung-tests.md#tests)). Mehrere Worktrees teilen sich deshalb einen Postgres, auch gleichzeitig, mit eigenen Datenbanknamen und eigenem `E2E_PORT`; die SSO-Specs haben feste Ports und laufen nur einzeln.
