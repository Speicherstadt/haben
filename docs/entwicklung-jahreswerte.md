---
title: "Entwicklung: Jahreswerte pflegen"
description: >-
  Die Werte, die sich jedes Jahr ändern, wie Haben sie prüft und was beim neuen Jahr zu tun ist, mit den
  Quellen der Finanzverwaltung.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Jahreswerte

Haben verwendet für die Lohnsteuer den Programmablaufplan (PAP) des BMF in `packages/core/src/lohnsteuer/` und für gewerbliche Minijobs die Sätze und Grenzen des jeweiligen Kalenderjahres in `packages/core/src/sozialversicherung/`. Fehlen sie für ein Jahr, rechnet Haben nicht, auch nicht mit denen des Vorjahres (`packages/core/src/jahressperre.ts`).

Eine Ausnahme gibt es bei der Lohnsteuer: Ordnet das BMF an, bis auf Weiteres nach dem PAP des Vorjahres zu rechnen, steht das Jahr mit Fundstelle in `PAP_UEBERGANG` (`lohnsteuer/index.ts`), und die Abrechnung nennt ihre Lohnsteuer vorläufig. Den PAP des Jahres meldet der Workflow unten trotzdem, sobald er erscheint.

Fehlen die Werte des laufenden Jahres, schlagen die Jahreswechsel-Tests in der CI fehl, also frühestens am 1. Januar. Die des nächsten Jahres meldet ab Dezember der Workflow unten als Issue, ohne Pull Requests zu blockieren.

Ebenso hängen die Verpflegungspauschalen im Ausland am jährlichen BMF-Schreiben (`packages/core/src/auslandspauschalen.ts`; fehlt ein Jahr, bietet Haben dort nur das Inland an), die E-Bilanz an der jährlichen Taxonomie, ELSTER an der ERiC-Version, die Kontenzuordnung an SKR03 und SKR04 von DATEV, das Finanzamt zur Steuernummer an der Finanzamtsliste von ELSTER (`packages/core/src/finanzaemter.json`), die Steuersätze der anderen EU-Länder an der Taxes in Europe Database (`packages/core/src/oss-saetze.ts`) und die Vorgaben des Steuersatzes am Eingangsbeleg an der Tabelle `TAX_RATE_TABLE` mit Gültigkeit (`packages/core/src/tax-rate.ts`).

Was davon neu erscheint, beobachtet der Workflow **Jahreswerte prüfen** (`.github/workflows/jahreswerte.yml`, montags, am 1. Dezember und auf Knopfdruck). Je Befund öffnet er ein Issue mit dem Label `jahreswerte` und einer Kennung im Titel, etwa `[jahreswerte:pap-2027]`; ein zweites zur selben Kennung gibt es nicht, ein geänderter Befund kommt als Kommentar.

Eine Quelle, die nicht antwortet oder sich nicht lesen lässt, ist nur eine Warnung; eine Norm, die nicht antwortet, merkt sich der Lauf im Artefakt `jahreswerte-stand` für den nächsten. Die Schritte zum Nachziehen stehen im Skill [`jahreswerte`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/jahreswerte/SKILL.md).

