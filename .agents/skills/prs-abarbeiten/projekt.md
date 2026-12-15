# Haben-Ergänzungen zu `prs-abarbeiten`

- **Heikel (Schritt 1–2):** Steuer, Buchung, ELSTER, GoBD, Migrationen auf bestehenden Daten (`heikel` in `.github/werkbank.json`) sowie eine neue Version von `@speicherstadt/gobd-kern` in `apps/web/package.json`.
- **Rangliste-Skript (Schritt 2):** `bun scripts/prs/rangliste.ts` (mit `gh`) schlägt die Plätze 2 bis 7 vor.
- **Migrationen neu erzeugen (Schritt 2):** vor einem manuellen Merge `TEST_DATABASE_URL=… bun run db:reconcile` im sauberen PR-Branch (Voraussetzungen und Abbruchfälle in `docs/entwicklung.md`, „Migrationen“). Bei aufeinander aufbauenden PRs die eigene Basis zuerst klären. Zuordnung der Nummern und Verweise in Tests prüfen. Bei einem Konflikt die gemeldete Stelle von Hand prüfen, Metadaten immer mit Drizzle erzeugen.
- **Testumgebung je Agent (Schritt 3):** eigener Worktree, eigene Datenbanknamen auf dem Testserver mit eigenem Kurznamen und `E2E_PORT` je Agent (Skill `checks`, Schritt 2), nie die Compose-Instanz `haben-dev`.
