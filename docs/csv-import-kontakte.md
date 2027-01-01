---
title: "CSV-Import: Kontakte"
description: >-
  Welche Spalten der Import für Kontakte erkennt, wie Haben jedes Feld prüft und was er nicht übernimmt, mit
  Vorlagen von Lexware Office.
---

# Kontakte

So läuft der Import mit Vorschau und Dubletten: [CSV-Import](csv-import.md#so-gehst-du-vor).

| Feld | Spaltennamen, die Haben vorschlägt | Prüfung |
| --- | --- | --- |
| Kundennummer | Kundennummer, Kundennr | Leer: Bei Kunden vergibt Haben die nächste, wenn unter Einstellungen ein Format steht ([Kontakte](kontakte-felder.md#kundennummern-automatisch)) |
| Lieferantennummer | Lieferantennummer, Lieferantennr | |
| Debitor | Debitorennummer, Debitor, Debitorenkonto | DATEV-Personenkonto, nur Ziffern, 10000 bis 69999 ([Kontakte](kontakte-felder.md#datev-nummer-vergeben)); macht wie die Kundennummer zum Kunden |
| Kreditor | Kreditorennummer, Kreditor, Kreditorenkonto | DATEV-Personenkonto, nur Ziffern, 70000 bis 99999; macht wie die Lieferantennummer zum Lieferanten |
| Firma | Firmenname, Firma, Unternehmen, Name | Fehlt sie, gilt „Vorname Nachname“; ohne beides ist die Zeile fehlerhaft |
| Vorname, Nachname | Vorname, Nachname | |
| Adresszusatz, Straße, PLZ, Ort, Land | Adresszusatz, Zusatz, Straße, PLZ, Ort, Land, auch „Straße (Rechnungsadresse)“ … und „Straße 1“ … wie bei Lexware Office | In Deutschland, also auch bei leerem Land, hat die PLZ fünf Ziffern, wie im Formular; sonst ist die Zeile fehlerhaft. Land siehe [Werte](csv-import.md#werte). Die Lieferadresse („… (Lieferadresse)“, „Straße 2“ …) übernimmt Haben nicht |
| E-Mail | E-Mail, Email, E-Mail-Adresse, Geschäftlich (E-Mail), E-Mail 1 | Mehrere Adressen mit Komma oder Semikolon, höchstens fünf; die Adressen bekommen den Zweck **Allgemein** (wie das Feld `email` der API) |
| Telefon | Telefon, Telefonnummer, Rufnummer, Geschäftlich (Rufnummer), Telefon 1 | Ziffern, Leerzeichen und `+ ( ) / - .`, wie im Formular; ein `'` am Anfang, mit dem die Exporte von Haben und sevDesk Telefonnummern als Text kennzeichnen, fällt weg |
| USt-IdNr. | USt-IdNr., USt-ID, Umsatzsteuer-ID, Umsatzsteuer ID, Umsatzsteuernummer | Form wie `DE123456789`; die deutsche auch mit Prüfziffer (ISO 7064) und ohne 0 nach `DE`. Ob sie erteilt ist, bestätigt das BZSt auf der [Detailseite des Kontakts](kontakte-ust-idnr.md#ust-idnr-bestätigen); der Import fragt nicht an |
| IBAN | IBAN | Prüfziffer nach ISO 13616; Leerzeichen fallen weg |
| Leitweg-ID | Leitweg-ID | |
| Rolle | Rolle, Typ, Kontaktart | „Kunde“, „Lieferant“ oder beides. Ohne Spalte: Lieferant, wenn nur eine Lieferantennummer oder ein Kreditor dasteht, beides bei Nummern für beide Rollen, sonst Kunde. Hat die Datei eine Spalte Lieferantennummer, aber keine Kundennummer (Lieferanten-Vorlage von Lexware Office), ist auch eine Zeile ohne Nummer ein Lieferant |
| Tags | Tags, Tag, Schlagwörter | Mehrere mit Komma getrennt, wie in `stammdaten/kontakte.csv` im [Jahresexport](exporte-jahresarchiv.md#jahresexport). Fehlende [Tags](kontakte.md#tags) legt Haben an. Einen Namen über 40 Zeichen kürzt Haben, mit Hinweis in der Vorschau |

Rechnungsformat, Sprache und Skonto übernimmt Haben nicht; sie stehen wie bei einem neuen Kontakt auf „wie in den Einstellungen“, Deutsch und der Vorgabe aus den Firmendaten.

Die Namen folgen der [Mustervorlage für den Kontaktimport](https://help.lexware.de/de-form/articles/548267-anleitung-zum-import-von-kontakten-kunden-und-lieferanten) und dem [Kontakt-Export](https://help.lexware.de/de-form/articles/548116-kontakte-beim-account-wechsel-ubertragen-export-und-import-in-lexware-office) von Lexware Office und den Feldern der Lexware-API (`companyName`, `firstName` …).
