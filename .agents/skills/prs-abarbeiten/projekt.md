# Haben-Ergänzungen zu `prs-abarbeiten`

- **Heikel (Schritt 1–2):** Steuer, Buchung, ELSTER, GoBD, Migrationen auf bestehenden Daten (`heikel` in `.github/werkbank.json`) sowie eine neue Version von `@speicherstadt/gobd-kern` in `apps/web/package.json`.
- **Rangliste-Skript (Schritt 2):** `bun scripts/prs/rangliste.ts` (mit `gh`) schlägt die Plätze 2 bis 7 vor.
- **Migrationen neu erzeugen (Schritt 2):** eigene Dateien in `apps/web/drizzle/` verwerfen, `drizzle/meta/` auf den Stand von `main` (nie von Hand), dann `bun run db:generate`; eine eigene SQL-Migration (Trigger) mit `drizzle-kit generate --custom` und dem bisherigen SQL (`docs/entwicklung.md`, „Migrationen“).
- **Testumgebung je Agent (Schritt 3):** eigener Worktree, eigene Datenbanknamen auf dem Testserver mit eigenem Kurznamen und `E2E_PORT` je Agent (Skill `checks`, Schritt 2), nie die Compose-Instanz `haben-dev`.
