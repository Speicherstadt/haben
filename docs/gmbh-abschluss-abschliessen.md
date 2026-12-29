---
title: "Jahr abschließen bei GmbH und UG"
description: >-
  Was Haben vor dem Abschluss prüft, wann es die fehlende AfA mitbucht und warum der Abschluss endgültig ist.
---

# Jahr abschließen

Wenn die Steuerberatung den Abschluss freigegeben hat, schließt der Knopf **‹Jahr› abschließen** (etwa „2025 abschließen“) im Abschnitt **Jahr abschließen** das Jahr ab, nach einer Rückfrage mit Häkchen. Vorher muss das Jahr vorbei sein.

> [!WARNING]
> Der Abschluss ist endgültig. Die Datenbank lehnt danach jede Buchung für dieses Jahr ab, auch eine Gegenbuchung. Fehler im abgeschlossenen Jahr korrigiert ihr im laufenden Jahr, wie es das Handelsrecht vorsieht.

## Was Haben vorher prüft

- Die AfA aller Anlagen ist gebucht und jeder Abschreibungsplan berechenbar. Fällt für das Jahr keine Steuer an, kann der Abschluss sie [mitbuchen](#fehlende-afa-mit-dem-abschluss-buchen).
- Jeder Beleg mit Datum im Jahr ist gebucht.
- Für jeden Monat, den **Monat abrechnen** rechnen kann, liegt ab dem ersten festgeschriebenen Monat eine gültige, festgeschriebene und gebuchte Lohnabrechnung vor. Bearbeitbare Entwürfe sperren immer.
- Die Vortragskonten sind ausgeglichen, die Saldenvortragskonten 9000 bis 9009 zusammen.
- Jedes Konto mit Saldo ist der Bilanz oder GuV zugeordnet, und Aktiva und Passiva stimmen überein.

## Offene Punkte

Unter **Offene Punkte** stehen:

- die sperrenden Fehler, mit „Vor dem Abschluss:“ davor;
- fehlende AfA, die der Abschluss [mitbucht](#fehlende-afa-mit-dem-abschluss-buchen); sie sperrt nicht;
- als Hinweis, ohne zu sperren, Lohnmonate, die Haben nicht rechnen kann oder die als [Kein Lohn in Haben](lohn-mitarbeiter.md#kein-lohn-in-haben) vermerkt sind; eine externe Abrechnung prüft Haben nicht;
- ebenso als Hinweis AfA und Privatnutzung früherer Jahre, die sich [nicht mehr buchen lassen](anlagen-buchen.md#gesperrte-jahre).

Bilanzfehler sperren auch das Senden der E-Bilanz und, solange das Jahr offen ist, der Körperschaft- und Gewerbesteuererklärung; in einem abgeschlossenen Jahr stehen sie bei den Erklärungen als Hinweis.

## Fehlende AfA mit dem Abschluss buchen

Lässt sich das Jahr schon buchen ([ab dem letzten Monat des Wirtschaftsjahres, kein früheres Jahr zuerst zu buchen](anlagen-buchen.md#wann-es-geht)), steht unter **Offene Punkte** derselbe Knopf **AfA … buchen** wie unter Anlagen, sonst ein Link dorthin.

Der Abschluss bucht die AfA mit, wenn

- das Jahr vorbei und [kein früheres Jahr zuerst zu buchen](anlagen-buchen.md#wann-es-geht) ist,
- Hebesatz und Verlustvorträge gespeichert sind und für das Jahr weder Körperschaft- noch Gewerbesteuer anfällt, etwa im Verlustjahr,
- kein Verlustrücktrag angegeben ist und
- keine Steuerrückstellung für das Jahr gebucht ist.

Die Rückfrage nennt dann Zahl der Anlagen, Summe und den Restbuchwert von Abgängen, und **AfA buchen und ‹Jahr› abschließen** bucht und schließt in einem Schritt. Geht dabei etwas schief, ist auch die AfA nicht gebucht.

Bilanz und GuV auf der Seite enthalten sie erst nach dem Buchen. Wollt ihr sie vorher sehen oder E-Bilanz und Erklärungen vorab prüfen, bucht zuerst nur die AfA.

## Reihenfolge, wenn Steuern anfallen

1. Bucht zuerst die AfA.
2. Danach die [Rückstellungen](gmbh-abschluss-steuern.md).
3. Schließt erst dann ab.

Die AfA mindert den Gewinn und damit die Steuern, und nach dem Abschluss lässt sich eine zu hohe Rückstellung nicht mehr ändern.

- **Rückstellung schon gebucht:** [Storniert](buchhaltung-manuell.md) sie und bucht sie nach der AfA neu; eine zu hohe Rückstellung mindert Haben nicht von selbst.
- **Verlustrücktrag angegeben:** Prüft ihn nach der AfA, denn mit dem Verlust ändert sich auch, was sich zurücktragen lässt.

## Wie der Abschluss geprüft wird

Haben gleicht jede Buchung samt Zeilen mit ihrem versiegelten Dokument ab. Stimmt etwas nicht, bleibt das Jahr offen. Prüft dann das [Änderungsprotokoll](buchhaltung-siegel.md).

Im Änderungsprotokoll stehen die Anzahl der Buchungen und ein Prüfwert über ihre Dokumente. Beim Öffnen der Seite wiederholt Haben den Abgleich, prüft Anzahl und Prüfwert und zeigt, ob es den Abschluss bestätigen kann.

Bei älteren Abschlüssen prüft Haben den bisherigen Wert einmal beim Update und protokolliert die Umstellung. Der ursprüngliche Prüfwert bleibt erhalten. Stimmt er nicht mit den Buchungen überein, kann Haben den Abschluss nicht bestätigen.
