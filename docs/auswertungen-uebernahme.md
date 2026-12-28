---
title: "EÜR mit übernommenem Journal"
description: >-
  Wie übernommene Buchungen auf Steuerkonten und offene Rechnungen als Saldenvortrag in der EÜR zählen und was
  du prüfen solltest.
---

# Steuerkonten im übernommenen Journal

Eine Kundenzahlung auf „Umsatzsteuer“ (SKR03 1770, SKR04 3800) zählt zur vereinnahmten Umsatzsteuer, auch bei im Inland steuerpflichtigen EU-Lieferungen. Rückzahlungen an Kunden mindern jeweils den ursprünglichen Einnahmeposten.

Bucht eine Kanzlei die Steuer von „nicht fällig“ (SKR03 1760, SKR04 3810) auf „Umsatzsteuer 19 %“ (SKR03 1776, SKR04 3806) um, ändert das die EÜR nicht, auch nicht im Folgejahr.

Die Steuer zählt mit der Zahlung des Kunden ([Anleitung zur Anlage EÜR 2026, Zeile 17](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2026-09-01-anlage-EUER-2026.pdf?__blob=publicationFile&v=3)).

Ausnahme: Zählt die Zahlung auf einen [Saldenvortrag](#saldenvortrag-im-übernommenen-journal) nicht, zählt seine Steuer erst mit der Umbuchung.

## Konten, deren Zahlungspartner offen ist

Bei diesen Konten lässt sich der Zahlungspartner aus der Kontonummer allein nicht erkennen. Haben zeigt die Annahme an der betroffenen EÜR-Zeile, im [Abgleich](buchhaltung-abgleich.md) und in der [Vorprüfung](jahreserklaerung-euer.md). Prüfe Anlass und Zahlungspartner am Beleg mit deiner Steuerberatung.

| Fall | [SKR03](https://download.datev-shop.de/Gi9BwAwOqa5BR27mLwzWxA4Hzmw7JzTZ/12057#page=5) | [SKR04](https://download.datev-shop.de/MNCYtcVlKlAY2gMZzpefsLr0e9XFskQb/12058#page=4) | Annahme in der [Anlage EÜR 2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2026-09-01-anlage-EUER-2026.pdf?__blob=publicationFile&v=3) |
| --- | --- | --- | --- |
| Nachsteuer | 1782 | 3832 | Korrektur eines Kundenumsatzes, vereinnahmte Umsatzsteuer in Zeile 17 |
| Im anderen EU-Land geschuldete Umsatzsteuer | 1728, 1767, 1768 | 3798, 3817, 3818 | Teil der im Inland nicht steuerbaren Kundenzahlung in Zeile 16, bei Kleinunternehmern in Zeile 12 und nachrichtlich in Zeile 13 |
| Vorsteuerberichtigung nach [§ 15a UStG](https://www.gesetze-im-internet.de/ustg_1980/__15a.html) | 1528–1529, 1556–1559 | 1376–1377, 1396–1399 | Eingang als Erstattung vom Finanzamt in Zeile 18, Ausgang als Zahlung ans Finanzamt in Zeile 59 ([§ 9b Abs. 2 EStG](https://www.gesetze-im-internet.de/estg/__9b.html)) |

Die Konten für die Abführung an andere Länder (1729 und 1754 bzw. 3799 und 3854) fallen nicht unter diese Zuordnung. Eine [Berichtigung in der Voranmeldung](umsatzsteuer-abgeben.md#berichtigung-nach--15a-kz-64) trägst du weiterhin von Hand ein.

## Saldenvortrag im übernommenen Journal

Steht eine offene Rechnung aus dem Vorjahr im übernommenen Journal als Saldenvortrag (Konten 9000 bis 9009), fehlt dort der Erlös bzw. Aufwand. Bei EÜR übernimmst du besser [ihre ursprüngliche Buchung](belegimport.md#zahlungen-journal-und-eür).

Nennt die Zahlung den Vortrag in `settles`, zählt Haben sie im Jahr des Zuflusses ([§ 11 Abs. 1 Satz 1 EStG](https://www.gesetze-im-internet.de/estg/__11.html)), soweit seine Buchung die Rechnung erkennen lässt:

| Vortrag | Zahlung in der EÜR |
| --- | --- |
| Forderung netto an 9000 und in derselben Buchung die Umsatzsteuer, 19 % oder 7 % des Nettobetrags; durchlaufende Posten (SKR03 1590, SKR04 1370) daneben stören nicht | netto in Zeile 15, Umsatzsteuer in Zeile 17 |
| Jede andere Forderung, etwa brutto oder ohne Umsatzsteuer (auch bei Kleinunternehmern), mit der Steuer in einer eigenen Buchung, mit mehreren oder anderen Steuersätzen oder steuerfreiem Teil | zählt nicht, mit Hinweis; vorgetragene Umsatzsteuer zählt erst mit ihrer [Umbuchung](#steuerkonten-im-übernommenen-journal) |
| Verbindlichkeit | zählt nicht, mit Hinweis |

Der Hinweis steht an der EÜR, im [Abgleich](buchhaltung-abgleich.md) und in der [Vorprüfung](jahreserklaerung-euer.md); der Abgleich zeigt dazu den Betrag als Abweichung, soweit der Erlös nicht nachgebucht ist.

Bei [Bilanz](einrichtung-rechtsform.md#gewinnermittlung-eür-oder-bilanz) fehlt eine solche Zahlung ohne Hinweis in den Einnahmen und Ausgaben der Auswertungen; der Jahresabschluss rechnet nicht damit.

### Erlös schon nachgebucht

Bucht das Journal nach dem Vortrag Erlöse gegen 9000 bis 9009, verrechnet Haben sie samt ihrer Umsatzsteuer mit den Zahlungen desselben Jahres auf vorgetragene Rechnungen.

So zählt jede Rechnung einmal, auch brutto vorgetragen; dort bleibt der Hinweis stehen, auch wenn der Abgleich danach stimmt.

Sind im selben Jahr auch Rechnungen bezahlt, deren Vortrag die Umsatzsteuer nennt, buchst du deren Erlös ebenfalls nach: Sonst rechnet Haben ihnen die Nachbuchung an, und der Abgleich zeigt eine Abweichung.

### Nachgebucht, aber nicht verrechnet

Das betrifft Rechnungen, die in diesem Jahr nicht bezahlt sind, und Erlöse, die schon am Tag des Vortrags gebucht sind. Der Erlös zählt trotzdem.

Nennt der Vortrag die Umsatzsteuer (erste Zeile der Tabelle), zählt die Rechnung mit ihrer Zahlung noch einmal. Der Abgleich zeigt eine Abweichung und den Hinweis.

Nimm den Erlös samt mitgebuchter Umsatzsteuer mit einer Gegenbuchung am selben Tag im Datenimport zurück und buche ihn am Tag der Zahlung neu.

### Erfolgssummen aus einem Wechsel mitten im Jahr

Kläre mit deiner Steuerberatung, ob sie die Zahlungen auf vorgetragene Rechnungen schon enthalten.

- **Nach dem Tag des Vortrags gebucht,** ersetzen sie diese Zahlungen.
- **Bis zu diesem Tag gebucht,** zählt beides. Ein Hinweis erinnert daran; er fehlt, wenn später gebuchte Summen kleiner sind als diese Zahlungen.
- **Summen vom Tag selbst** können auch nachgebuchte Rechnungen sein: Stimmt sonst alles, zeigt der Abgleich sie bis zur Höhe der vorgetragenen Rechnungen als Abweichung, auch wenn der Gewinn richtig ist.

### Verkauf einer Anlage

Er gehört in Zeile 19. Am Vortrag ist das nicht zu erkennen, Haben zählt ihn in Zeile 15.
