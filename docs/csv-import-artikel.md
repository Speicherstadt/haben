---
title: "CSV-Import: Artikel anlegen und aktualisieren"
description: >-
  Artikel per CSV übernehmen oder vorhandene aktualisieren: Dublettenregeln, Spaltennamen, Preise, Steuersatz
  und Folgen für Rabatte.
---

# Artikel

So läuft der Import mit Vorschau und Dubletten: [CSV-Import](csv-import.md#so-gehst-du-vor).

Unter **Vorhandene Artikel** ist **Vorhandene überspringen** voreingestellt: Wie bei den anderen Importarten bleiben gefundene Artikel unverändert. Mit **Vorhandene aktualisieren** ordnet Haben eine Zeile mit Artikelnummer dem bestehenden Artikel mit derselben Nummer zu, auch wenn dieser archiviert ist.

Der Archivierungsstatus bleibt dabei unverändert. Die Vorschau zeigt dann **Neu**, **Geändert**, **Unverändert**, **Dublette** oder **Fehler** und nennt bei Änderungen die abweichenden Importfelder.

Ohne Artikelnummer bleibt die bisherige Dublettenregel über die Bezeichnung bestehen; Haben aktualisiert einen solchen Artikel nicht automatisch. Doppelte Artikelnummern in einer Datei und Nummern, die im Katalog nicht eindeutig sind, sind Fehler.

Beim Aktualisieren schreibt Haben nur die Felder aus der Datei; Angaben wie **Kosten für § 35a EStG** bleiben erhalten. Bereits in Rechnungen übernommene Positionen ändert ein Artikelimport nicht.

Liegt der neue Einzelpreis unter einem festen [Kundenrabatt](rechnungen-artikel.md#rabatte-je-kunde), passe vor dem Import den Rabatt am Artikel an oder entferne ihn. Dasselbe gilt für einen festen Arbeitsanteil nach § 35a EStG.

Wechselt mit dem Preis die Preisart, bleibt der Betrag derselbe Teil des Preises. Scheitert ein Artikel, übernimmt Haben die ganze Datei nicht und nennt Zeile und Artikel.

| Feld | Spaltennamen, die Haben vorschlägt | Prüfung |
| --- | --- | --- |
| Artikelnummer | Artikelnummer, Art.-Nr., Produktnummer | |
| Bezeichnung | Bezeichnung, Titel, Artikelname, Name | Pflicht |
| Beschreibung | Beschreibung, Langtext | Mehrzeilig, bis 2000 Zeichen; der Text zur Position |
| Bezeichnung englisch | Bezeichnung englisch, Bezeichnung EN, Englische Bezeichnung | Für [Rechnungen auf Englisch](rechnungen-ausland.md#rechnungen-auf-englisch); leer ist die deutsche |
| Beschreibung englisch | Beschreibung englisch, Beschreibung EN, Englische Beschreibung | Mehrzeilig, bis 2000 Zeichen; leer ist die deutsche |
| Einheit | Einheit, Mengeneinheit | Std., Tag, Monat, Stk., Psch. oder km, auch ausgeschrieben („Stunde“, „Stück“, „pauschal“), oder eine [eigene Einheit](rechnungen-artikel.md#eigene-einheiten) mit ihrer Bezeichnung; eine neue legst du vor dem Import an. Leer ist Stück |
| Nettopreis | Nettopreis, Preis netto, Einzelpreis, Preis | |
| Bruttopreis | Bruttopreis, Preis brutto | Nur ohne Nettopreis: dann ein Artikel mit Endpreis |
| Steuersatz | Umsatzsteuer, Steuersatz, Steuerart, USt, MwSt | Pflicht, ohne stille Vorgabe: Kleinunternehmer brauchen 0 %, alle anderen meist 19 % |
| Notiz | Notiz, Bemerkung | |

Die Vorgabe **Kosten für § 35a EStG** kennt der Import nicht; importierte Artikel kommen als „Material und Sonstiges“ an. Arbeit, Maschinen und Fahrt oder einen Arbeitsanteil stellst du danach im Artikel ein ([Arbeits-, Maschinen- und Fahrtkosten](rechnungen-steuerhinweise.md#arbeits--maschinen--und-fahrtkosten--35a-estg)).

Die Namen folgen der [Mustervorlage für Produkte und Services](https://help.lexware.de/de-form/articles/548269-produkte-und-services-per-csv-datei-importieren) von Lexware Office. Deren Spalte „Verkaufspreis“ ist netto oder brutto, je nachdem, was in Lexware Office unter den Allgemeinen Einstellungen steht.

Haben ordnet sie deshalb nicht selbst zu; du wählst sie in der Vorschau als Netto- oder Bruttopreis.

Stehen Netto- und Bruttopreis da, wie im Export von Lexware Office, gilt der Nettopreis, und der Bruttopreis muss auf einen Cent genau dazu passen. Sonst wäre unklar, welcher stimmt, und Haben übernimmt die Zeile nicht.

Artikel aus FastBill und sevDesk holt Haben ohne Datei über die API, siehe [Umzug aus FastBill](fastbill.md#artikel) und [Umzug aus sevDesk](sevdesk-kontakte.md#artikel); aus Lexware Office über die API oder die Sicherung aus der Web-Oberfläche ([Umzug aus Lexware Office](lexoffice.md#drei-wege)); aus Papierkram über den Jahres-ZIP ([Papierkram](papierkram-abbildung.md#artikel)).
