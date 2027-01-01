---
title: "Manuelle und freie Buchungen"
description: >-
  Von Hand Soll an Haben buchen, mit oder ohne Steuerschlüssel: Beispiele, Regeln, gesperrte Konten und
  Stornieren.
---

# Manuelle und freie Buchungen

Auf der Seite **Buchungen** steht der Knopf **Buchung erfassen**. Damit buchst du Soll an Haben auf frei gewählten Konten. Voranmeldung und EÜR rechnen aus dem Journal und zählen die Buchung deshalb mit.

> [!WARNING]
> Die Buchung ist sofort festgeschrieben und versiegelt wie jede andere. Korrigieren kannst du sie nur per [Storno](#stornieren).

## So gehst du vor

1. Unter **Buchungen** auf **Buchung erfassen** klicken.
2. Je Zeile ein Konto mit vier Ziffern und einen Betrag im Soll oder im Haben eintragen.
3. Bis zu 20 Zeilen je Buchung; Soll und Haben müssen gleich sein.
4. Bei Bedarf einen [Steuerschlüssel](#freie-buchung-mit-steuerschlüssel) wählen.
5. Wenn du [Kostenstellen](buchhaltung-kostenstellen.md) angelegt hast: je Zeile KOST1 und KOST2 wählen. Beides ist freiwillig. Mit demselben Konto im Soll und im Haben hängst du einen Betrag auf eine andere Kostenstelle um.

Ins Kontofeld tippst du die Nummer oder einen Teil der Bezeichnung, etwa „kapital“. Das Datum darf nicht in der Zukunft und nicht vor dem 01.01.2000 liegen.

## Beispiele in GmbH und UG

| Vorgang | SKR03 | SKR04 |
| --- | --- | --- |
| Stammkapital, vom Gesellschafter noch nicht über die Bank eingezahlt; beim [Einrichten](gmbh.md#stammkapital-und-eröffnungsbilanz) schlägt Haben die Buchung vor | 0730 an 0800 Gezeichnetes Kapital | 3510 an 2900 |
| Bisher nicht eingeforderten Teil des Stammkapitals einfordern | 0730 an 0820 Ausstehende Einlagen auf das gezeichnete Kapital, nicht eingefordert | 3510 an 2910 |
| Auslagen des Gesellschafters in ein längerfristiges Darlehen umwandeln | 0730 an 0740 Verbindlichkeiten gegenüber Gesellschaftern, Restlaufzeit 1 bis 5 Jahre | 3510 an 3514 |
| Falsche Kontierung umbuchen | neues an altes Aufwandskonto | ebenso |

## Ohne Buchung: Bank-Anfangsbestand

Im Einzelunternehmen und in der GbR braucht der Bank-Anfangsbestand keine Buchung für die EÜR ([§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html), [§ 11 EStG](https://www.gesetze-im-internet.de/estg/__11.html)).

Hat ein Import oder Abruf einen Endsaldo geliefert, zeigt Haben den [letzten Kontostand der Bank](bank-konten.md) auf der Kachel des Kontos. Ohne Salden trägst du den [Anfangsbestand](bank-von-hand.md#anfangsbestand) am Konto ein, nicht als Umsatz.

## In EÜR-Jahren und in der GbR

In EÜR-Jahren des Einzelunternehmens und in der GbR steht neben einem Erfolgskonto nur ein Privatkonto, etwa eine Ausgabe ohne Beleg, privat bezahlt (Aufwand an Privateinlagen). Jedes Erfolgskonto braucht eine Zeile der Anlage EÜR; Zahlungen gehen über Bank oder Kasse.

In der GbR fragt das Formular bei einer Zeile auf einem Privatkonto nach dem **Gesellschafter**. Die Buchung zählt dann bei seinen [Einlagen und Entnahmen](gbr-kapitalkonten.md), ein Storno ebenso.

## Freie Buchung mit Steuerschlüssel

Eine Zeile kann einen Steuerschlüssel tragen, wie bei DATEV ([Entwurfsentscheidungen](architektur-entscheidungen.md#entwurfsentscheidungen)):

| Steuerschlüssel | Erlöskonto SKR03 | SKR04 | Voranmeldung |
| --- | --- | --- | --- |
| USt 19 % | 8400 | 4400 | Kz 81 |
| USt 7 % | 8300 | 4300 | Kz 86 |
| 0 % | 8200 | 4200 | keine Kennzahl |

- **Betrag:** Er ist **brutto**. Haben teilt ihn in Netto auf das Erlöskonto und Umsatzsteuer auf das Umsatzsteuerkonto des Satzes, kaufmännisch gerundet. Das Formular zeigt vor dem Buchen, was gebucht wird. Beide Zeilen tragen den Schlüssel.
- **Gegenkonto:** ein Erfolgskonto oder, für eine Leistung für private Zwecke (§ 3 Abs. 9a UStG), im Einzelunternehmen und in der GbR ein Privatkonto, in GmbH und UG das Gesellschafter-Verrechnungskonto (SKR03 0730, SKR04 3510).
- **Keine Forderungen:** Sie gehören zu einer Rechnung. Ein Verkauf auf Ziel ohne Rechnung, dessen Steuer bei Ist erst mit der Zahlung entstünde, geht so nicht.
- **Keine Vorsteuer:** Eine freie Buchung ist ein Eigenbeleg, der Vorsteuerabzug braucht eine Rechnung (§ 15 Abs. 1 Nr. 1 Satz 2 UStG). Dafür gibt es [Belege](belege.md), auch privat bezahlt.
- **Als Kleinunternehmer** gibt es keinen Steuerschlüssel (§ 19 Abs. 1 UStG).
- Voranmeldung und EÜR zählen die Buchung aus dem Journal; die [Verprobung](buchhaltung-abgleich.md#umsatzsteuer-verprobung) prüft ihre Steuer wie jede andere.

### Datum

Das Datum darf nicht in einem gemeldeten Zeitraum liegen, also nicht nach einer gesendeten Voranmeldung des Monats oder Quartals, einer gesendeten Jahreserklärung oder einem abgeschlossenen Jahr. Das gilt auch für jede manuelle Buchung im Einzelunternehmen.

### Sachentnahme

Entnehmt ihr Waren oder Gegenstände des Betriebs für private Zwecke (unentgeltliche Wertabgabe, § 3 Abs. 1b UStG), bucht ihr Privat an das Konto der Sachentnahme mit Steuerschlüssel:

| Satz | SKR03 | SKR04 |
| --- | --- | --- |
| 19 % | 8910 | 4620 |
| 7 % | 8915 | 4610 |

Zum früheren Konto 4630 im SKR04 siehe [Neue Ausgabe des Kontenrahmens](buchhaltung-kontenrahmen.md#sachentnahmen-7--im-skr04-auf-4630).

- **Betrag:** der Wert der Entnahme brutto, also der Einkaufspreis zum Zeitpunkt der Entnahme bzw. die Selbstkosten zuzüglich Umsatzsteuer (§ 10 Abs. 4 Nr. 1 UStG).
- **Meldung:** In der Voranmeldung zählt das Netto in Kz 81 bzw. 86.

    In der Anlage EÜR steht es in der Zeile „Sonstige Sach-, Nutzungs- und Leistungsentnahmen“ (§ 6 Abs. 1 Nr. 4 Satz 1 EStG), die Umsatzsteuer darauf bei der vereinnahmten Umsatzsteuer.
- **Ohne Steuerschlüssel** lassen sich diese Konten nicht bebuchen; als Kleinunternehmer gibt es die Buchung deshalb nicht.

## Konten, die du nicht bebuchen kannst

Gesperrt sind die Konten, die ein Nebenbuch führt, weil eine Buchung daran vorbei Nebenbuch und Journal auseinanderbrächte:

| Konten | Nebenbuch |
| --- | --- |
| Bank, Zahlungsdienstleister, Geldtransit, Kreditkartenabrechnung (solange eine Karte darauf bucht) | Bankabgleich |
| Kasse | Kassenbuch |
| Forderungen, Verbindlichkeiten aus Lieferungen und Leistungen | Rechnungen und Belege (offene Posten) |
| Umsatzsteuer, Vorsteuer (auch § 13b und innergemeinschaftlicher Erwerb), entstandene Einfuhrumsatzsteuer (SKR03 1588, SKR04 1433), Umsatzsteuer-Vorauszahlungen und Sondervorauszahlung | Voranmeldung |
| Erlöskonten der Rechnungen, auch [eigene](buchhaltung-eigene-konten.md#eigene-erlöskonten) darunter | Rechnungen |
| Anlagen, AfA, Restbuchwert | Anlagenverzeichnis |
| Lohnaufwand und Lohnverbindlichkeiten (SKR03 4120, 4124, 4130, 4144, 4194, 4195, 1740–1742; SKR04 6020, 6024, 6035, 6036, 6110, 6171, 3720–3740) | Lohnabrechnung; die Verbindlichkeiten sind in der Eröffnung erlaubt |
| Klasse 9 (Saldenvorträge, statistische Konten) | – |
| Privatkonten (SKR03 1800–1899, SKR04 2100–2199) | gibt es in GmbH und UG nicht |

## Stornieren

Die Buchung steht im Journal, in der Saldenliste, im Jahresexport und im DATEV-Export (Herkunft „Manuell“). Korrigiert wird mit **Stornieren** in den aufgeklappten Buchungszeilen.

- Die Gegenbuchung steht am selben Tag, damit sich beide im selben Zeitraum aufheben. Steuerschlüssel und Bemessungsgrundlagen dreht sie mit.
- Ist der Zeitraum einer freien Buchung schon gemeldet oder der Kontenrahmen inzwischen ein anderer, steht der Storno am Tag des Stornos, mit den Konten derselben Rolle im neuen Kontenrahmen.
