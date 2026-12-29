---
title: "DATEV-Personenkonten: Debitoren, Kreditoren"
description: >-
  Kunden und Lieferanten im Stapel unter eigenen Nummern führen: Nummern, Vergabe, Sammelkreditor und typische
  Meldungen.
---

# Personenkonten

Haben bucht offene Posten auf die Sammelkonten „Forderungen aus Lieferungen und Leistungen“ (SKR03 1400, SKR04 1200) und „Verbindlichkeiten aus Lieferungen und Leistungen“ (SKR03 1600, SKR04 3300). Viele Kanzleien führen dagegen je Kunde einen Debitor und je Lieferant einen Kreditor.

Mit **DATEV-Personenkonten** unter **Einstellungen › Export › DATEV-Export** setzt der Export diese Nummern ein. Journal, Saldenliste und Auswertungen in Haben bleiben bei den Sammelkonten.

## Nummern und Konten

- **Nummern:** am Kontakt unter **Weitere Angaben**, Felder **DATEV-Debitor** und **DATEV-Kreditor** ([Kontakte](kontakte-felder.md#datev-nummer-vergeben)), oder aus dem [CSV-Import](csv-import-kontakte.md#kontakte).
- **Bereiche:** Debitoren 10000 bis 69999, Kreditoren 70000 bis 99999 ([DATEV-Kontenrahmen SKR 03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf) bzw. [SKR 04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf) 2026, jeweils S. 36).
- **Welches Konto:** Eine Rechnung und alles dazu (Zahlung, Skonto, Forderungsausfall, Storno, Korrektur, Bareinnahme) geht auf den Debitor des Kunden; ein Beleg und seine Zahlungen, Erstattungen und Skonti auf den Kreditor des Lieferanten aus den Kontakten.
- **Summen:** Die Summe der Debitoren ist der Saldo von 1400 bzw. 1200, die der Kreditoren der von 1600 bzw. 3300, jeweils zuzüglich der Personenkonten, auf die ein [Belegimport](belegimport.md#zahlungen-journal-und-eür) direkt bucht.

    Diese stehen schon im Journal und gehen auch ohne den Schalter mit ihrer Nummer in den Stapel.
- **Ab einem Jahr:** Der Schalter gilt ab dem Beginn des gewählten Jahres. Hat ein betroffenes Jahr schon Buchungen, speichert Haben die Änderung nur mit einem Häkchen: Ein Stapel, den die Kanzlei schon hat, sähe danach anders aus.

## Fehlende Nummern vergibt Haben

Haben nimmt die nächste nach der höchsten bisher vergebenen oder gebuchten, trägt sie am Kontakt ein und vermerkt sie im Änderungsprotokoll.

Kontakte ohne offenen Posten im Jahr bekommen keine. Schon vor dem Export bekommt ein [Kontakt](kontakte-felder.md#datev-nummer-vergeben) seine Nummer mit **Nummer vergeben**.

Nicht noch einmal vergibt Haben eine Nummer, die schon einmal an einem Kontakt stand, ebenso keine, auf die Buchungen aus dem [Belegimport](belegimport.md#zahlungen-journal-und-eür) gehen: Unter ihr führt die Kanzlei schon einen Partner.

Eingetragen, am Kontakt oder per Import, nimmt Haben eine solche Nummer an, etwa für den Lieferanten dieser Buchungen; seine Belege gehen dann auf dasselbe Konto.

## Aus Kunden- und Lieferantennummer

Mit **Debitor und Kreditor aus Kunden- und Lieferantennummer** in derselben Karte, ab Werk aus, bekommt ein Kontakt als Debitor seine Kundennummer und als Kreditor seine Lieferantennummer. Das gilt beim Export und bei **Nummer vergeben**, dort auch ohne Personenkonten im Stapel.

- Die Nummer muss fünfstellig sein, nur aus Ziffern bestehen, im Bereich liegen und frei sein; sonst vergibt Haben wie oben. Schon vergebene Nummern ändern sich nicht.
- Steht als Lieferantennummer deine Kundennummer beim Lieferanten, wird auch sie zum Kreditor.
- Die passenden Nummern anderer Kontakte überspringt die fortlaufende Vergabe. Nummern, die erst ein späterer Kontakt bekommt, hält sie nicht frei.

    Liegt dein Nummernkreis der Kunden fünfstellig im Bereich, kann ein Kontakt ohne passende Nummer die nächste Kundennummer als Debitor bekommen.

## Fest ab dem ersten Export

Nach dem ersten Export mit der Nummer lässt sie sich am Kontakt nicht mehr ändern oder entfernen, damit spätere Stapel dasselbe Konto tragen.

## Sammelkreditor für Belege ohne Lieferant

Ein Beleg ohne Lieferanten aus den Kontakten, etwa ein Parkschein, hat keinen Kreditor. Das Feld steht unter **DATEV-Personenkonten**, sobald du sie wählst.

- **Leer** lehnt der Export solche Belege ab.
- **Mit einer Nummer von 70000 bis 99999** bucht er sie mit Zahlungen und Storno auf diesen Kreditor, wie beim Kreditor eines Lieferanten.

    Der Storno gleicht die Buchung dort aus, auch in einem späteren Stapel, solange der Beleg in einem Jahr mit Personenkonten liegt.
- **Welche Nummer geht:** Haben nimmt eine Nummer nur, wenn sie nie an einem Kontakt stand, nicht für einen gelöschten Kontakt freigehalten ist und keine Buchung auf sie geht; eine frühere Nummer des Sammelkreditors geht wieder.

    Danach bekommt sie kein Kontakt, auch nicht nach einer Änderung.
- **Ändern und Leeren** gehen für Jahre mit Buchungen, in denen Personenkonten gelten, nur mit Häkchen. Das erste Eintragen fragt nur, wenn ein solches Jahr schon einen stornierten Beleg ohne Lieferanten hat: Buchung und Storno standen bis dahin auf dem Sammelkonto.

## Eröffnung und Steuerberatung

Eröffnungsbuchungen mit Restsalden aus der Vorgänger-Buchhaltung, etwa die [Eröffnung aus einem DATEV-Stapel](umzug-gmbh.md#eröffnung-aus-dem-datev-stapel-gmbh-und-ug), und [übernommene offene Posten](umzug-offene-posten.md#schritt-3-offene-posten-übernehmen) ohne eigene Buchung bleiben mit ihren Zahlungen auf den Sammelkonten.

Der [Zugang der Steuerberatung](steuerberatung.md) lädt den Stapel, solange alle Nummern darin schon festgeschrieben sind. Braucht er eine neue, lehnt der Export ab und nennt die Kontakte; lade ihn dann einmal selbst herunter.

Namen und Anschriften der Debitoren und Kreditoren schreibt der Buchungsstapel nicht; gib der Kanzlei dafür `stammdaten/kontakte.csv` aus dem [Jahresarchiv](exporte-jahresarchiv.md). Den Sammelkreditor führt diese Datei nicht, ihn nennst du der Kanzlei selbst.

## Wenn etwas schiefgeht

| Meldung | Was du tust |
| --- | --- |
| Ein Beleg hat keinen Lieferanten aus den Kontakten | Der Export lehnt ab und nennt die Belege, statt sie still auf das Sammelkonto zu buchen. Was du tust, steht unter der Tabelle. |
| „Der erste Export mit neuen Personenkonten muss vom Inhaber kommen …“ | Den Stapel einmal als Inhaber herunterladen; danach kann ihn die Steuerberatung laden. |
| „Dieser Aufruf liest nur …“ | Der Aufruf kam nicht vom Knopf in Haben, etwa über einen Link. Den Stapel einmal dort herunterladen. |

**Beleg ohne Lieferant:** Bei Kleinbelegen ohne Kontakt (Parkschein, Tankquittung) trägst du den **Sammelkreditor für Belege ohne Lieferant** ein. Sonst ist ein gebuchter Beleg fest:

1. Hebe die Zahlung im [Bankabgleich](bank.md) auf.
2. Hebe den Beleg mit **Beleg stornieren** auf ([Stornieren und neu erfassen](belege-stornieren.md)).
3. Erfasse ihn mit **Neu erfassen** und dem **Lieferant** aus den Kontakten und buche ihn.
4. Ordne die Zahlung neu zu.

Buchung und Storno heben sich auf dem Sammelkonto auf.
