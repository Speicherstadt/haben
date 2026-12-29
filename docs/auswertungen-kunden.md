---
title: "Kunden: Umsatz, Zahlungsdauer, Status"
description: >-
  Die Rangliste deiner Kunden nach Umsatz, wie schnell sie zahlen und wann Haben sie als eingeschlafen
  führt.
---

# Kunden

„Kunden“ rechnet aus festgeschriebenen Rechnungen, Zahlungen und Mahnungen und bucht nichts. Du wählst Jahr, Quartal, Monat oder mit „Von–bis“ einen freien Zeitraum über höchstens drei Kalenderjahre; er gilt nach Rechnungsdatum.

## Spalten

| Spalte | Bedeutung |
| --- | --- |
| Umsatz netto | Rechnungen des Kunden im Zeitraum, Stornos und Korrekturen verrechnet; der Anteil und derselbe Zeitraum ein Jahr früher stehen daneben |
| Rechnungen | Zahl der Rechnungen; stornierte zählen mit, Stornos und Korrekturen nicht |
| Zahlung nach | Durchschnitt der Tage vom Rechnungsdatum bis zur Zahlung |
| Über Fälligkeit | Durchschnitt der Tage nach der Fälligkeit; vor der Fälligkeit bezahlt zählt negativ |
| Pünktlich | Anteil der Rechnungen, die am Fälligkeitstag oder früher ganz bezahlt waren |
| Mahnungen | Zahl der Zahlungserinnerungen und Mahnungen zu den Rechnungen des Zeitraums |
| Ausgebucht | Zahl der Rechnungen mit Forderungsausfall und tatsächlich ausgebuchter Betrag, auch bei Teilausbuchungen; aufgehobene Ausbuchungen fallen weg |
| Status | Neu, Aktiv, Wiederkehrend oder Eingeschlafen, darunter das Datum der letzten Rechnung |

Ein Spaltenkopf sortiert, außer beim Anteil; ein zweiter Klick dreht die Richtung. Über der Tabelle filterst du nach Name und Status; darunter steht dann, welcher Teil des Gesamtumsatzes auf die gezeigten Kunden entfällt.

Jede Zahl außer dem Anteil öffnet die Rechnungen, aus denen sie entsteht. „CSV“ lädt dieselben Zeilen in derselben Reihenfolge herunter ([CSV-Format](exporte-inhalt.md#csv-format)).

Über der Rangliste steht, wie viel Umsatz die größten ein, drei und fünf Kunden bringen. Rechnungen ohne Kontakt fehlen in der Rangliste und stehen als Summe darunter.

Rechnungen aus dem [Archiv](umzug.md) einer früheren Software zählen hier nicht, außer übernommenen [offenen Posten](umzug-offene-posten.md#schritt-3-offene-posten-übernehmen). Nach einem Umzug kann ein alter Kunde deshalb zunächst als neu erscheinen.

## Status eines Kunden

Der erste zutreffende Status gilt:

| Status | Wer dazugehört |
| --- | --- |
| Eingeschlafen | Bekam regelmäßig Rechnungen, und die letzte ist länger her als eingestellt |
| Neu | Die erste Rechnung liegt im Zeitraum |
| Wiederkehrend | Bekommt regelmäßig Rechnungen |
| Aktiv | Alle übrigen mit einer Rechnung, einem Storno oder einer Korrektur im Zeitraum |

Regelmäßig heißt: Rechnungen in mindestens drei verschiedenen Kalendermonaten der zwölf Monate bis zur letzten Rechnung. Daraus folgt:

- Wer nur einmal im Jahr eine Rechnung bekommt, schläft nie ein.
- Bei zwei Rechnungen im Jahr entscheidet der Tag: 20.07.2025, 15.01.2026 und 10.07.2026 sind regelmäßig, mit dem 05.07.2025 statt des 20.07. nicht.
- Wer 2024 jeden Monat eine Rechnung bekam und danach nur noch eine am 20.11.2025, ist nicht mehr regelmäßig. 2026 steht er deshalb nicht als eingeschlafen in der Tabelle.

### Welche Rechnungen zählen

Es zählen festgeschriebene Rechnungen, auch Abschlags- und Schlussrechnungen; Entwürfe, Stornos und Korrekturen zählen nicht.

Eine stornierte Rechnung zählt ab dem Tag des Stornos nicht mehr; ein vergangener Zeitraum behält so seinen Status, außer eine Ersatzrechnung kommt später dazu. Eine [Ersatzrechnung](rechnungen-korrigieren.md#rechnung-für-dieselbe-leistung-austauschen) zählt mit dem Datum der ursprünglichen Rechnung.

Eine Rechnung mit künftigem Datum gehört sofort zum Umsatz ihres Zeitraums, für den Status zählt sie erst ab ihrem Tag.

Hat der Kunde bis heute keine andere, zählt sie schon vorher: Wer im Juli nur eine Rechnung vom 20. Dezember hat, ist im laufenden Jahr neu, und das Datum der letzten Rechnung ist der 20. Dezember.

### Wann ein Kunde eingeschlafen ist

Im Seitenkopf stellst du ein, nach wie vielen Monaten ohne Rechnung ein Kunde als eingeschlafen gilt; vorgegeben sind drei. Gerechnet wird bis heute, bei einem vergangenen Zeitraum bis zu seinem letzten Tag.

Beispiel: Rechnungen am 15. Januar, 15. Februar und 15. März, dann keine mehr. Bis zum 15. Juni ist der Kunde nicht eingeschlafen, ab dem 16. Juni schon. Eingeschlafene Kunden stehen auch ohne Rechnung im Zeitraum in der Tabelle.

## Zahlungsdauer

Die Zahlungsdauer zählt nur ganz bezahlte, nicht stornierte Rechnungen ohne [Ratenzahlung](rechnungen-raten.md#ratenzahlung) (auch überzahlte). Offene überfällige Rechnungen gehen nicht ein, ein Kunde mit einer solchen kann also 100 % pünktlich zeigen. Bei einer ersetzten Rechnung zählen Datum und Frist der ursprünglichen.

- **Teilzahlungen:** Jeder Eingang gewichtet seinen Betrag; als Zahltag gilt der Buchungstag des Bankumsatzes bzw. der Kasse.
- **Rückzahlungen und Rücklastschriften** mindern die jüngsten vorherigen Eingänge zuerst; ein zurückgegebener Einzug verkürzt die Zahlungsdauer nicht.
- **Skonto** ist kein Eingang: Zahlt der Kunde in der Skontofrist, zählt die Rechnung als pünktlich.
- **Verrechnungen mit einer Gutschrift** bewegen kein Geld und zählen nicht als Zahlung.
