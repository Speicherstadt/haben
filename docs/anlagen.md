---
title: "Anlagen und AfA: was du abschreiben musst"
description: >-
  Anschaffungen über 800 € netto erfassen und über die Jahre abschreiben. So kommt eine Anlage ins Verzeichnis
  und die AfA in die EÜR.
---

# Anlagen und AfA

Wirtschaftsgüter, die länger als ein Jahr im Betrieb bleiben und mehr als 800 € netto kosten, etwa ein Auto oder Büromöbel, sind keine Ausgabe im Jahr des Kaufs.

Ihre Anschaffungskosten verteilen sich als Absetzung für Abnutzung (AfA) über die Nutzungsdauer. Haben führt dafür ein Anlagenverzeichnis, rechnet die AfA je Jahr aus, nimmt sie in die EÜR auf und bucht sie zum Jahresende.

## So gehst du vor

1. **Neue Anschaffung:** Lade die Rechnung als [Beleg](belege.md) hoch und wähle die Kategorie **Anlagegut (wird abgeschrieben)**. Gib Bezeichnung, Art, Abschreibung und gegebenenfalls die Nutzungsdauer an und buche den Beleg ([Anschaffung per Beleg](anlagen-beleg.md)).

    Dabei entsteht die Anlage im Verzeichnis, auf Wunsch [je Gerät eine](anlagen-beleg.md#mehrere-anlagegüter-auf-einer-rechnung).
2. **Anlage aus einer anderen Buchhaltung:** Unter **Anlagen › Anlage übernehmen** trägst du sie mit dem Restbuchwert zum Vortag ein ([Anlagen übernehmen](anlagen-uebernehmen.md)).
3. **Zum Jahresende:** Ab dem 1. Dezember buchst du unter **Anlagen** mit **AfA … buchen** die Abschreibungen des Jahres ([AfA buchen](anlagen-buchen.md)). Die Übersicht erinnert daran („Abschreibung (AfA) … buchen“).

In der EÜR steht die AfA schon vorher, sobald die Anlage im Verzeichnis ist.

Im Abschnitt **Anlage** kannst du eingerichtete Kostenstellen für KOST1 und KOST2 wählen. Die AfA-Buchung übernimmt beide Angaben. Sobald für die Anlage eine AfA- oder Eröffnungsbuchung vorliegt, sind die Kostenstellen gesperrt.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-file-document-edit-outline: **[Art und Abschreibung](anlagen-abschreibung.md)**

    Konten, Nutzungsdauer, Methoden.

- :material-server-outline: **[GWG und Sammelposten](anlagen-gwg.md)**

    Grenzen bis 800 € und 1.000 €.

- :material-truck-outline: **[Verkauf und Entnahme](anlagen-abgang.md)**

    Anlage geht aus dem Betrieb.

- :material-truck-outline: **[Firmenwagen privat](anlagen-firmenwagen.md)**

    Listenpreismethode.

</div>

Außerdem: [Degressive AfA und Elektrofahrzeuge](anlagen-degressiv.md), [Investitionsabzugsbetrag und Sonder-AfA](anlagen-iab.md), [Gemietete und geleaste Fahrzeuge](anlagen-leasing.md), [Fahrräder und E-Bikes](anlagen-fahrrad.md).

## In der EÜR

Die [EÜR](auswertungen-euer.md) bekommt je nach Bedarf diese Zeilen:

- **AfA auf immaterielle Wirtschaftsgüter** (gekaufte [Schutzrechte](anlagen-abschreibung.md#gewerbliche-schutzrechte))
- **AfA auf bewegliche Wirtschaftsgüter**
- **Sonderabschreibungen nach § 7g EStG**
- **Sofortabschreibung geringwertiger Wirtschaftsgüter**
- **Auflösung Sammelposten**
- **Restbuchwert ausgeschiedener Anlagegüter**
- bei einem [Verkauf](anlagen-abgang.md#verkauf) oder einer [Entnahme](anlagen-abgang.md#entnahme) dazu **Veräußerung oder Entnahme von Anlagevermögen**

Solange die AfA des Jahres nicht gebucht ist, kommen die Werte aus dem Abschreibungsplan, der Verkaufserlös aus der Rechnung. AfA und Privatnutzung, die ohne Anlage bzw. Fahrzeug gebucht oder übernommen sind, zählen dazu.

Danach kommen sie aus dem Journal ([EÜR nach Zufluss und Abfluss](auswertungen-euer.md#eür-nach-zufluss-und-abfluss)). Der [Abgleich](buchhaltung-abgleich.md) prüft, dass gebuchte AfA und Plan übereinstimmen.

Im [Jahresexport](exporte-jahresarchiv.md#jahresexport) liegt das Anlagenverzeichnis als `anlagen/anlagenverzeichnis.csv`. Ein eigenes Programm liest es über die [REST-API](api-leistungen.md#anlagen).

## Grenzen

- **Bewegliche Wirtschaftsgüter, Software und gekaufte [gewerbliche Schutzrechte](anlagen-abschreibung.md#gewerbliche-schutzrechte)**, keine Gebäude, kein Firmenwert und keine anderen immateriellen Wirtschaftsgüter.
- **Methoden:** lineare und degressive AfA, die Staffel für Elektrofahrzeuge, GWG und Sammelposten. Leistungs-AfA und Absetzungen für außergewöhnliche Abnutzung sind nicht verfügbar.
- **Degressive AfA** nur für Anschaffungen ab 2020 in den [genannten Zeiträumen](anlagen-degressiv.md#degressive-afa); ältere degressive Anlagen übernimmst du linear mit Restbuchwert.
- **Gebuchte AfA** lässt sich nicht stornieren.
- **Entnahme:** Haben versteuert sie immer mit 19 % ([Grenzen der Entnahme](anlagen-abgang.md#grenzen-der-entnahme)).
- **Private Nutzung:** Die Grenzen stehen beim [Firmenwagen](anlagen-firmenwagen.md#grenzen-der-privatnutzung).
- **Kontenzuordnung** vor dem Echtbetrieb mit dem Steuerberater abgleichen.
