# Haben-Ergänzungen zu `doku-pruefen`

- **Geltungsbereich (Schritt 1):** neben `*.md` auch die Navigation prüfen (`git diff origin/main...<branch> -- '*.md' website/src/nav.ts`).
- **Nicht streichen (Schritt 3):** zusätzlich Konten sowie Warnungen zu Steuer und GoBD.
- **Erzeugtes & Sonderfälle (Schritt 5):**
  - Den erzeugten Teil von `docs/belegvorlagen-felder.md` und den Skill `belegvorlage` schreibt `bun scripts/feldvertrag/schreiben.ts`; von Hand geändert ist ein Befund.
  - `docs/adr/` hält Entscheidungen fest: nicht kürzen oder umschreiben; eine neue Entscheidung ist ein neues ADR.
  - Neue Seite in `docs/`: `title:`, `description:` und Eintrag in `website/src/nav.ts` (`docs/entwicklung-befehle.md`, Befehle, „Seiten der Doku“).
  - Links im `README.md` zeigen auf `https://haben.app/`, nicht auf `docs/*.md`.
- **Skills & Prüfungen (Schritt 6–7):** neuer Skill steht zusätzlich in der Tabelle „Where to look“ in `CLAUDE.md`; Doku-Prüfung mit `bun run build && bun run check:dist` in `website/` (Skill `checks`).
