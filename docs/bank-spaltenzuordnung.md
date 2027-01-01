---
title: "Kontoauszug einer anderen Bank: Spalten zuordnen"
description: >-
  CSV-Kontoauszüge von Banken ohne eigenes Format in Haben importieren: Spalten einmal zuordnen, Vorschau, gespeichert je Konto.
---

# Andere Banken: Spalten zuordnen

Erkennt Haben eine CSV nicht, meldet es „Haben kennt diese Bank nicht“ mit dem Knopf **Spalten zuordnen**.

Im Dialog wählst du das **Konto**; die Datei nennt keine eigene IBAN, Konten von Zahlungsdienstleistern stehen nicht zur Wahl. Kopfzeile, Spalten und Zahlenformat schlägt Haben vor:

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen. Prüfe in der Vorschau vor dem Import, ob Ausgänge ein Minus tragen; darüber steht, wie viele Ausgänge und Eingänge es sind.

## Die Spalten

- **Buchungstag und Betrag** sind Pflicht. Der Betrag steht in einer Spalte mit Vorzeichen, in einer Spalte ohne Vorzeichen mit der [Richtung](bank-vorzeichen.md) daneben oder in zwei Spalten für [Soll und Haben](bank-vorzeichen.md).
- **Gegenseite:** Name, IBAN und Verwendungszweck. Eine IBAN übernimmt Haben nur mit gültiger Prüfziffer.
- **Weitere Spalten** (Wertstellung, Währung, Buchungsart, Referenz), **Kopfzeile** und **Zahlenformat** (`1.234,56` oder `1,234.56`) sind eingeklappt. Als Kopfzeile schlägt Haben die erste Zeile ohne Datum mit den meisten gefüllten Zellen vor, auch hinter einem Kopfblock wie „Umsätze Girokonto“ oder „Zeitraum …“.

Jede Auswahl zeigt neben dem Spaltennamen einen Wert aus der Datei, die Vorschau darüber rechnet nach jeder Änderung neu.

Zeilen mit Fehlern übernimmt Haben nicht; sie stehen in der Vorschau oben und nach dem Import als Hinweis, ab der 101. nur noch als Anzahl. Das sind etwa ein Kontostand am Ende der Datei, eine letzte Zeile, in der die Datei abbricht (ist die Datei vollständig, füge am Ende einen Zeilenumbruch an), eine Zeile mit Soll und Haben zugleich, ein Minus unter „Haben“, eine fehlende oder unbekannte Richtung, ein Betrag von 0,00 € und eine andere Währung als Euro: Bankkonten führt Haben nur in Euro.

Stimmt die Zahl der Ausgänge und Eingänge nicht, siehe [Richtung und Vorzeichen](bank-vorzeichen.md).

## ING Business

Die Umsatzübersicht von ING Business erkennt Haben an der Kopfzeile und füllt die Zuordnung vor; das Konto wählst du selbst. Nimm den Export **für DATEV**:

- **Betrag** aus „Umsatz“. Die **Gegenseite** belegt Haben nicht vor: Bei Abbuchungen steht in „Auftraggebername 1“ offenbar die eigene Seite.
- **Verwendungszweck** aus „Verwendungszweck 1“ bis „14“ in der Reihenfolge der Nummern. Die Bank bricht den Zweck nach fester Länge um, auch mitten im Wort; Haben setzt die Felder ohne Trenner zusammen.
- **Fremde Währung:** Haben liest „Umsatz“ und „Währung“, nicht „Ursprungsbetrag“. Eine Zeile mit einer anderen Währung als Euro übernimmt es nicht.

Den Export **für sevDesk/Lexware** erkennt Haben auch. Den Verwendungszweck liest es dort aus einer Spalte; die Gegenseite steht je nach Richtung in einer anderen Spalte, eine IBAN fehlt.

## Nach dem Import

- **Gespeichert am Konto:** Der nächste Export mit genau derselben Kopfzeile geht ohne Dialog durch, wenn du ihn direkt in dieses Konto importierst ([So gehst du vor](bank-import.md#so-gehst-du-vor)); [Dubletten](bank-dubletten.md#dubletten) erkennt Haben wie bei jeder anderen Datei.
- **Zuordnung ändern** in der Meldung eines solchen Imports öffnet den Dialog mit der gespeicherten Zuordnung; eine geänderte gilt ab diesem Import.

    - Lädt die Kontenliste dabei noch, trägt Haben die gespeicherte Zuordnung nach und wählt das Konto, falls das Feld leer blieb.
    - Änderst du vorher selbst Konto, Kopfzeile, eine Spalte, das Vorzeichen oder das Zahlenformat, lädt Haben die gespeicherte Zuordnung nicht mehr nach; beim Import ersetzt das, was im Dialog steht, die gespeicherte.
- **Anderes Konto wählen:** Hat es eine Zuordnung für diese Kopfzeile, gilt sie. Sonst beginnt der Dialog wieder mit dem Vorschlag; ändert sich dadurch etwas, steht das unter **Konto**. Vom vorigen Konto bleibt nur, was du selbst geändert hast, und was dazugehört:
    - Hast du Betrag, Richtung, Soll, Haben, **Vorzeichen umkehren** oder das Zahlenformat geändert, bleibt all das wie vor dem Wechsel.
    - Würde Haben für ein anderes Feld eine schon vergebene Spalte vorschlagen, bleibt auch dieses, wie es war; gehört es zum Betrag, dann mit allem aus dem ersten Punkt.
    - **Vorzeichen umkehren** aus der Zuordnung des vorigen Kontos bleibt also nur zusammen mit dem Betrag; dann steht am Haken, woher er kommt.
- **Dubletten nach einer Änderung:** Änderst du Buchungstag, Betrag, Richtung, Vorzeichen, IBAN, Verwendungszweck oder Zahlenformat, erkennt Haben schon importierte Umsätze nicht mehr als Dubletten; der Dialog weist darauf hin, bei Richtung und Vorzeichen mit einer eigenen Warnung.
- **Richtung oder Vorzeichen nachträglich geändert:** siehe [Mit falschem Vorzeichen importiert](bank-vorzeichen.md#mit-falschem-vorzeichen-importiert).
- **Neue Spalten der Bank:** Haben meldet wieder „Haben kennt diese Bank nicht“, und du ordnest neu zu.
- **Keine Salden:** Die [Saldenprüfung](bank-dubletten.md#saldenprüfung) entfällt.
