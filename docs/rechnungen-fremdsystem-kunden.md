---
title: "Sammelkontakt und erhaltene Gutschrift"
description: >-
  Beim Übernehmen fremder Rechnungen viele Privatkunden unter einem Sammelkontakt führen und Gutschriften, mit denen Kunden abrechnen, erfassen.
---

# Sammelkontakt und erhaltene Gutschrift

Zwei Fälle beim [Übernehmen aus einem Fremdsystem](rechnungen-fremdsystem.md): viele Einmalkäufer und Kunden, die selbst abrechnen.

## Sammelkontakt für Privatkunden

Ein Webshop mit vielen Einmalkäufern müsste für jede Person einen Kontakt anlegen, und ein Kontakt mit Rechnung lässt sich nur archivieren, nicht löschen.

> [!NOTE]
> Die Rechnung muss den Leistungsempfänger mit Namen und Anschrift nennen ([§ 14 Abs. 4 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)); bis 250 € Gesamtbetrag genügt eine Kleinbetragsrechnung ohne ihn ([§ 33 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html)).
>
> Das gilt für die Rechnung aus dem Shop. Der Sammelkontakt ist nur die Zuordnung in deinen Büchern; ob sie dort genügt, klärt deine Steuerberatung.

1. Im [Kontakt](kontakte-felder.md#sammelkontakt) einen Kunden als **Sammelkontakt** kennzeichnen, z. B. „Webshop-Kunden“.
2. Seine `contactId` in den [Angaben der REST-API](api-weitere-rechnungen.md#ausgangsrechnungen-aus-einem-fremdsystem) mitgeben.

Das Kennzeichen hat keine Betragsgrenze.

### Wann der Kunde feststeht

Mit `contactId` steht der Kunde auch fest, wenn der Name auf der E-Rechnung nicht zum Kontakt passt, sofern:

- der Käufer auf der E-Rechnung **keine USt-IdNr.** nennt: Unternehmen mit USt-IdNr. gehören an ihren eigenen Kontakt, bei ihnen bleibt es bei der Prüfung auf den Käufer samt Grund „passt nicht zum Käufer auf der E-Rechnung“,
- alle übrigen Bedingungen von [Alle eindeutigen übernehmen](rechnungen-fremdsystem.md#wann-eine-rechnung-eindeutig-ist) erfüllt sind (Fälligkeit, Leistungsdatum, mit Sphären KOST1, freie Nummer, Steuer und Angabe zum Privatkunden in einem anderen EU-Land).

Haben wählt einen Sammelkontakt nie von selbst: Ohne `contactId` bleibt die Rechnung unter **Zu übernehmen**, und im Formular wählst du ihn wie jeden Kunden.

Gibt es zum Käufernamen eigene Kontakte, bleibt die Rechnung unter **Zu übernehmen**; bei genau einem schlägt Haben ihn vor und weist darauf hin, dass die REST-API einen anderen Kunden nennt.

### Empfänger

Beim Übernehmen auf einen Sammelkontakt speichert Haben Name, Anschrift und E-Mail des Käufers mit der Rechnung; sie werden mit ihr festgeschrieben. Sie stammen aus der E-Rechnung, sonst aus `buyerContact` der REST-API. Bei einem PDF ohne E-Rechnung kannst du den Namen im Formular unter **Empfänger** eintragen oder ändern; zu einem geänderten Namen speichert Haben weder Anschrift noch E-Mail.

Weicht der Name vom Kontakt ab, steht er in Klammern dahinter, etwa „Webshop-Kunden (Erika Muster)“:

- in Rechnungsliste, auf der Seite der Rechnung, in Übersicht, Mahnwesen und Zahlungserinnerungen, in der Auswahl im Bankabgleich, bei der Barzahlung, in den Quellen der Umsatzsteuer und in der Liste zur [Schwelle für Privatkunden in anderen EU-Ländern](rechnungen-eu-privatkunden.md);
- im Buchungstext der Rechnung, ihres Stornos und ihrer Korrektur sowie der Barzahlung; der DATEV-Export kürzt ihn wie jeden auf 60 Zeichen.

Die Suche findet die Rechnung auch unter diesem Namen. Im [Bankabgleich](bank-vorschlaege.md) zählt er für **Name passt**, außerdem vor einer [Zahlungserinnerung](rechnungen-mahnen.md#zahlungserinnerungen-vorbereiten-lassen) und als Gegenpartei einer Zahlung von Hand anstelle des Kontakts. REST-API, MCP und die Kundenspalten der Exporte nennen den Kontakt allein; die genannten Buchungstexte nennen den Empfänger auch im Export.

Ein übernommenes Storno und eine übernommene Korrektur nennen den Empfänger aus ihrer eigenen E-Rechnung, sonst den der Rechnung. Bei früher übernommenen Rechnungen lesen die [Belege aus Haben](#storno-korrektur-und-ersatzrechnung-aus-haben) und neue Schreiben den Empfänger aus der gespeicherten E-Rechnung. Die Rechnung bleibt unverändert.

### Buchung und Mahnung

Gebucht wird wie nach dem Formular; Forderung und offener Posten gehören dem Sammelkontakt.

[Zahlungserinnerung und Mahnung](rechnungen-mahnen.md) sowie das [Schreiben zur Ratenzahlung](rechnungen-raten.md) gehen an den Empfänger der Rechnung. Fehlt sein Name, die Straße, die Postleitzahl oder der Ort, nennt Haben den Grund und erstellt kein Schreiben. Das gilt auch bei einem ungültigen Ländercode oder Zeichen, die sich nicht drucken lassen.

Für die E-Mail schlägt Haben nur die Adresse des Empfängers vor. Fehlt sie, stehen dort mehrere Adressen oder gehört sie zum Sammelkontakt, bleibt das Feld leer. Auch wenn du die Adresse selbst einträgst, kannst du das Schreiben nicht an ein Postfach des Sammelkontakts schicken.

### Storno, Korrektur und Ersatzrechnung aus Haben

Zu einer übernommenen Rechnung nennen sie in PDF und E-Rechnung Name und Anschrift des Empfängers; gebucht wird weiter auf den Sammelkontakt. Ohne E-Mail-Adresse des Empfängers steht in der E-Rechnung die des Sammelkontakts, die E-Mail zum Beleg bekommt aber nie dessen Adresse vorbelegt. Nennt der Empfänger statt einer Adresse mehrere, bleibt das Feld leer. Storno und Korrektur aus dem Shop [übernimmst](rechnungen-fremdsystem-storno.md) du.

Der Beleg nennt den Sammelkontakt, wenn die Angaben zum Empfänger nicht reichen:

- Name oder Anschrift fehlen (bei einer Kleinbetragsrechnung als ZUGFeRD genügt der Name),
- der Ländercode ist unbekannt,
- Name oder Anschrift enthalten Zeichen, die sich nicht ins PDF setzen lassen,
- die Steuerbehandlung verlangt eine USt-IdNr. oder einen anderen Sitz.

Haben weist vor dem Stornieren und Festschreiben darauf hin; in der [Sammelfreigabe](rechnungen-freigeben.md) schreibst du einen solchen Beleg einzeln fest. Nachtragen lässt sich der Empfänger nicht.

### Privatkunden in anderen EU-Ländern

Verkaufst du an Privatkunden in anderen EU-Ländern, leg je Land einen eigenen Sammelkontakt an: Für die [Schwelle von 10.000 €](rechnungen-eu-privatkunden.md) zählt das Land des Kontakts, nicht das auf der Rechnung.

## Erhaltene Gutschrift

Rechnet ein Kunde mit einer **Gutschrift** ab ([Gutschriftverfahren](https://www.gesetze-im-internet.de/ustg_1980/__14.html), § 14 Abs. 2 Satz 5 UStG), ist sie deine Ausgangsrechnung: Erlös und Umsatzsteuer stehen dir zu, Nummer und Original bleiben die des Kunden.

Eine Gutschrift des Lieferanten an dich (Aufwandsminderung) bleibt ein Beleg.

### Aus einem Beleg

Lädst du die Datei (PDF oder E-Rechnung als XML) unter **Belege** hoch, erkennt Haben die Gutschrift, beim PDF am Wort „Gutschrift“ im Titel und an deiner Steuernummer oder USt-IdNr. als Angaben des Leistenden ([§ 14 Abs. 4 Satz 1 Nr. 10 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).

Eine E-Rechnung erkennt Haben schon am Typ 389.

Die Datei geht ohne zweiten Upload nach **Rechnungen › Zu übernehmen**; Nummer, Datum, Kunde und Steuer sind vorbefüllt, die Anschrift, soweit die Auslesung sie kennt (eine E-Rechnung nennt keine). Danach ist der Beleg **Abgelegt** („als Gutschrift“), gebucht ist die Rechnung.

Tragen alle betrieblichen Positionen des Belegs dieselbe KOST1 oder KOST2, ist sie im Formular vorgeschlagen.

### Direkt hochladen

**Ausgangsrechnung hochladen** nimmt sie ebenso an; Typ 389 erkennt Haben selbst, beim PDF ohne E-Rechnung hakst du **Der Kunde hat diese Rechnung ausgestellt (Gutschrift)** an.

### Was du prüfst

- **Fälligkeit:** Oft nennt sie keine. Lass **Fällig am** leer; sie gilt mit ihrem Datum, den Zahlungseingang findet der [Bankabgleich](bank-vorschlaege.md) über Betrag, Kunde und Verwendungszweck.
- **Leistungszeitraum:** Nennt sie einen Monat („Zeitraum 08/2026“), trage bei Soll **Leistung von** und **Leistung bis** ein: Die Steuer entsteht mit Ablauf des Monats, in dem die Leistung ausgeführt wurde ([§ 13 Abs. 1 Nr. 1 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)).
- **Steuer:** Haben übernimmt den Ausweis und prüft ihn gegen deine Versteuerung; weicht er ab, etwa 19 % als Kleinunternehmer, lehnt es ab.

### Wie sie heißt

Übernommen heißt sie **Gutschrift** in Liste, Vorschau, Detailseite, Schnellsuche und Kontaktverlauf, in [E-Mail](rechnungen-platzhalter.md#platzhalter) und Mahnung sowie im Bezug von Storno und Korrektur. In der Liste steht es unter dem Kunden.

Bank, Kasse, Lastschriften und Lieferscheine nennen sie weiter Rechnung; eigene Textbausteine, E-Mail-Vorlagen und Layouts behalten ihren Wortlaut. Gebucht wird sie wie eine Rechnung. Hast du sie übernommen, bevor Haben die Belegart speicherte, heißt sie weiter Rechnung, denn sie ist festgeschrieben.
