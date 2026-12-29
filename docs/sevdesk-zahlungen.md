---
title: "sevDesk: Zahlungen, Stornos und Bankbestand"
description: >-
  Zahlungsstand und Korrekturen aus sevDesk, nachgetragene Zahlungen, stornierte Rechnungen, Bankumsätze und
  der Anfangsbestand der Konten.
---

# Zahlungen und Bank

## Zahlungen

Haben übernimmt den Zahlungsstand und die Einzelzahlungen, die sevDesk einem Bankumsatz zugeordnet hat.

Dazu kommen aus dem Statusverlauf des Belegs Zahlungen ohne Bankumsatz („ohne Bankumsatz“) und die Korrekturen, mit denen sevDesk eine Differenz zur Zahlung erklärt. Eine Zahlung, die im Statusverlauf und bei einem Bankumsatz steht, zählt einmal.

| Korrektur in sevDesk | Wirkung in Haben |
| --- | --- |
| Skonto, Sonstiges | Gleicht den Beleg aus, ohne als Zahlung zu zählen. Die Umsatzsteuer bzw. Vorsteuer mindert sich anteilig im Monat der letzten Zahlung ([§ 17 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)); bei Ist-Versteuerung zählt ohnehin nur der gezahlte Betrag. |
| Kosten des Geldverkehrs | Keine: sevDesk legt dafür einen eigenen Beleg „… Transaktionsgebühr“ an, der als Ausgabe zählt. |
| Teilzahlung | Keine: Der Rest bleibt offen. |
| Mahngebühr | Der Teil der Zahlung ist kein Entgelt und ändert die Umsatzsteuer nicht (UStAE 1.3 Abs. 6). |
| Kursschwankung | Der Teil der Zahlung ist kein Entgelt. Die Umsatzsteuer bleibt beim Betrag des Belegs in Euro, wie sevDesk ihn umgerechnet hat. Bei Ist-Versteuerung rechnet [§ 16 Abs. 6 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__16.html) eine Rechnung in fremder Währung eigentlich zum Kurs im Monat der Zahlung um. |
| Teil einer Sammelbuchung | Keine. |

Die Belegansicht zeigt jede Zahlung und die Korrekturen mit Wirkung. Ergeben sie den Zahlungsstand, zählt die Steuer bei Ist-Versteuerung im Monat der Zahlung.

Ergeben sie ihn nicht (etwa bei Verrechnung oder Zahlung und Rückbuchung), ist der Stand **unklar**: Die Übernahme als offener Posten ist gesperrt, wenn der Vorgang nicht schon vor dem Stichtag voll bezahlt war, und bei Ist-Versteuerung auch der Monatsabgleich der betroffenen Jahre.

**Nach dem Abruf bezahlt:** Führt sevDesk einen Beleg inzwischen anders, etwa als bezahlt oder nach einer aufgehobenen Zahlung wieder als offen, oder nennt es andere Zahlungen dazu, trägt **Erneut abrufen** den neuen Stand nach.

Er ersetzt den alten bei den offenen Posten, im Gesamtumsatz und in der Umsatzsteuer je Monat; bei Ist-Versteuerung zählt die Umsatzsteuer einer Rechnung dann im Monat der nachgetragenen Zahlung. Ergeben die Zahlungen den neuen Stand nicht, ist er unklar wie oben.

- Unklar bleibt auch eine teilweise erstattete Gutschrift (sevDesk nennt den Betrag nicht) und eine Teilzahlung auf einen Beleg, dessen Betrag du in sevDesk nach dem Abruf geändert hast.
- Die Archivkopie bleibt unverändert. Der Nachtrag steht im Änderungsprotokoll und im Jahresexport (`lexoffice/zahlungsstand.csv`), die Belegansicht nennt sein Datum.
- Einen Beleg, den du in sevDesk löschst oder auf Entwurf zurücksetzt, nennt sevDesk nicht mehr: Sein letzter Stand bleibt.
- Ein schon übernommener offener Posten bleibt in Haben, wie er ist. War er nach dem neuen Stand schon bis zum Stichtag ganz oder teilweise bezahlt, meldet es der [Abgleich](umzug-abgleich.md#schritt-5-abgleich-je-jahr).
- Eine Sicherung aus der Web-Oberfläche trägt nur nach, wenn sie neuer ist als der Stand in Haben.

## Stornierte Rechnungen

Rechnung und Stornorechnung heben sich auf; nichts ist offen. Liegt das Storno nach dem Stichtag, war die Rechnung am Stichtag offen und steht gesperrt mit dem Grund „Storno nach dem Stichtag“.

Bei mehreren Stornorechnungen zu einer Rechnung oder einem Zahlungstag an der stornierten Rechnung bleibt der Stand unklar.

## Bankumsätze

Haben archiviert alle Bankumsätze aller Zahlungskonten, auch nicht zugeordnete, private und Umbuchungen. So lassen sich offene Zahlungen am Stichtag prüfen.

Gebucht werden sie nicht, und in den Bankabgleich kommen sie nicht. Im Jahresexport stehen sie unter `lexoffice/bankumsaetze.csv`, ohne die Tage, die Haben für dasselbe Konto selbst führt.

## Anfangsbestand der Bankkonten

Zu jedem Bankkonto in Haben, das zu einem Zahlungskonto in sevDesk passt (gleiche IBAN, bei PayPal das PayPal-Konto), zeigt der Abgleich unter **Anfangsbestand der Bankkonten** den Stand in sevDesk am [Stichtag](umzug-offene-posten.md#stichtag) neben dem Stand, mit dem Haben das Konto führt.

Den Stand in sevDesk rechnet Haben aus den Umsätzen; ein Kontostand der Bank ist das nur, wenn sevDesk alle Umsätze seit der Eröffnung des Kontos kennt.

| Ergebnis | Was du tust |
| --- | --- |
| **Passt** | Nichts |
| **Weicht ab** | Den Kontoauszug zum Stichtag prüfen |
| **Unsicher**, mit Grund (frühe Umsätze fehlen, Fremdwährung, kein Anfangssaldo in Haben …) | Den Kontoauszug zum Stichtag prüfen |

**Bestätigen** übernimmt den Stand aus sevDesk, **Betrag festlegen** den vom Kontoauszug (bei Fremdwährung in Euro zum Stichtag). Gebucht wird nichts. Ohne Kontoauszug mit Salden rechnet Haben den Saldo des Kontos aus diesem Stand und den Umsätzen danach, außer bei einem Privatkonto ([Anfangsbestand](bank-von-hand.md#anfangsbestand)).

Bei GmbH und UG schlägt Haben den Bestand in der [Eröffnungsbuchung](gmbh-abschluss-eroeffnung.md#saldenvortrag-und-eröffnung-gmbh-und-ug) vor, private Konten nicht; **In die Buchung übernehmen** ergänzt das Formular, gebucht wird erst mit **Buchen**. Steht schon eine Eröffnung aus dem DATEV-Stapel, entfällt der Vorschlag.
