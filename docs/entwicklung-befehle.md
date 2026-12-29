---
title: "Entwicklung: Befehle und Prüfungen"
description: >-
  Die Befehle zum Arbeiten an Haben: Typecheck, Lint, Prüfregeln, Skills, Doku der Website und was die
  einzelnen Prüfungen erwarten.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Befehle

| Befehl | Was er tut |
| --- | --- |
| `bun run dev` | Dev-Server der Web-App auf Port 3000 (Vite) |
| `bun run build` | Baut die Web-App (`apps/web/.output`) |
| `bun scripts/startcode/pruefen.ts` | Misst nach `bun run build` den gemeinsamen Code, den der Browser beim ersten Aufruf jeder Seite lädt, ohne den der Seite selbst |
| `bun run typecheck` | `bun check` in jedem Paket, in `apps/web` zusätzlich für `e2e` (Ende-zu-Ende-Tests und beide Playwright-Konfigurationen), danach für `deploy` (das Werkzeug in `deploy/instanzen`, kein Workspace, Gründe in `deploy/tsconfig.json`, und den [Compose-Generator](compose-generator.md)) und für die Skripte unter `scripts/`. [`bun check`](https://bun.com/docs/runtime/check) meldet dieselben Fehler wie `tsc` aus TypeScript 7.1, braucht aber viel weniger Zeit und Speicher; `--no-script`, damit nie ein Skript namens `check` statt der Prüfung läuft |
| `bun run typecheck:tsc` | Dieselben Projekte mit `tsc` (TypeScript 7, der Compiler in Go); läuft in der CI als Gegenprobe zu `bun check` |
| `bun run lint` | Biome über das ganze Repository (Lint und Formatierung), danach Modulgrenzen, Seitenabdeckung, Dateigröße, 4px-Raster, natives Aufklappen, `let`, Einheiten und Skills ([Automatische Prüfungen der Regeln](mitwirken.md#automatische-prüfungen-der-regeln)) |
| `bun run format` | Formatiert JavaScript, TypeScript und JSON mit Biome |
| `bunx knip@5.88.1 --include files,dependencies,unlisted` | Unbenutzte Dateien und Abhängigkeiten (Einstiegspunkte in `knip.jsonc`); nicht in der CI, vor dem Löschen mit `git grep` gegenprüfen |
| `bun run test` | Alle Tests mit Vitest (nicht `bun test`: das wäre der Test-Runner von Bun) |
| `bun run db:generate` | Migration aus Schemaänderungen erzeugen (drizzle-kit) |
| `bun run db:migrate` | Ausstehende Migrationen anwenden |
| `bun run db:check-migrations <Zielbranch oder Commit>` | [Migrationen](entwicklung-migrationen.md#migrationen) mit Neuinstallation und Update prüfen |
| `bun run db:pruefliste <Tabelle>` | [Prüfliste für eine neue Custom-Migration](entwicklung-migrationen.md#migrationen) ausgeben |
| `bun run db:reconcile` | [Eigene Migrationen](entwicklung-migrationen.md#migrationen) mit dem aktuellen `main` abgleichen |
| `bun run e2e` | Ende-zu-Ende-Tests mit Playwright (braucht `E2E_DATABASE_URL`, siehe [Ende-zu-Ende-Tests mit Playwright](entwicklung-e2e.md#ende-zu-ende-tests-mit-playwright)) |
| `bun run --cwd apps/web start` | Gebaute App starten (`.output/server/index.mjs`) |
| `bun run --cwd packages/dokumente kosit [ausgabeverzeichnis]` | Beispielrechnungen erzeugen und mit dem KoSIT-Validator prüfen |
| `bun run --cwd packages/dokumente zugferd [ausgabeverzeichnis]` | ZUGFeRD-PDFs der Beispielrechnungen und eine Rechnung je Layoutvariante erzeugen und mit dem Mustang-Validator prüfen ([ZUGFeRD-PDFs](entwicklung-tests.md#zugferd-pdfs)) |
| `cd website && bun install && bun run dev` | Diese Dokumentation als Website lokal auf Port 4321 (Astro Starlight). `bun run build`, `typecheck` und `check:dist` wie in der CI. Regeln für die Seiten unter der Tabelle |
| `bun run docs:screenshots` | Nimmt die Bilder in README und Doku neu auf (`docs/screenshot-*.png`, hell und dunkel, siehe [Bilder für README und Doku](entwicklung-e2e.md#bilder-für-readme-und-doku)), danach Vorschaubild und Hero |
| `bun run --cwd apps/firmenportal start` | Startet das Firmenportal (#504); die Variablen wie in `deploy/firmenportal/firmenportal.env.example`, etwa in `apps/firmenportal/.env` (Bun liest sie selbst). Mit `PORTAL_URL=http://localhost:…` geht die Anmeldung nur in Chromium: Safari und WebKit speichern die `Secure`-Cookies dort nicht, für sie gehört TLS davor; Tests laufen mit `bun run test` (`apps/firmenportal/src/*.test.ts`, gegen einen OIDC-Testanbieter auf Loopback) |
| `bun run --cwd apps/elster-helfer build` | Baut die Erweiterung „Haben für Mein ELSTER“ nach `apps/elster-helfer/dist`; diesen Ordner lädt Chrome als entpackte Erweiterung. Die ZIPs für Chrome und Firefox wie im Release: `bun scripts/elster-helfer/paket.ts v<Version> <Ordner>` |
| `bun run elster-helfer:store-bilder` | Nimmt die Bilder der Store-Einträge der Erweiterung neu auf (`apps/elster-helfer/store/bilder`, mit Chromium von Playwright) |
| `bun scripts/prs/rangliste.ts` | Rangliste der offenen Pull Requests vorschlagen (Skill `prs-abarbeiten`), mit `gh` |
| `bun scripts/prs/migrationen.ts` | [Migrationswarteschlange](entwicklung-migrationen.md#migrationen) mit angemeldetem `gh` anzeigen |
| `bun scripts/release/vorschau.ts` | Vorschau auf das nächste Release: Art, Commits, Issues, die es schließt, und Hinweise (Skill `release`), nur mit git |
| `bun run docs:social-preview` | Rendert `scripts/social-preview/social-preview.html` nach `docs/social-preview.png` (1280 × 640, Bild für Settings › Social preview) |
| `bun run docs:hero` | Rendert `scripts/hero/hero.html` nach `docs/hero-hell.png` und `docs/hero-dunkel.png` (1280 × 360 bei doppelter Auflösung, Bild oben in der README; Slogan in IBM Plex Serif aus `packages/dokumente/fonts`) |

Seiten der Doku:

- **Front Matter:** `title:` (für Suchmaschinen, höchstens etwa 60 Zeichen; die Navigation nimmt den Namen aus `website/src/nav.ts`) und `description:` (höchstens etwa 160 Zeichen, Pflicht).

    Eine Seite, deren Inhalt anderswohin umgezogen ist, bleibt mit `weiterleitung:` auf das neue Ziel (etwa `installation-fints.md#kontoabruf-über-fints` oder eine andere Website) und `search: exclude: true`, ohne Eintrag in der Navigation: Sie leitet sofort weiter und steht nicht in Suche und Sitemap.
- **Hinweise** im Stil von GitHub (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]` allein in der ersten Zeile).
- **Listen:** eine Leerzeile vor jeder Liste, wie überall in `docs/`. Was zu einem Punkt gehört (weiterer Absatz, Code, Tabelle, Unterliste), ist bis unter den Text des Punkts eingerückt.
- **Kurz halten:** So viel wie nötig, so wenig wie möglich. Ein Satz bleibt, wenn ihn jemand braucht, um Haben zu nutzen, zu betreiben oder daran mitzuarbeiten, um zu wissen, was nach Recht, Steuer oder GoBD gilt, oder um Datenverlust oder eine Sicherheitslücke zu vermeiden. Nicht in die Doku gehören:

    - wie der Code intern entscheidet: Kommentar im Code; nur Grundsätzliches (Module, Hash-Kette, Siegel) in `architektur-module.md` und `architektur-sicherheit.md`;
    - Schritte für Agenten: Skill unter `.agents/skills/`;
    - was eine alte Version anders machte, wenn niemand danach handeln muss: Beschreibung des Pull Requests unter „Für das Release“ (Ausnahme unter „Versionen“);
    - Sätze, die nur wiederholen, ankündigen oder zusammenfassen.

    Jedes Thema steht an einer Stelle, die anderen verweisen. Ein Absatz oder Listenpunkt hat höchstens 100 Wörter (Hinweis von „PR-Regeln“); mehrere Fälle werden eine Liste, Fehler und was dann zu tun ist eine Tabelle.

- **Versionen:** Eine Versionsnummer steht nur da, wenn die Version veröffentlicht ist und Betreiber sie zum Handeln brauchen, etwa „Images bis 0.17.0 haben die Nummer noch nicht“; wer sie beim Schreiben schätzt, irrt leicht. Sonst nennt die Seite, was gilt, etwa das Jahr, ab dem etwas zählt.
- **Skills:** Die Beschreibung im Front Matter sagt nur, wann ein Agent den Skill lädt; sie steht in jeder Session im Kontext.

    Der Hauptteil trägt den Ablauf, den jeder Aufruf braucht; Vorlagen, lange Befehlslisten und was nur eine Rolle braucht, liegen unter `references/` im Ordner des Skills, und der Hauptteil sagt, wann sie zu lesen sind. Was ein Skript entscheiden kann, entscheidet ein Skript, nicht ein Absatz im Skill.
- **Unterseiten statt langer Seiten:** Eine Seite bleibt unter etwa 8.000 Wörtern. Was nur ein Teil der Leser braucht (ein Anbieter, eine Rechtsform, ein Sonderfall, eine Nachschlagetabelle), steht auf einer eigenen Seite mit flachem Namen wie `bank-zahlungsdienstleister.md`, nicht in einem Unterordner: Den Kurzlink `haben.app/bank/` auf `bank.html` legt der Build an, und die Website liest nur `docs/` und `docs/adr/`.

  Die Anker bleiben gleich. Jeder gezogene Abschnitt kommt in `website/src/moved-anchors.ts`: Die alte Seite leitet dann weiter, damit Links aus ausgelieferten Versionen und von außen weiter treffen. Ein neuer Eintrag zeigt direkt auf das Ziel, nicht auf einen anderen Eintrag.
- **Navigation und Suche:** Eine neue Seite steht in der Navigation in `website/src/nav.ts`; `ueberblick.md` nennt je Bereich nur die Einstiege. Seiten für Entwickler (Bereich „Entwicklung“) tragen `search: exclude: true`, damit die Suche Nutzer nicht dorthin führt.
- Gemeinsames Aussehen und die Prüfungen nach dem Build kommen aus dem Paket [`@speicherstadt/docs`](https://github.com/Speicherstadt/bausteine/tree/main/packages/docs); in `website/` steht nur, was Haben eigen hat.
