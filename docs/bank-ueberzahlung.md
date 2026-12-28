---
title: "Überzahlung und Guthaben-Aufladung buchen"
description: >-
  Ein Kunde zahlt zu viel und bekommt Geld zurück, oder du lädst ein Guthaben beim Anbieter auf: so buchst du beides.
---

# Überzahlung und Aufladung

Hier geht es um Geld, zu dem es noch keine passende Rechnung gibt: zu viel gezahlt vom Kunden oder vorab aufgeladen von dir.

## Überzahlung eines Kunden

Zahlt ein Kunde mehr, als die Rechnung offen hat, etwa doppelt oder auf eine schon bezahlte Rechnung, gehört der Mehrbetrag nicht zum Entgelt für die Leistung ([§ 10 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__10.html)). Haben bucht ihn erfolgsneutral auf das Verrechnungskonto (durchlaufende Posten), bis du ihn zurückzahlst.

1. Den Eingang anklicken und die Rechnung wählen. Ist der Eingang höher als ihr offener Betrag (Rechnung in Euro, ohne offene Korrektur), steht am Pfeil neben **Zuordnen** unter **Rest ausbuchen** der Knopf **Voll zuordnen, Rest … als Überzahlung**.

    - Gebucht wird eine [Aufteilung](bank-zuordnen.md#aufteilen-splitbuchung), die du nur gemeinsam aufhebst.
    - Ein Eingang ganz ohne Rechnung geht über **Direkt buchen** und **Überzahlung eines Kunden**.
2. Zahlst du zurück, den Ausgang anklicken, **Direkt buchen** und **Rückzahlung einer Überzahlung** wählen.

    Unter **Überzahlung** steht jede mit offenem Rest; vorbelegt ist die derselben Gegenpartei, deren Rest genau zum Ausgang passt, sonst ihre älteste, ohne eine dieser Gegenpartei die älteste überhaupt. **Buchen** klicken.

Beispiel: Rechnung über 100,00 €, der Kunde überweist 120,00 €. Die 100,00 € bucht Haben wie jede Zahlung, die 20,00 €:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1200 Bank | 1800 Bank | 20,00 | |
| 1590 Verrechnungskonto (durchlaufende Posten) | 1370 Verrechnungskonto (durchlaufende Posten) | | 20,00 |

Die Rückzahlung bucht dieselben Konten mit vertauschten Seiten. Voranmeldung und EÜR ändern sich nicht; in der Bilanz von GmbH und UG steht ein offener Rest unter den sonstigen Verbindlichkeiten.

- Eine Überzahlung kann in Teilen zurückgezahlt werden, zusammen höchstens bis zu ihrem Betrag. Unter **Zugeordnet** steht bei der Rückzahlung, von welchem Tag die Überzahlung stammt.
- Eine Überzahlung hebst du erst auf, wenn ihre Rückzahlungen aufgehoben sind.
- Soll der Mehrbetrag eine spätere Rechnung bezahlen, ordnest du nur den Betrag der Rechnung zu und den offenen Rest später der neuen Rechnung ([Teilzahlungen](bank-zuordnen.md#teilzahlungen-und-mehrere-zuordnungen)).

## Aufladung eines Guthabens

Zahlst du ein Guthaben ein, das erst später über eine Rechnung verbraucht wird, etwa beim Mobilfunk- oder Hosting-Anbieter, gibt es beim Mehrzweck-Gutschein für die Aufladung selbst keine Rechnung. Dann ordnest du den Umsatz als **Aufladung Guthaben** zu und wählst die Ausgabe-**Kategorie**.

Gebucht wird das Konto der Kategorie gegen die Bank, ohne Vorsteuer und ohne Beleg; im Einzelunternehmen ist die Aufladung im Monat der Zahlung Betriebsausgabe (§ 11 Abs. 2 EStG).

Die Aufladung trägt keine Umsatzsteuer (§ 3 Abs. 15 UStG); ein Einzweck-Gutschein ist dagegen schon eine Leistung mit Rechnung (§ 3 Abs. 14 UStG) und geht über [Belege](belege.md). Faustregel: Gibt es zur Zahlung selbst eine Rechnung mit Umsatzsteuer, buchst du den Beleg, sonst die Aufladung. Die Einordnung im Einzelfall mit Steuerberatung abstimmen.

Die spätere Rechnung über den Verbrauch buchst du als Beleg und [verrechnest sie dort mit der Aufladung](belege-verrechnen.md#mit-einer-aufladung-verrechnen) ([#1908](https://github.com/Speicherstadt/haben/issues/1908)). Erst sie bringt die Vorsteuer. Eine verrechnete Aufladung hebst du erst auf, wenn die Verrechnung aufgehoben ist. Wie viel Guthaben übrig ist, steht am [Kontakt des Anbieters](kontakte.md#restguthaben-beim-anbieter).

In GmbH und UG gibt es die Aufladung nicht: Dort bleibt der gezahlte Betrag bis zur Rechnung ein Vermögensgegenstand (§ 246 Abs. 1 Satz 1 HGB). Dasselbe gilt im [bilanzierenden Einzelunternehmen](einzelunternehmen-bilanz.md): Nutze sie dort nicht, auch die Verrechnung gibt es nicht.
