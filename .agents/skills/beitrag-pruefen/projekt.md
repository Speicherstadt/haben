# Haben-Ergänzungen zu `beitrag-pruefen`

## Zuweisung und fachliche Freigabe (Schritte 0 und 7)

Nur die leitende Session einer Maintainer-Prüfung ändert Zuweisungen und fordert Reviews an. Bei Selbstprüfung, mitgebrachtem Review, reiner Rangliste oder als beauftragter Subagent nichts davon tun. Das Skript aus dem vertrauenswürdigen Checkout von Haben ausführen, auch wenn der PR aus einem Fork kommt.

- **Übernehmen.** In Haben übernimmt `bun scripts/prs/review.ts uebernehmen <nr>` den Zuweisungsschritt des Skills. Vor Beginn der Prüfung automatisch ausführen, auch vor der ersten Delegation. Erst nach Bestätigung beginnen. Bei eigener bestehender Zuweisung nur eine bekannte Prüfung fortsetzen. Bei fremder Zuweisung oder Fehler den Grund melden, den PR in der Rangliste zeigen und bei der Bearbeitung auslassen.
- **Abgeben.** Bei Übergabe oder Warten auf den Autor die eigene Zuweisung wie in Schritt 6 aufheben. Das gilt auch, wenn die mitzubringenden Prüfungen fehlen.
- **Fachliches OK.** Fehlt nach den Prüfungen bei grüner CI und konfliktfreiem PR nur noch Tristans fachliches OK, die Frage mit Quelle und Gegenrechnung nach Vorlage „Heikel“ vorlegen und einmal `bun scripts/prs/review.ts freigabe <nr> <sha>` mit der vollen geprüften Head-SHA ausführen. Zugewiesen bleiben und auf das ausdrückliche OK warten. Bei einem Fehler den Stand melden. Bei neuen Commits die Änderungen erneut prüfen.

Ohne Bun dieselben Regeln mit `gh` in `Speicherstadt/haben` anwenden. Vor und nach `gh pr edit <nr> --add-assignee @me` die Assignees lesen. Bei gleichzeitiger Übernahme nur die eigene neue Zuweisung zurücknehmen. Ist Tristan selbst Autor oder Prüfer, ihn direkt fragen. Sonst vor `gh pr edit <nr> --add-reviewer firsttris` den Stand, die eigene Zuweisung, offene Anfragen und vorhandene Reviews prüfen. Bei bestehender Anfrage oder vorliegendem Urteil zum Stand nichts erneut anfordern. Jede neue Anfrage am geprüften Stand kontrollieren.

## Schritt 1 – Wollen wir das?

- **Nutzen gegen Last:** Lizenz passend zur AGPL-3.0, `package.json`, `bun.lock`, `trustedDependencies`, Sonderfälle in Buchung und Steuer, jährliche Wartung (Jahreswerte).
- **Bestehende Installationen:** Migration auf echten Beständen, festgeschriebene Jahre, Standardwerte; Schnittstellen: REST-API, MCP, Exporte, Belegvorlagen.
- **Sicherheit:** Routen ohne `authMiddleware`, Logs mit Belegdaten.

## Schritt 2 – Fachlich heikel & Quellen (`references/fachlich.md`)

- **Fachlich heikel:** alles, was beeinflussen kann, was gebucht, versteuert, an ELSTER oder die Sozialversicherung gemeldet, ausgewertet oder festgeschrieben wird (Konten, Buchungssätze, Steuersätze, Rundung, Ist/Soll, Fristen, Kennzahlen und XML für ELSTER, EÜR, Bilanz, E-Bilanz, Lohn, AfA, DATEV-Export, Siegel, Sperren, Audit-Kette, Migrationen auf bestehenden Daten), dazu Buchungslogik in `bank`, `belege`, `rechnungen` und eine neue Version von `@speicherstadt/gobd-kern` in `apps/web/package.json`.
- **Primärquellen:** Gesetz (`gesetze-im-internet.de`), BMF-Schreiben, Formularanleitung, ERiC-Dokumentation, EN 16931/XRechnung, DATEV-Formatbeschreibung, SKR03/SKR04 im Stand aus `scripts/jahreswerte/datev.ts`. **Das Gesetz geht vor DATEV.**
- **Varianten & Gegenrechnen:** **SKR03 und SKR04**, **Ist und Soll**, **Einzelunternehmen und GmbH**, richtiges Jahr (Rechtsstand, Übergangsregeln); Randfälle z. B. Gutschrift, Jahreswechsel, Kleinunternehmer, Reverse Charge, Teilzahlung (Buchungssätze, Beträge in Cent, Kennzahlen, XML-Feld). Nicht Prüfbares als „braucht Steuerberatung“ markieren.
- **Konten im Buchungsjahr:** Ändert der PR ein bebuchtes Konto, muss das frühere mit seinem letzten Jahr in `KONTENAENDERUNGEN` (`packages/core/src/kontenaenderungen.ts`) stehen; überschriebene Nummern oder eigene Listen sind ein Befund (`docs/entwicklung.md`, Konventionen, „Geänderte Konten“).

