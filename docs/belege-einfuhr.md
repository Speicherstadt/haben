---
title: "Einfuhrumsatzsteuer und Zoll buchen"
description: >-
  Den Bescheid des Zolls als Beleg erfassen: Einfuhrumsatzsteuer als Vorsteuer (Kz 62), Zoll und Gebühren als
  Sammelbeleg, mit Grenzen.
---

# Einfuhrumsatzsteuer

Bei der Einfuhr von Waren aus dem Drittland erhebt der Zoll die Einfuhrumsatzsteuer. Sie ist als Vorsteuer abziehbar (§ 15 Abs. 1 Satz 1 Nr. 2 UStG) und steht in der Voranmeldung in Kz 62.

1. Den Bescheid des Zolls (Einfuhrabgabenbescheid) als Beleg hochladen und die Kategorie **Einfuhrumsatzsteuer (Bescheid des Zolls)** wählen.
2. Nur die Steuer eintragen, als **ein Betrag zu 0 %**.
    - Den Zoll und andere Abgaben desselben Bescheids buchst du als eigenen Beleg mit der Kategorie **Zölle und Einfuhrabgaben** ([Kategorien](belege-kategorien.md)) oder zusammen mit der Einfuhrumsatzsteuer als [Sammelbeleg](#sammelbeleg-mit-zoll-und-gebühren).
3. Die Rechnung des Lieferanten über die Ware getrennt buchen, ohne Vorsteuer, mit der Kategorie der Ware.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1588 Entstandene Einfuhrumsatzsteuer | 1433 | 380,00 | |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | | 380,00 |

- **Voranmeldung:** Kz 62 im Monat des Belegdatums, bei Ist- und Soll-Versteuerung; sie mindert die Zahllast (Kz 83) wie Vorsteuer. Die [Umsatzsteuererklärung](jahreserklaerung-umsatzsteuer.md#umsatzsteuererklärung) übernimmt die Summe der zwölf Monate.
- **EÜR:** gezahlte Vorsteuer, wenn der Bescheid bezahlt ist (im Bankabgleich wie jeder Beleg); keine Betriebsausgabe.
- **Nicht unterstützt:** Teilabzug und Belege ohne Vorsteuerabzug, auch als Kleinunternehmer (dann gehört die Einfuhrumsatzsteuer zu den Kosten der Ware; buche sie mit deren Kategorie), Privatanteil und § 13b.
    - [Nach einem Wechsel](belege-buchen.md#nach-einem-wechsel-beim-kleinunternehmer) zählt, was du am Tag der Einfuhr warst. Weicht er vom Belegdatum ab, trag ihn unter **Leistung** ein.

### Sammelbeleg mit Zoll und Gebühren

Frachtführer rechnen Einfuhrumsatzsteuer, Zoll und die eigene Gebühr auf einer Rechnung ab. Lege für jeden Betrag eine Position an:

- **Einfuhrumsatzsteuer (Bescheid des Zolls)** und **Zölle und Einfuhrabgaben** je zu 0 %,
- die Gebühr mit ihrer Kategorie, etwa **Bezugsnebenkosten**, und ihrem Steuersatz.

Die Reihenfolge der Positionen spielt keine Rolle. Beispiel mit 380,00 € Einfuhrumsatzsteuer, 45,00 € Zoll und 10,00 € Gebühr zuzüglich 1,90 € Umsatzsteuer:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1588 Entstandene Einfuhrumsatzsteuer | 1433 | 380,00 | |
| 3850 Zölle und Einfuhrabgaben | 5840 | 45,00 | |
| 3800 Bezugsnebenkosten | 5800 | 10,00 | |
| 1576 Vorsteuer 19 % | 1406 | 1,90 | |
| 1600 Verbindlichkeiten | 3300 | | 436,90 |

- **Voranmeldung:** Die Einfuhrumsatzsteuer steht im Monat des Belegdatums in Kz 62. Für die [Vorsteuer auf die Gebühr (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66) zählen auch der Leistungstag und eine mögliche Vorauszahlung.
- **EÜR:** Die Einfuhrumsatzsteuer und die Umsatzsteuer der Gebühr sind gezahlte Vorsteuer; Zoll und Gebühr sind Betriebsausgaben.
- **Regeln:** An der Position Einfuhrumsatzsteuer gilt, was für den Bescheid allein gilt: 0 %, voller Vorsteuerabzug, kein Privatanteil, kein § 13b, keine Gutschrift, die Bezahltes erstattet.
    - Ohne Vorsteuerabzug lehnt Haben die Position ab; trage den Betrag mit der Kategorie der Ware ein, denn er gehört zu ihren Kosten.
- **Bestehende Belege** mit der Kategorie Einfuhrumsatzsteuer für den ganzen Beleg ändern sich nicht.
