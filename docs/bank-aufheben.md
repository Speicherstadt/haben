---
title: "Zuordnung aufheben oder Umsätze verrechnen"
description: >-
  Falsche Zuordnung im Bankabgleich zurücknehmen, mit dem richtigen Tag für die Steuer, und gegenläufige Umsätze
  verrechnen.
---

# Zuordnung aufheben

Unter **Zugeordnet** steht neben jeder Zuordnung **Aufheben**, bei einer Aufteilung **Aufteilung aufheben** für alle Teile.

- **Tag der Aufhebung:** Der Dialog fragt danach; vorbelegt ist der Buchungstag der Zahlung, solange deren Zeitraum nicht gemeldet ist, sonst heute. Er darf nicht in der Zukunft und nicht vor der Zuordnung liegen.
- **Gegenbuchung:** Haben löscht nichts, sondern bucht an diesem Tag die ursprüngliche Buchung mit vertauschten Seiten zurück („Storno: …“).
- **Danach:** Die aufgehobene Zuordnung bleibt durchgestrichen sichtbar, der Betrag ist wieder offen.

Eine Aufhebung in einem schon gemeldeten Zeitraum bleibt erlaubt. Die Gegenbuchung wirkt an ihrem Tag, die abgegebene Voranmeldung ändert sich nicht nachträglich.

Liegt die Zahlung in einem abgeschlossenen Jahr, lehnt Haben die Aufhebung ab. Korrigiere dann mit einer Buchung im offenen Jahr, etwa einer Stornorechnung oder einer Direktbuchung auf die betroffene Kategorie.

## Welcher Tag ist richtig?

Zwei Fälle sind zu unterscheiden.

**Die Bemessungsgrundlage ändert sich nachträglich**, etwa durch Rückzahlung, Storno oder Ausfall. Dann greift [§ 17 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html), und die Berichtigung gehört in den Zeitraum, in dem die Änderung eintritt. Dafür ist der Tag der Aufhebung richtig.

**Die Zuordnung war von Anfang an falsch**, etwa auf die falsche Rechnung oder ohne jede Kundenzahlung. Bei Ist-Versteuerung entsteht die Steuer mit der Vereinnahmung ([§ 13 Abs. 1 Nr. 1 Buchstabe b UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)). Soll die Berichtigung unmittelbar im Monat der Zahlung wirken, wähle bei der Aufhebung den Tag der Zahlung.

Bei einer bereits abgegebenen fehlerhaften Anmeldung gilt [§ 153 Abs. 1 AO](https://www.gesetze-im-internet.de/ao_1977/__153.html).

Ordnest du einen aufgehobenen Betrag unter **Aufgehobene Zuordnung** erneut zu, bucht Haben ihn zum Tag der Aufhebung: Wird eine März-Zahlung im Juli aufgehoben und derselben Leistung neu zugeordnet, gleichen sich die beiden Juli-Buchungen aus. Einen bisher freien Teil buchst du über **Noch nie zugeordnet** zum Buchungstag des Umsatzes.

Beim [Stornieren eines Belegs](belege-stornieren.md) kann Haben dessen Bankzuordnungen in derselben Aktion aufheben.

## Gegenläufige Umsätze verrechnen

Manche Umsätze heben sich auf, ohne dass Geld fließt: Bei einer Kartenprüfung bucht etwa PayPal 1,00 € ab und am nächsten Tag wieder zurück. Solche Paare verrechnest du miteinander, ohne Buchung.

1. Einen der beiden Umsätze links anklicken. Gibt es auf demselben Konto einen ganz offenen Umsatz mit genau dem umgekehrten Betrag, steht rechts am Pfeil neben dem Hauptknopf **Mit Gegenumsatz verrechnen**.
2. Unter **Gegenumsatz** den passenden wählen; der zeitlich nächste steht oben.
3. Unter **Notiz** den Grund eintragen, etwa „PayPal-Autorisierung mit automatischer Rückbuchung“. Ohne Notiz geht es nicht.
4. **Verrechnen** klicken. Beide Umsätze stehen danach in der Liste als „Verrechnet“ unter **Zugeordnet**, rechts unter **Verrechnet** mit Gegenumsatz und Notiz.

<!-- Trennt die Listen -->
- Voranmeldung, EÜR, Journal und DATEV-Export bleiben unverändert; die Verrechnung steht im [Änderungsprotokoll](buchhaltung-unveraenderbar.md#änderungsprotokoll) und im [Jahresexport](exporte-jahresarchiv.md#jahresexport).
- Es geht nur mit zwei Umsätzen auf demselben Konto, die zusammen genau 0,00 € ergeben und beide ohne Zuordnung sind.
- **Aufheben** neben der Verrechnung macht beide wieder offen, außer beim [Storno eines Umsatzes von Hand](bank-von-hand.md#stornieren); die aufgehobene Verrechnung bleibt durchgestrichen sichtbar.

Einen einzelnen Umsatz ohne Gegenstück verrechnet Haben nicht: Was Geld bewegt, wird zugeordnet oder [direkt gebucht](bank-direkt-buchen.md). Umsätze zwischen zwei eigenen Konten sind [Geldtransit](bank-vorschlaege-ohne-rechnung.md).
