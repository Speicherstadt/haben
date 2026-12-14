# Haben-Ergänzungen zu `doku-pruefen`

- **Zuweisung und fachliche Freigabe (Schritte 0 und 7)** wie bei [`tdd-review`](../tdd-review/projekt.md), auch bei reiner Doku.
- **Geltungsbereich (Schritt 1):** neben `*.md` auch `mkdocs.yml` prüfen (`git diff origin/main...<branch> -- '*.md' mkdocs.yml`).
- **Nicht streichen (Schritt 3):** zusätzlich Konten sowie Warnungen zu Steuer und GoBD.
- **Erzeugtes & Sonderfälle (Schritt 5):**
  - Den erzeugten Teil von `docs/belegvorlagen.md` und den Skill `belegvorlage` schreibt `bun scripts/feldvertrag/schreiben.ts`; von Hand geändert ist ein Befund.
  - `docs/adr/` hält Entscheidungen fest: nicht kürzen oder umschreiben; eine neue Entscheidung ist ein neues ADR.
  - Neue Seite in `docs/`: `title:`, `description:` und Eintrag in `mkdocs.yml` (`docs/entwicklung.md`, Befehle, „Seiten der Doku“).
  - Links im `README.md` zeigen auf `https://haben.app/`, nicht auf `docs/*.md`.
- **Skills & Prüfungen (Schritt 6–7):** neuer Skill steht zusätzlich in der Tabelle „Where to look“ in `CLAUDE.md`; Doku-Prüfung mit `zensical build --strict` und `scripts/doku-listen` (Skill `checks`).
