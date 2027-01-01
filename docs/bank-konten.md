---
title: "Bankkonten in Haben: Kacheln, Status, Verbindungen"
description: >-
  Konten unter Bank im Blick: Saldo, Status wie Veraltet oder Abgelaufen, Verbindungen und Abrufprotokoll unter
  Einstellungen.
---

# Konten und Verbindungen

Oben stehen die laufenden Konten als Kacheln mit Name, Zeitpunkt des letzten Stands, Saldo und offenen Umsätzen. **Alle Konten** nennt die Summe, wenn jedes Konto einen vollständigen Saldo hat.

**Ohne vollständigen Saldo:** Ein Zahlungsdienstleister ohne [Anfangsbestand](bank-auszahlungen.md#saldo-und-anfangsbestand) zeigt auf der Kachel „Summe seit …“. Ein Bankkonto ohne Salden im Auszug hat erst mit [Anfangsbestand](bank-von-hand.md#anfangsbestand) einen Saldo.

**Kein Kontostand im letzten Abruf:** Nennt der letzte Abruf oder die letzte Datei keinen, gilt der letzte Kontostand, den die Bank genannt hat:

| Auf der Kachel | Bedeutung |
| --- | --- |
| Stand 14.12. | Seitdem kam kein Umsatz dazu. |
| Bankstand 14.12. + Umsätze | Haben hat die Umsätze danach eingerechnet, ohne vorgemerkte und ohne solche mit offenem [Dublettenverdacht](bank-dubletten.md). |
| Auszug fehlt, Stand 14.12. | Danach fehlen Tage, die kein Import enthält, oder eine Datei war gefiltert. Haben rechnet nicht weiter, bis du den fehlenden Auszug importierst oder die Bank wieder einen Kontostand nennt. **Alle Konten** nennt so lange keine Summe. Fehlt der Auszug bei einem stillgelegten Konto, steht das über dessen Umsätzen. |

Ein Umsatz vom Tag des Kontostands oder davor zählt nur mit, wenn ihn ein späterer Import derselben Art bringt. Bringt ihn ein anderer, etwa eine Datei nach dem Abruf, geht Haben davon aus, dass er im Kontostand schon steckt.

Nennt eine Datei keinen Zeitraum, etwa von N26 oder C24, zählt sie ab ihrem ersten Umsatz. Lag davor ein Tag ohne Umsatz, steht dort deshalb auch **Auszug fehlt**; exportiere so weit zurück, dass der erste Umsatz spätestens am Tag nach dem letzten Kontostand liegt.

## Beim Öffnen und im Seitenkopf

**Beim Öffnen:** Ab zwei Konten zeigt **Bank** alle. Soll stattdessen immer ein Konto ausgewählt sein, wähle unter **Einstellungen › Bank** an seiner Zeile **⋯ › Beim Öffnen von Bank zeigen**; derselbe Punkt nimmt die Wahl zurück. Die Wahl gilt für alle Benutzer.

Ein Link auf ein Konto oder auf **Alle Konten** geht vor; ein Link auf einen Umsatz eines anderen Kontos zeigt **Alle Konten**. Stilllegen oder Ausschließen nimmt die Wahl zurück.

**Seitenkopf:** Rechts steht zum gewählten Konto, woher der Stand kommt („FinTS · heute 06:00“), daneben **Jetzt abrufen** oder **Datei importieren** und unter **⋯** alles Weitere.

Wo Haben keine Datei annimmt, steht dort bei Google Play und App Store **Abruf einrichten** bzw. **Verbindung bearbeiten**, bei SumUp **Umsatz eintragen …**.

## Probleme und Status

Bei einem Problem zeigt die Kachel den Status, und darunter steht, was du tun kannst. Bei Google Play, App Store, Etsy oder Amazon führt **Zur Store-Verbindung** bzw. **Zur Verbindung** direkt zu den Einstellungen. Die Umsätze eines [stillgelegten Kontos](bank-konto-entfernen.md#konto-stilllegen) öffnest du unter **Einstellungen › Bank › Stillgelegte Konten**.

| Status | Wann |
| --- | --- |
| Fehlgeschlagen | Der letzte Abruf über FinTS, Enable Banking, Vivid, Stripe, PayPal, eBay, Google Play, den App Store, Etsy oder Amazon ist fehlgeschlagen. Seitenkopf und Zeile nennen bei Banken dann den letzten Import. Was du tust, steht bei [Enable Banking](bank-abruf.md#wenn-etwas-schiefgeht), [FinTS](installation-fints.md#wenn-etwas-schiefgeht) und [Vivid](installation-fints.md#kontoabruf-über-vivid). Kann Haben einen Abruf über FinTS oder Vivid nicht beginnen oder Umsätze über FinTS nicht speichern, zeigt das Konto nichts; der Grund steht dann nur in der Meldung und im [Abrufprotokoll](#abrufprotokoll), beim Speichern nach einer TAN nur in der Meldung. |
| Abgelaufen, Läuft ab | Die Zustimmung bei der Bank ist abgelaufen oder läuft in den nächsten 14 Tagen ab, ab 7 Tagen vorher hervorgehoben. |
| Freigabe nötig | Die Bank wartet bei FinTS auf eine TAN oder Freigabe in der App. |
| Konflikt | Der Abruf hat [Konflikte](bank-abruf.md#konflikt-klären), die auf deine Entscheidung warten. Bei Banken, Stripe, PayPal, eBay und Etsy geht er **Fehlgeschlagen** vor, außer FinTS oder Vivid braucht erst **Zugang ändern**. |
| Auszug fehlt | Nach dem [letzten Kontostand der Bank](#konten-und-verbindungen) fehlen Tage. **Datei importieren** ergänzt sie; überspringt Haben dabei Umsätze, weil das Konto einen Abruf hat, hilft [Trotzdem übernehmen](bank-dubletten.md#datei-und-abruf-mischen). |
| Veraltet | Seit mehr als sieben Tagen gab es weder einen Import noch einen erfolgreichen Abruf. |

Für **Veraltet** gilt bei Stores und Marktplätzen:

- Bei [Google Play und dem App Store](bank-app-stores.md) zählt auch ein erfolgreicher Abruf ohne neuen Monatsbericht.
- Bei [Etsy](bank-etsy.md#etsy-zahlungsverlauf-über-die-api) und [Amazon](bank-amazon.md#amazon-abrechnungen-über-die-sp-api) gilt dasselbe, aber erst nach dem gewählten Abrufrhythmus plus sieben Tage.

## Verbindungen

Die Zugänge zu Banken und Zahlungsdienstleistern verwaltest du unter **Einstellungen › Bank**. Die Verbindungen dort zeigen vorhandene Konten und eingerichtete Dienste, dazu Banken, deren Freigabe fehlschlug oder deren Konten du noch nicht gewählt hast; ohne Verbindungen bleibt die Liste leer.

Google Play, App Store, Etsy und Amazon stehen unter **Zahlungsdienstleister hinzufügen**.

### Alle abrufen

**Alle abrufen** ruft die Verbindungen mit Abruf am Konto nacheinander ab. Solange der Abruf läuft, sind die Aktionen für FinTS auf der Seite gesperrt.

Wartet eine FinTS-Bank auf dich, etwa auf eine TAN, hält **Alle abrufen** dort an. Nach der Freigabe oder **Abbrechen** nennt Haben die FinTS-Banken, die noch fehlen, außer denen, die erst **Zugang ändern** brauchen; du holst sie mit **Jetzt abrufen**.

Solange du einen Zugang zu FinTS einrichtest oder änderst oder eine Freigabe offen ist, ist **Alle abrufen** gesperrt. Berichte von Google Play und dem App Store holst du unter **Stores und Marktplätze**.

### Was die Seite zeigt

Banken und Zahlungsdienstleister stehen in Tabellen mit Konto, Abruf, offenen Umsätzen und Status; Konten mit Problem stehen oben. Kontostände und Dateiimport findest du nur unter **Bank**, nicht hier.

Eingerichtete **Stores und Marktplätze** stehen darunter eingeklappt. Unter den eingerichteten Stores und Marktplätzen steht das **Abrufprotokoll** als eingeklappte, höhenbegrenzte Liste aufklappbarer Zeilen; es filtert nach Zeitraum, Anbieter und Ergebnis und lädt ältere Läufe über **Mehr anzeigen** nach.

Danach folgen die [stillgelegten](bank-konto-entfernen.md#konto-stilllegen) und die [ausgeschlossenen Konten](bank-konto-entfernen.md#fremdes-konto-ausschließen). Unter den Verbindungen steht dort der Zugang der Installation zu Enable Banking und FinTS. Alte Links auf Geld › Verbindungen führen hierher.

### Abrufprotokoll

Das **Abrufprotokoll** führt je Lauf Zeitpunkt, Anbieter, Auslöser, Ergebnis und Zahl der neuen Transaktionen bzw. Kurse.

Aufgeklappt nennt es den bereinigten Fehlertext, ohne Zugangsdaten, ohne die Werte einer gescheiterten Datenbankabfrage und auf 4.000 Zeichen gekürzt, und die betroffenen Konten bzw. Amazon-Reports, bei Banken auch die nicht abgerufenen; ein Fehler von gestern bleibt dort auch nach einem gelungenen Lauf erhalten.
