---
title: "Firmenkreditkarte buchen und Abrechnung ausgleichen"
description: >-
  Kreditkarte als Konto führen: Verrechnungskonto, Tag des Einkaufs, Sammelabbuchung als Geldtransit und
  easybank-Import.
---

# Kreditkarte

Eine Firmenkreditkarte, deren Umsätze gesammelt vom Girokonto abgebucht werden, legst du mit **Konto ohne Abruf anlegen** und dem Zweck **Kreditkarte** an.

Eine IBAN braucht sie nicht; du kannst sie beim Anlegen oder einmal später unter [Name und Zweck](bank-konto-einstellungen.md#name-und-zweck) eintragen. Die letzten vier Ziffern sind freiwillig, die ganze Kartennummer speichert Haben nicht. Die Umsätze kommen per [Datei](bank-import.md#so-gehst-du-vor) oder [von Hand](bank-von-hand.md).

## Konto in der Buchhaltung

Jede Karte bekommt ein eigenes Verrechnungskonto (SKR03 1361 bis 1369, SKR04 1461 bis 1469, gemeinsam mit den Zahlungsdienstleistern). Für höchstens eine Karte kannst du stattdessen die **Kreditkartenabrechnung** wählen, SKR03 1730 bzw. SKR04 3610 (DATEV-Kontenrahmen [SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=10) und [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=12)).

Ob ein Konto eine Kreditkarte ist und worauf sie bucht, änderst du nur, solange kein Umsatz zugeordnet ist und es keinen Anfangsbestand hat; eine Karte ohne IBAN bleibt immer eine Kreditkarte. Solange eine Karte darauf bucht, lehnt die [freie Buchung](buchhaltung.md#manuelle-und-freie-buchungen) das Konto ab, außer in der Eröffnung.

## Ausgaben und Tag des Einkaufs

- **Ausgabe mit der Karte:** wie jeder Umsatz zuordnen. In der EÜR zählt sie mit dem Buchungstag des Kartenumsatzes, nie mit dem Tag der Abbuchung vom Bankkonto ([§ 11 Abs. 2 Satz 1 EStG](https://www.gesetze-im-internet.de/estg/__11.html)).
- **Tag des Einkaufs:** Nennt der Export neben der Buchung den Tag des Einkaufs (`TxDt`, „Belegdatum“), wähle ihn in der [Spaltenzuordnung](bank-spaltenzuordnung.md) als **Buchungstag**, und zwar beim ersten Import: Wechselst du später, kommen schon importierte Umsätze [ein zweites Mal](bank-spaltenzuordnung.md#nach-dem-import).

    - Der [easybank-Import](#easybank-kreditkarte-excel) nimmt das Belegdatum von selbst.
    - Nennt der Export nur den Buchungstag der Karte, zählt ein Einkauf vom Dezember, den die Karte erst im Januar bucht, im neuen Jahr.
- **Warum der Tag des Einkaufs:** Nach dem FG Rheinland-Pfalz (Urteil vom 18.03.2013, 5 K 1875/10) ist eine mit Kreditkarte bezahlte Ausgabe mit der Unterschrift auf dem Belastungsbeleg abgeflossen, nicht erst mit der Belastung des Kontos; zu Zahlungen ohne Unterschrift, etwa online, sagt das Urteil nichts.

## Abbuchung vom Girokonto

- **Sammelabbuchung:** Die Abbuchung vom Bankkonto und der Eingang auf der Karte sind ein [Geldtransit](bank-vorschlaege-ohne-rechnung.md), auch ohne Gegen-IBAN; so zählt die Abbuchung nicht ein zweites Mal. Fehlt der Eingang im Export, erfasst du ihn auf der Karte [von Hand](bank-von-hand.md).
- **Beide Seiten in einem Schritt:** Haben schlägt das Paar bei gleichem Betrag und höchstens fünf Tagen Abstand vor, wenn beide Texte passen. Der Vorschlag steht am Umsatz unter **Direkt buchen**, nicht zum gemeinsamen Bestätigen in der Liste.

    - **Karte:** Sie nennt etwa „Ausgleich Kreditkarte“ oder „Zahlung/Überweisung erhalten“.
    - **Bankkonto:** Es nennt „Kreditkarte“ oder „Kartenabrechnung“. Oder dort beginnt der Name der Gegenseite oder der Verwendungszweck mit „Mastercard Abrechnung“, „Visa Abrechnung“ oder „American Express Abrechnung“ (auch „Amex“).

    Sonst wählst du die Gegenbuchung unter **Geldtransit mit eigenem Konto**.
- **Abstand:** Es zählen die Buchungstage beider Umsätze, mit Wochenenden und Feiertagen. Nimmst du auf der Karte den Tag des Einkaufs als Buchungstag, gilt diese Spalte auch für den Eingang aus der Abrechnung.

    Er steht dann manchmal einen Tag früher als gebucht und damit weiter weg von der Abbuchung.
- **Jede Seite einzeln:** Passen Betrag oder Abstand nicht, buchst du jede Seite unter [**Direkt buchen**](bank-direkt-buchen.md) als **Geldtransit (eigenes Konto)**.
- **Bilanz:** Ein Sollsaldo ist eine Forderung, ein Habensaldo eine Verbindlichkeit.

## easybank-Kreditkarte (Excel)

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen. Das gilt auch für diese Datei.

Den Excel-Export `Umsätze.xlsx` importierst du mit **Datei importieren** an der Kreditkarte; ein Konto legt Haben aus ihm nicht an.

Eine Karte ohne IBAN übernimmt beim ersten Import die IBAN aus der Datei und sagt das; danach lässt sie sich nicht mehr ändern. Mit ihr erkennt Haben den Einzug auf dem Girokonto als [Geldtransit](#abbuchung-vom-girokonto).

Trägt die Karte eine andere IBAN oder ein anderes Konto die IBAN aus der Datei, lehnt Haben die Datei ab. Stimmt die Prüfziffer nicht, importiert Haben mit einem Hinweis, die Karte bleibt ohne IBAN und du wählst die Gegenbuchung selbst.

- **Datum:** Als Buchungsdatum und Wertstellung gilt das Belegdatum (erste Spalte „Buchungsdatum“), auch in der EÜR.
- **Vorgemerkt** sind auch Umsätze mit dem Status „noch nicht abgerechnet“.
- **Zeitraum beim Export:** Ende heute, Anfang vor dem ältesten vorgemerkten Umsatz. Die Datei nennt ihn nicht.
- **Kontostand:** Verfügungsrahmen minus Kreditrahmen, ohne die vorgemerkten Umsätze, zum Datum „Stand“. Fehlt eine Vormerkung im Export, stimmt er nicht.
- **Zinsen und Gebühren,** die nicht als Umsatz in der Datei stehen, erfasst du [von Hand](bank-von-hand.md).
- **Guthaben** über den Kreditrahmen hinaus: Ob der Verfügungsrahmen es enthält, ist nicht belegt; prüfe dann den Kontostand.
