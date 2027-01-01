---
title: "Kontakte: Kunden und Lieferanten"
description: >-
  Ein Verzeichnis für Kunden und Lieferanten in Haben: Felder, Ansprechpartner, Notizen, Unterlagen, Lieferanschriften,
  USt-IdNr. beim BZSt bestätigen, Rechnungen und Belege am Kontakt, SEPA-Lastschriftmandate.
---

# Kontakte

Kontakte erreichst du in der Navigation unter **Verkauf › Kontakte**.

Es gibt ein gemeinsames Verzeichnis für Kunden und Lieferanten: Eine Firma, bei der du einkaufst und der du auch Rechnungen schreibst, steht nur einmal drin. Hinter jedem Namen steht seine Rolle: „Kunde“, „Lieferant“ oder „Kunde und Lieferant“. **Alle**, **Kunden** und **Lieferanten** über der Liste filtern danach.

Das Suchfeld filtert nach Name, Kunden- und Lieferantennummer, E-Mail, Telefon, PLZ und Ort. **Archivierte zeigen** blendet archivierte Kontakte ein, **Alle Tags** filtert nach [Tags](#tags).

Die Adresse behält Suche, Rolle, Tags und Archivwahl. Kontakte findest du auch von jeder Seite aus mit der [Schnellsuche](suche.md).

## So legst du einen Kontakt an

1. Öffne **Verkauf › Kontakte** und klicke auf **Neuer Kontakt**.
2. Trage **Name oder Firma** ein und wähle die **Rolle**: **Kunde**, **Lieferant** oder beides.
3. Trage bei Kunden Straße, PLZ und Ort ein. Ohne vollständige Anschrift lässt sich nur eine [Kleinbetragsrechnung](rechnungen-festschreiben.md#kleinbetragsrechnung) festschreiben.
4. Speichere den Kontakt.

Was die übrigen Felder bewirken, steht unter [Alle Felder](kontakte-felder.md).

## Die Liste sortieren

Die Liste steht nach Name; ein Klick auf einen Spaltenkopf sortiert nach ihm, ein zweiter dreht die Richtung.

## Danach

<div class="grid cards" markdown>

- :material-file-document-edit-outline:{ .lg .middle } **[Alle Felder](kontakte-felder.md)**

    Nummern, E-Mail-Zweck, Vorgaben, Versionen

- :material-book-open-variant:{ .lg .middle } **[Ansprechpartner und Anschriften](kontakte-ansprechpartner.md)**

    Personen und Lieferanschriften

- :material-bank-outline:{ .lg .middle } **[Bankdaten und Mandate](kontakte-bankdaten.md)**

    IBAN und SEPA-Lastschrift

- :material-book-edit-outline:{ .lg .middle } **[Notizen und Unterlagen](kontakte-notizen.md)**

    Absprachen und Verträge

- :material-shield-check-outline:{ .lg .middle } **[USt-IdNr. bestätigen](kontakte-ust-idnr.md)**

    Vor EU-Rechnungen

- :material-receipt-text-outline:{ .lg .middle } **[Rechnungen am Kontakt](kontakte-rechnungen.md)**

    Umsatz, Belege, Guthaben

</div>

## Tags

Tags ordnen deine Kontakte nach dem, was dir wichtig ist, etwa „Stammkunde“, „Agentur“ oder „Messe 2026“. Sie wirken nur in Haben: Auf Rechnungen, in der E-Rechnung und in der Buchhaltung kommen sie nicht vor.

- **Vergeben:** Im Feld **Tags** des Kontakts einen Namen tippen und einen vorhandenen Tag wählen oder mit Enter einen neuen anlegen. Ein Tag hat höchstens 40 Zeichen und kein Komma. „hamburg“ und „Hamburg“ sind derselbe Tag.

    Das × an einem Tag oder die Rücktaste im leeren Feld nimmt ihn wieder ab.
- **Filtern:** **Alle Tags** über der Liste bietet die Tags, die Kontakte tragen. Mit mehreren gewählten zeigt die Liste jeden Kontakt, der einen davon trägt.
- **Verwalten:** Unter **Einstellungen › Stammdaten › Tags** benennst du Tags um, führst zwei zusammen, die dasselbe meinen, oder löschst einen. Die Rückfrage nennt, wie vielen Kontakten er zugeordnet ist.
- **Mitbringen:** Beim Umzug aus [sevDesk](sevdesk-weiteres.md#tags-kontaktfelder-und-verlauf) und [FastBill](fastbill.md#kunden) kommen die Tags der Kontakte mit, im [CSV-Import](csv-import-kontakte.md#kontakte) aus der Spalte „Tags“.

Tags gehören nicht zu den Versionen des Kontakts (siehe [Versionen](kontakte-felder.md#versionen)): Eine alte Version zeigt nicht, welche Tags damals galten.

Speicherst du nur geänderte Tags, entsteht trotzdem eine neue Version, die sich nicht von der vorigen unterscheidet. Jede Änderung an Tags steht im Änderungsprotokoll.

Beim [Umzug in eine neue Instanz](einrichtung-echtbetrieb.md) gehen sie mit, ein Tag ohne Kontakt nicht. Im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport) stehen sie in `stammdaten/kontakte.csv`, über die [REST-API](api-kontakte.md#tags-am-kontakt) liest und setzt ein Programm sie mit.

## Aus einer Liste übernehmen

**Einstellungen › Import** übernimmt mit **CSV importieren** Kunden und Lieferanten aus einer CSV-Datei, etwa dem Kontakt-Export von Lexware Office, mit Vorschau und ohne Dubletten ([CSV-Import](csv-import-kontakte.md#kontakte)), auch Debitoren und Kreditoren aus einem DATEV-Export ([Kontakte aus DATEV](csv-import-datev.md#kontakte-aus-datev)).

## Archivieren und löschen

Mit **Archivieren** blendest du einen Kontakt aus, mit **Wiederherstellen** holst du ihn zurück. Archivierte Kontakte stehen nicht in der Kundenauswahl des Editors; in der Liste zeigst du sie mit **Archivierte zeigen**.

Einen Kontakt, an dem noch nichts hängt, etwa einen doppelt angelegten, löschst du auf seiner Seite mit **Löschen**, nach einer Rückfrage.

- **Der Knopf fehlt**, sobald etwas auf den Kontakt verweist. Dann archivierst du ihn. Dazu zählen:
    - Rechnung, Angebot oder Beleg, auch als Entwurf, Auftragsbestätigung, Lieferschein,
    - wiederkehrende Rechnung, Dauerbeleg, Zeiteintrag, Weiterberechnung,
    - [Mandat](kontakte-bankdaten.md#sepa-lastschriftmandate), [Unterlage](kontakte-notizen.md#unterlagen), Rabatt an einem Artikel, eigener Textbaustein,
    - Beleg, Auftrag oder Mahnung aus einem Umzug und eine Ausgangsrechnung, die noch zum Übernehmen wartet,
    - die App-Store-Anbindung oder ein Personenkonto, das schon in einem DATEV-Export stand.
- **Ansprechpartner und Notizen** löscht Haben mit, die Tags selbst bleiben.
- **Nach einem Umzug** legt ein erneuter Abruf oder Upload einen gelöschten Kontakt wieder an. Soll er wegbleiben, archivierst du ihn.
- **Stehen bleiben** der letzte Stand im [Änderungsprotokoll](buchhaltung-unveraenderbar.md#änderungsprotokoll), die früheren Stände des Kontakts und Antworten des BZSt zu seiner USt-IdNr. Beides steht weiter im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport).

    Seine Debitoren- und Kreditorennummer vergibt Haben nicht von selbst neu, du kannst sie aber beim richtigen Kontakt eintragen.
