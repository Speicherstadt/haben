# Haben-Ergänzungen zu `beitrag`

- **PR-Regeln vor dem Push:** Den in `.github/workflows/pr-regeln.yml` unter `werkbank-ref` angegebenen Stand der Werkbank verwenden, wie in `docs/mitwirken.md` unter „Automatische Prüfungen der Regeln“ beschrieben.
- **Lange Funktionen:** `bun run lint` zeigt alle als Info `noExcessiveLinesPerFunction`; zu teilen sind vor dem Push nur die neuen oder gewachsenen aus `pruefen.ts` (`docs/mitwirken.md`, „Wenn eine Prüfung anschlägt“, Funktionslänge).
- **Neue Abhängigkeiten:** Maßstäbe in `docs/entwicklung.md`, Konventionen, „Wenige Abhängigkeiten“.
- **Screenshots:** bei Änderungen am Aussehen nach Skill `pr-screenshots`.
