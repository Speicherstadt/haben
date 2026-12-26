---
title: "Entscheidung: Position gehört zu einer Position"
description: >-
  Entscheidung zu #1975: Ein Privatanteil verweist mit document_splits.parent_id auf seine Position; gespeichert bleibt
  der Betrag, der Prozentsatz wird gerechnet, beim Löschen der Position bleibt der Anteil als Entnahme.
---

# Entscheidung: Position gehört zu einer Position

**Status:** umgesetzt in [#2172](https://github.com/Speicherstadt/haben/pull/2172), Entscheidung des Maintainers vom 29.11.2026.
**Bezug:** [Belege aus Positionen](belege-positionen.md), [Datenmodell](../architektur-datenmodell.md), [#1975](https://github.com/Speicherstadt/haben/issues/1975).

**Anlass:** Die geplante Belegansicht soll einen Privatanteil als Unterzeile „davon privat 40 %“ unter seiner Position zeigen. Bisher war er eine eigene Position `privatentnahme` ohne Bezug; nach dem Neuladen ließ sich nicht sagen, zu welcher Position er gehört.

**Entscheidung:**

- **Ein Verweis, kein Prozentsatz.** `document_splits.parent_id` zeigt auf die Position, zu der der Anteil gehört. Maßgeblich bleibt der gespeicherte Betrag, gebucht wird wie bisher. Den Prozentsatz soll die Ansicht rechnen (Anteil / (Position + Anteil)). Ein gespeicherter Prozentsatz stünde neben dem Betrag und könnte um einen Cent von ihm abweichen.
- **Allgemeiner Name.** Die Spalte heißt `parent_id`, nicht nach dem Privatanteil, und englisch wie die übrigen Bezeichner. Eine versiegelte Spalte lässt sich nicht umbenennen. Gehört später eine andere Position zu einer Position, etwa ein Rabatt, lockert eine neue Migration CHECK und Trigger, und Name und Siegel bleiben.
- **Regeln in der Datenbank:**
  - Der Fremdschlüssel sichert, dass die Position existiert.
  - Der eindeutige Index erlaubt höchstens einen Anteil je Position.
  - Der CHECK lässt den Verweis nur an einer Entnahme zu und nie auf die Position selbst.
  - Der Trigger `haben_check_split_parent_id` prüft beide Richtungen: derselbe Beleg, derselbe Satz, und die Position, auf die verwiesen wird, verweist selbst auf keine und ist keine Entnahme.

  `verweisIssues` in `packages/core` prüft dasselbe vor dem Schreiben und gibt eine Meldung.

- **Löschen: `on delete set null`.** Wird die Position gelöscht, bleibt der Anteil als gewöhnliche Entnahme stehen. Mit `cascade` verschwände ein Betrag; die Beträge je Satz gingen dann nicht mehr auf, und das fiele erst beim Buchen auf.
- **Im Code der Platz, gespeichert die Kennung.** `schreibePositionen` schreibt alle Zeilen neu, ihre Kennungen wechseln dabei. Code und Eingabe nennen deshalb den Platz (ab 1) in der Liste; gespeichert wird die Kennung der neuen Zeile, und beim Lesen wird sie wieder zum Platz.
- **Ohne Verweis bleiben:**
  - Entnahmen aus der Zeit davor; die Zuordnung müsste geraten werden.
  - Eine Entnahme, die sich mehrere Zeilen eines Satzes teilen (KI-Auslesung mit mehreren Zeilen je Satz). Seit #2467 gibt die Auslesung jeder erkannten Zeile ihre eigene Entnahme mit Verweis; das gilt nur noch für den Altbestand.
  - Entnahmezeilen in Dauerbelegen, deren Vorlage keinen `parentKey` trägt, etwa aus einem Import. Das Formular setzt ihn an der Zeile nach Fläche (#2812) selbst; bei einer Prozent-Entnahme setzt ihn die Datenmigration der Vorlagen mit Prozentwert (#1975), der Lauf macht daraus `parent_id`.
  - Belege, die im bisherigen Aufteilungsformular gespeichert werden: Es kennt den Verweis nicht, die Beträge bleiben.
- **Nicht nach außen:** REST-API, `belege.csv` und der Feldvertrag der Belegvorlagen geben den Verweis nicht aus.

### Nachtrag (26. Dezember 2026): das Jahresarchiv nennt den Verweis

`belege/positionen.csv` im Jahresarchiv gibt den Verweis als Nummer der Position aus („Gehört zu Position“). Ohne ihn ließe sich in einer Prüfung nicht sagen, zu welcher Ausgabe ein Privatanteil gehört. `belege.csv`, REST-API und Feldvertrag bleiben ohne Verweis.