| Kennung | Befund |
| --- | --- |
| `pap-<Jahr>`, `pap-<Jahr>-geaendert` | Der [BMF-Steuerrechner](https://www.bmf-steuerrechner.de/) hat einen PAP für ein Jahr ohne PAP in Haben oder eine geänderte Fassung (anderer SHA-256) |
| `sv-<Jahr>` | Die Sozialversicherungsrechengrößen-Verordnung ist erschienen und die Werte für Minijobs fehlen noch |
| `pap-<Jahr>-fehlt`, `sv-<Jahr>-fehlt` | Im Dezember fehlen in Haben PAP oder Minijob-Werte des nächsten Jahres, ob schon veröffentlicht oder nicht; ein Jahr in `PAP_UEBERGANG` zählt nicht als fehlend |
| `ausland-<Jahr>-fehlt` | Im Dezember fehlen in Haben die Auslandspauschalen des nächsten Jahres, ob schon veröffentlicht oder nicht |
| `eric`, `eric-<Version>-entfernt` | Auf download.elster.de gibt es eine neuere Version als `DEFAULT_ERIC_VERSION`, die keine BETA ist, oder die eingestellte ist weg; mit ihr kommen auch neue Taxonomien der E-Bilanz |
| `datev-skr03`, `datev-skr04` | Der Stand im DATEV-Shop ist ein anderer als `HABEN_KONTENRAHMEN_STAND` in `scripts/jahreswerte/datev.ts` |
| `finanzaemter` | Die Finanzamtsliste auf download.elster.de hat neue, entfallene oder umbenannte Finanzämter gegenüber `packages/core/src/finanzaemter.json`; ein neuer Stand ohne solche Änderung zählt nicht |
| `oss-saetze` | Die [Taxes in Europe Database](https://ec.europa.eu/taxation_customs/tedb/) der EU-Kommission nennt für den Stand in 30 Tagen andere Umsatzsteuersätze eines EU-Lands als `OSS_SAETZE` in `packages/core/src/oss-saetze.ts` |
| `norm-<id>` | Der Text einer Norm aus `scripts/jahreswerte/normen.json` hat einen anderen SHA-256, oder die Seite ist weg (Gesetzeswächter) |
| `normen-unerreichbar` | Normen aus `normen.json` waren in diesem und im vorigen Lauf nicht abrufbar |

Nicht geprüft werden die Seiten von esteuer.de (unvollständige Zertifikatskette) und des BMF (antworten oft mit 503) und der Basiszinssatz, der in den Einstellungen jeder Installation steht.

gesetze-im-internet.de verwirft seit November 2026 die Verbindungen von GitHub-Runnern meist schon beim Aufbau, vermutlich je nach Adresse des Runners ([#2329](https://github.com/Speicherstadt/haben/issues/2329)). Der Workflow liest die Normen und `sv-<Jahr>` deshalb aus einem Spiegel ([#2338](https://github.com/Speicherstadt/haben/issues/2338)):

- **Abruf:** Ein Job im Kubernetes-Cluster von Thomas Baumeister ruft die Seiten täglich ab und committet sie in [Speicherstadt/haben-normen](https://github.com/Speicherstadt/haben-normen); dessen Historie zeigt auch, was sich an einer Seite geändert hat. Fällt der Cluster weg, ruft jemand [`spiegel.py`](https://github.com/Speicherstadt/haben-normen/blob/main/spiegel.py) täglich auf einem anderen Rechner in Deutschland auf, mit eigenem Token, der nur auf haben-normen schreiben darf (`GITHUB_TOKEN`, `SPIEGEL_REPO`).
- **Adressen:** Die Adressen nimmt der Job aus `normen.json` auf `main`; eine neue oder geänderte Norm steht erst nach dem Merge und dem nächsten Abruf im Spiegel, bis dahin warnt der Workflow `nicht im Spiegel`.
- **Nicht erreichbar:** Fehlt der Spiegel, ist er älter als drei Tage, fehlt eine Seite darin oder antwortete sie beim Abruf nicht, zählt sie als nicht erreichbar: Bei den Normen kommt nach zwei Läufen `normen-unerreichbar`, bei `sv-<Jahr>` bleibt es eine Warnung, im Dezember meldet `sv-<Jahr>-fehlt` fehlende Werte trotzdem.

    Solange das Issue offen ist, prüft die Normen, wer es bearbeitet, auf dem eigenen Rechner; lokal liest das Skript ohne `--spiegel` direkt von der Seite.

Wie das Skript sucht, steht in `scripts/jahreswerte/`; lokal ohne Issues: `bun scripts/jahreswerte/pruefen.ts --trocken`.
