# Haben-Ergänzungen zu `tdd-review`

- **Testumgebung je Reviewer (Schritt 0):** eigener Worktree und eigene Datenbanknamen auf dem gemeinsamen Testserver mit eigenem Port und Kurznamen (Skill `checks`, Schritt 2), nie die Compose-Instanz `haben-dev`; am Ende Datenbanken und Worktree abräumen, nicht den Server.
- **Fachlich besonders (Schritt 1):** Buchungen in **SKR03 und SKR04**, **Ist und Soll**, **Einzelunternehmen und GmbH**; Abgleich Journal ↔ Voranmeldung/EÜR, E-Bilanz, DATEV-Export; GoBD-Sperren und Siegel; Geld in ganzen Cent (`docs/entwicklung.md`, Konventionen, „Quellen statt Gedächtnis“).
- **Testebenen (Schritt 2):** Fachlogik ohne DB in `packages/*` (Vitest); Server mit DB in `apps/web/src/server/modules/` mit `TEST_DATABASE_URL` (ohne Variable übersprungen, beweist nichts); UI-Abläufe mit Playwright in `apps/web/e2e/`.
- **Gegenprobe & gezielte Prüfung nach Fixes (Schritt 2, 4):** `lint`, `typecheck`, neue Tests, `vitest related` der geänderten Dateien (mit der Ausnahme für große Auswahlen aus `docs/mitwirken.md`, „Bei jedem weiteren Push“), Playwright nur für passende Spec-Dateien oder Tests (`bun run e2e <datei>`, `-g <name>`).
- **Stil (Schritt 1):** Verstöße gegen `docs/entwicklung.md`, Konventionen, gehören zum Review, auch ohne fehlschlagenden Test, besonders `let` und Mutation statt `const` und Ausdrücken.
