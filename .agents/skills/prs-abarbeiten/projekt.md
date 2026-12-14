# Haben-Ergänzungen zu `prs-abarbeiten`

- **Heikel (Schritt 1–2):** Steuer, Buchung, ELSTER, GoBD, Migrationen auf bestehenden Daten (`heikel` in `.github/werkbank.json`) sowie eine neue Version von `@speicherstadt/gobd-kern` in `apps/web/package.json`.
- **Rangliste (Schritt 2)** mit `bun scripts/prs/rangliste.ts` und `gh` lesen. Sie schlägt die Plätze 2 bis 7 vor und zeigt laufende Prüfungen sowie offene Review-Anfragen an Tristan. Ohne Skript `assignees` und `reviewRequests` mitlesen. Wer nur auf Tristans OK wartet, braucht keine neue Prüfung.
- **Review (Schritte 3–4)** nach [Zuweisung und fachliche Freigabe](../beitrag-pruefen/projekt.md). Die leitende Session übernimmt den PR vor der Delegation und fragt Tristan an, sobald nur noch sein fachliches OK fehlt. Bei fremder Zuweisung auch die Bitte auf Platz 7 auslassen.
- **Migrationen neu erzeugen (Schritt 2):** eigene Dateien in `apps/web/drizzle/` verwerfen, `drizzle/meta/` auf den Stand von `main` (nie von Hand), dann `bun run db:generate`; eine eigene SQL-Migration (Trigger) mit `drizzle-kit generate --custom` und dem bisherigen SQL (`docs/entwicklung.md`, „Migrationen“).
- **Testumgebung je Agent (Schritt 3):** eigener Worktree, eigene Datenbanknamen auf dem Testserver mit eigenem Kurznamen und `E2E_PORT` je Agent (Skill `checks`, Schritt 2), nie die Compose-Instanz `haben-dev`.
