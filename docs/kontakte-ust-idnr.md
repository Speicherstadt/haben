---
title: "USt-IdNr. deines Kunden beim BZSt bestätigen"
description: >-
  Wann Haben die USt-IdNr. beim Bundeszentralamt für Steuern prüft, was als Nachweis gespeichert wird und was du bei Fehlern tust.
---

# USt-IdNr. bestätigen

So weist du nach, dass die USt-IdNr. eines [Kontakts](kontakte.md) gültig ist.

## Warum bestätigen

Für innergemeinschaftliche Lieferungen muss die USt-IdNr. des Kunden gültig sein ([§ 6a Abs. 1 Satz 1 Nr. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__6a.html)).

Bei Reverse Charge gilt der Kunde mit ihr als Unternehmer, wenn du sie samt Name und Anschrift hast bestätigen lassen (UStAE 3a.2 Abs. 9 Sätze 4 und 5).

Das tut das Bundeszentralamt für Steuern (BZSt) im Bestätigungsverfahren ([§ 18e UStG](https://www.gesetze-im-internet.de/ustg_1980/__18e.html)); Haben fragt es über dessen [eVatR-Schnittstelle](https://api.evatr.vies.bzst.de/api-docs).

Die Karte **Bestätigung beim BZSt** auf der Detailseite zeigt:

- die letzte Antwort zur Nummer,
- bei gültiger Nummer den Vergleich von Name, Straße, PLZ und Ort (**Stimmt**, **Stimmt nicht**, **Nicht angefragt** oder **Nicht mitgeteilt**),
- darunter alle Abfragen, jede mit einem **PDF** für Ablage oder Außenprüfung.

## Wann Haben fragt

- nach dem Speichern unter **Kontakte**, wenn die Nummer noch nie angefragt wurde oder sich Name oder Anschrift seit der letzten Bestätigung geändert haben,
- jederzeit mit **Beim BZSt bestätigen**,
- [vor dem Festschreiben](rechnungen-steuerbehandlungen.md#bestätigung-beim-bzst) einer Rechnung mit Reverse Charge oder innergemeinschaftlicher Lieferung,
- [vor dem Buchen](belege-erwerb.md#ust-idnr-des-lieferanten-bestätigen) eines Belegs mit § 1a oder § 13b für eine EU-Leistung,
- in der [Zusammenfassenden Meldung](umsatzsteuer-zm.md#vorprüfung-der-zm).

Erst fragt Haben einfach, ob die Nummer gültig ist, dann mit Name und Anschrift (qualifiziert), wie es die [FAQ des BZSt](https://www.bzst.de/DE/Unternehmen/Identifikationsnummern/Umsatzsteuer-Identifikationsnummer/FAQ/faq_ust_node.html) verlangen. Ans BZSt gehen deine USt-IdNr., die des Kontakts und bei der qualifizierten Abfrage Name, Straße, PLZ und Ort.

## Jeden Monat neu

Eine Nummer kann nach der Bestätigung ungültig werden, und eine Bestätigung erst nach dem Umsatz genügt nicht (UStAE 6a.8 Abs. 6).

Haben fragt deshalb jede USt-IdNr. aus Rechnungen mit Reverse Charge oder innergemeinschaftlicher Lieferung der letzten 12 Monate erneut, wenn die letzte Antwort älter als 30 Tage ist.

Ist eine Nummer nicht mehr gültig, steht das unter **Zu erledigen** und in der nächsten [Erinnerung per E-Mail](fristen.md#erinnerungen-per-e-mail).

## Nachweis

Jede Antwort speichert Haben unverändert mit Zeitpunkt, gesendeten Angaben und dem empfangenen Datensatz; dieser ist der Nachweis der qualifizierten Abfrage (UStAE 18e.1 Abs. 2 Sätze 3 bis 5).

Eine schriftliche Bestätigung verschickt das BZSt nicht, rückwirkend bestätigt es nichts. Die Antworten lassen sich nicht ändern oder löschen und stehen im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport).

Das PDF in der Karte ist keine Bestätigung des BZSt.

## Wenn etwas schiefgeht

| Status | was du tust |
| --- | --- |
| Dienst nicht erreichbar oder Fehler beim BZSt | später erneut **Beim BZSt bestätigen**; Haben speichert nichts |
| Höchstzahl qualifizierter Abfragen erreicht | es bleibt bei der einfachen Bestätigung; später erneut fragen |
| Nummer syntaktisch falsch oder ungültig | Nummer beim Kunden erfragen und korrigieren |
| Karte sagt, deine USt-IdNr. fehlt | in den [Firmendaten](einrichtung-firmendaten.md#firmendaten) eintragen |
| Kontakt in einem Dialog, Import oder per API angelegt | auf der Detailseite **Beim BZSt bestätigen** |

Deutsche Nummern bestätigt das BZSt nicht. Mit `HABEN_EVATR=off` ([Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen)) fragt Haben nie.
