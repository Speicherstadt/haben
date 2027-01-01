---
title: "Privatanteil bei gemischt genutzten Belegen"
description: >-
  Privatanteil abspalten, die 10-%-Grenze für die Vorsteuer beachten und die Wohnungsmiete nach Fläche teilen
  (Einzelunternehmen und GbR).
---

# Privatanteil

Den Privatanteil gibt es im Einzelunternehmen und in der GbR; bei einer GmbH oder UG fehlt er (siehe [Rechtsform](einrichtung-rechtsform.md#rechtsform-einzelunternehmen-ek-gbr-gmbh-oder-ug)). Wird etwas auch privat genutzt, etwa der Handy- oder Internetvertrag:

1. Im Menü **⋯** der Position **Privatanteil abspalten** wählen (nicht bei Anlagen und Einfuhrumsatzsteuer). Darunter steht dann die Zeile **davon privat**.
2. Den Prozentsatz (0,01 bis 99,99) oder den Betrag eingeben. Es gilt das Feld, das du zuletzt geändert hast.

Weicht die Umsatzsteuer unter **laut Beleg** von der gerechneten ab, teilt Haben die laut Beleg, außer bei einer [Abrechnung über einen Zeitraum](belege-abrechnung.md). Änderst du sie später, rechnet Haben den privaten Teil aus dem Prozentsatz neu. Steht unter dem Prozentfeld „Gilt als Betrag“, bleibt stattdessen der Betrag; soll der Prozentsatz gelten, trag ihn neu ein.

Der Satz hat bis zu zwei Nachkommastellen, etwa 81,63. Das ist eine Festlegung von Haben, keine gesetzliche Regel.

- **Mehr Stellen** rundet Haben nicht selbst. Das Feld meldet beim Verlassen das Ergebnis, etwa „Betrieblich 18,37 %, privat 81,63 %“, und lässt die Eingabe stehen.
- **Speichern:** Gespeichert wird der Beleg erst, wenn der Satz höchstens zwei Nachkommastellen hat.
- **Gespeichert** wird der Betrag, nicht der Satz. Ein eingetippter Satz mit Nachkommastellen öffnet deshalb danach als Betrag:
    - Das Prozentfeld zeigt den Satz, den der Betrag ergibt, mit dem Hinweis „Gilt als Betrag“.
    - Bis etwa 100 € kann er in der letzten Stelle abweichen, etwa 81,62 statt 81,63 bei 34,99 €. Die Beträge bleiben dieselben.
    - Ergibt ein ganzer Prozentsatz dieselben Beträge, öffnet die Zeile mit ihm, etwa 82 % bei 1,00 €.

**Fremdwährung:** Haben speichert den privaten Nettobetrag in der Belegwährung. Zwei Bruttobeträge können dasselbe Netto ergeben.

Bei 20,24 USD brutto (17,01 USD netto und 3,23 USD Steuer) ergeben etwa sowohl 10,11 als auch 10,12 USD privat ein Netto von 8,50 USD. Erkennt Haben beim Öffnen 50 %, zeigt es dafür 10,12 USD an. Gibst du diesen Betrag erneut ein, bleibt das private Netto bei 8,50 USD.

## Ganz privat und Buchung

Für eine ganz private Position wählst du **Privatentnahme**. Beim gemischt genutzten Telefon teilt Haben zum Beispiel 47,60 € mit 20 % Privatanteil so auf:

```
4920 Telefon             32,00
1576 Vorsteuer 19 %       6,08
1800 Privatentnahmen      9,52   an  1600 Verbindlichkeiten   47,60
```

[Ohne Vorsteuerabzug](belege-buchen.md#ohne-vorsteuerabzug) wird der betriebliche Teil samt Steuer Ausgabe, im Beispiel 38,08 €. Gerundet werden Brutto- und Steueranteil je kaufmännisch: 40 % von 34,99 € mit 5,59 € Steuer sind 14,00 € Entnahme mit 2,24 € Steuer; abziehbar bleiben 3,35 €.

**Vorgaben je Kategorie** stellst du in den [Einstellungen](einrichtung-vorgaben.md#privatanteile) ein (Telefon, Internet). Wählst du eine solche Kategorie, schlägt Haben den Anteil unter der Position vor: **Privatanteil 40 %** legt die Zeile an, **Nur betrieblich** blendet den Vorschlag aus.

Bei Anlagegütern gibt es keinen Privatanteil; für Firmenwagen mit mehr als 50 % betrieblicher Nutzung, auch [gemietete und geleaste](anlagen-leasing.md#gemietete-und-geleaste-fahrzeuge), gilt die [Listenpreismethode](anlagen-firmenwagen.md#private-nutzung-von-firmenwagen).

**Ältere gebuchte Belege** haben einen Privatanteil für den ganzen Beleg statt je Position. Haben zeigt ihn mit dem gebuchten Satz unter jeder Position als **davon privat**. Netto und Steuer sind dort je für sich gerundet, der Betrag kann deshalb um einen Cent abweichen.

## Mindestnutzung für den Vorsteuerabzug

Nutzt du einen einzelnen Gegenstand zu weniger als 10 % betrieblich, entfällt der gesamte Vorsteuerabzug ([§ 15 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)). Bei genau 90 % privat bleibt der anteilige Abzug möglich.

- Bei **Hardware** und **Wareneinkauf** mit mehr als 90 % Privatanteil bleibt der betriebliche Rest brutto als Aufwand stehen. Kläre mit deiner Steuerberatung, ob du ihn ansetzen kannst. Mit **Ganze Position als Privatentnahme** erfasst du stattdessen den vollen Betrag privat.
- Entfällt der Abzug wegen der Mindestnutzung, brauchst du für weitere Positionen mit Vorsteuerabzug zum selben Steuersatz einen **eigenen Beleg**.
- Bei **§ 13b** und **innergemeinschaftlichem Erwerb** unterstützt Haben die Aufteilung unterhalb der Mindestnutzung nicht.
- Würde die **Rundung auf Cent** den Vorsteuerabzug ändern, hält Haben beim Speichern an. Bei 34,99 € ergeben zum Beispiel 90 % und 90,01 % privat beide 31,49 €.

Für Telefon- und Internetverträge und andere sonstige Leistungen gilt die Grenze nicht. Erfasse einzeln zuordenbare Waren getrennt nach betrieblichem und privatem Einkauf ([UStAE 15.2c Abs. 2 Nr. 1](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/ae-15-2c.html)).

## Nach Fläche

Nutzt du einen Raum deiner Wohnung betrieblich, etwa als Lager oder Werkstatt, teilt sich die Miete der Wohnung nach der Fläche.

Das geht bei **Miete für Geschäftsräume** und beim **Häuslichen Arbeitszimmer**:

1. Im Menü **⋯** **Privatanteil nach Fläche** wählen.
2. Statt des Satzes zwei Flächen in qm eintragen, etwa 14,77 qm betrieblich von 80,42 qm. Darunter steht die Rechnung:

    ```
    = 18,3661 % betrieblich, aufgerundet auf 18,37 %, privat 81,63 %
    ```

Dabei gilt:

- **Runden:** Der betriebliche Anteil wird auf zwei Nachkommastellen aufgerundet, privat ist der Rest. Das ist eine Festlegung von Haben, keine gesetzliche Regel.
- **Entnahme:** Die Entnahme rechnet Haben daraus wie bei einem Satz und zeigt sie nur an.
- **Gespeichert** werden beide Flächen, wieder geöffnet steht die Zeile mit ihnen da.
- **Position hinzufügen** übernimmt die Flächen der vorigen Position. Das Kreuz entfernt die Zeile.

## Häusliches Arbeitszimmer

Ein häusliches Arbeitszimmer ([§ 4 Abs. 5 Satz 1 Nr. 6b EStG](https://www.gesetze-im-internet.de/estg/__4.html)) gehört in der Anlage EÜR nicht zur Miete, sondern „ausschließlich“ in die eigene Zeile des Arbeitszimmers ([Anleitung zur Anlage EÜR 2025](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), Zeile 65).

- **Kategorie:** Dorthin bringt ihn die Kategorie **Häusliches Arbeitszimmer (abziehbarer Anteil)** ([Anlage EÜR](jahreserklaerung-euer.md#anlage-eür)). Lege den Anteil deshalb als eigene Position mit dieser Kategorie an.
- **Nach Fläche:** Den Privatanteil gibt es seit [#2853](https://github.com/Speicherstadt/haben/issues/2853) auch für sie; bei **Miete für Geschäftsräume** steht der betriebliche Teil in der Zeile der Miete.
- **Jahrespauschale:** Hast du für das Jahr die [Jahrespauschale](pauschalen-arbeitszimmer.md#arbeitszimmer-jahrespauschale) gebucht, gehören die Belege nicht zusätzlich dorthin.
- **Tagespauschale** (Nr. 6c): Dafür brauchst du keine Fläche.

Die [Jahresaufstellung](pauschalen-aufstellung.md#jahresaufstellung-für-den-steuerberater) an der Anlage EÜR nennt je Beleg dessen Fläche; hat ein Beleg zwei Räume, bleibt sie dort leer.

**Miete falsch gewählt?** Erfasst jemand eine Wohnungsmiete als **Miete für Geschäftsräume** und setzt darunter „davon privat“ oder „Privatanteil nach Fläche“, steht unter dem Anteil der Hinweis *Arbeitszimmer in der Wohnung?*.

Der Knopf **Kategorie auf Häusliches Arbeitszimmer stellen** stellt die Kategorie der Position um, der Anteil bleibt stehen; ohne Klick ändert sich nichts. Ein Lager oder eine Werkstatt in der Wohnung ist kein häusliches Arbeitszimmer: Die Kategorie bleibt **Miete für Geschäftsräume**, der betriebliche Anteil bleibt in der Zeile der Miete, und den Hinweis gibt es nur für ein Arbeitszimmer.