## Schritt 3 & 4 – Architektur & Regeln (`references/regeln.md`)

- **Architektur:** `packages/core` für Fachlogik ohne Datenbank, Modul-Imports nur über `index.ts`; Baut der Diff etwas nach, wofür es ein Paket gibt (ELSTER-XML, PDF/E-Rechnung, Kontoauszug-Parser, Fachlogik ohne DB), statt das Paket zu erweitern (`docs/entwicklung.md`, „Jedes Paket ist die einzige Stelle für sein Thema“)?
- **Geld und Zahlen:** ganze Cent, Basispunkte, Tausendstel; keine `parseFloat`, `toFixed`, `Number(…)`, `/ 100` oder `* 1.19` an Beträgen.
- **GoBD:** keine bestehende Migration geändert (`git diff --name-status origin/main...pr-<nr> -- apps/web/drizzle`: nur `A`), `drizzle/meta/` nicht von Hand, keine Spalte einer versiegelten Tabelle umbenannt/gelöscht/neu berechnet, kein Trigger gelockert; neue Tabellen mit Audit-Trigger und wo nötig `TRUNCATE`-Trigger; Schreiben über `withActor`; Korrekturen als neue Datensätze; vorhandene GoBD-Bausteine nutzen (`grep` im Diff nach `audit_log`, `sha256`/`createHash`, neuen Trigger-Funktionen; `docs/entwicklung.md`, „GoBD-Bausteine gibt es einmal“).
- **Doku & Belegvorlagen:** neue Seiten mit `description:` und in `mkdocs.yml`; bei neuen Feldern der Belegvorlagen Feldvertrag und `bun scripts/feldvertrag/schreiben.ts` gelaufen, kein Feld einer veröffentlichten Version entfernt, umbenannt oder umgetypt.
- **`let` von Hand prüfen** (`docs/entwicklung.md`, Konventionen, „Funktional statt objektorientiert“), was `bun run lint` nicht sieht: jeden Ersatz, den die Konventionen dort ausschließen, jedes neue `// let: <Grund>` gegen den Maßstab dort und Zeilen in `.checks/let.txt`, die neu sind oder eine höhere Zahl haben (`git diff origin/main...pr-<nr> -- .checks/let.txt`). Erlaubt ist das nur für eine alte Stelle, die mit ihrem Code in eine andere Datei umgezogen ist; dort sinkt die Zahl um dieselbe.
- **Übrige Konventionen:** Geheimnisse nur in `ciphertext`, ERiC nur im Kindprozess, Server-Funktionen dünn.
- **Namen** (`docs/entwicklung.md`, Konventionen, „Namen“): Neue Namen in Haben besonders hier ansehen:
    - Spalten in `apps/web/src/server/db/schema.ts` und `auth-schema.ts`
    - Werte in `pgEnum(`, `enum: [`, `check(… in (…))` und `z.enum([`, dazu die Konstante hinter `enum: KONSTANTE` oder `z.enum(KONSTANTE)` (etwa `PRICE_MODES` in `packages/core`): Ein neuer Wert dort ändert Schema und REST-API, ohne dass diese Dateien im Diff stehen
    - REST-API unter `apps/web/src/server/modules/api/`
    - MCP-Werkzeuge in `apps/web/src/server/modules/mcp/` (`MCP_TOOLS` in `tools.ts`)
    - Feldvertrag in `packages/dokumente/src/layout-schema.ts`

  Schema, REST-API, MCP und Feldvertrag sind in Haben die Schnittstellen nach `references/regeln.md`, „Namen“. MCP hat anders als die REST-API keine Version: Ein umbenanntes Werkzeug bricht bestehende Aufrufe, der alte Name bliebe nur als zweiter Name.
- **Roadmap:** Ablehnungsgründe nach `docs/roadmap.md` („Bewusst nicht“).
