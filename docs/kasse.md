---
title: "Kassenbuch für Bargeld führen"
description: >-
  Bargeldbewegungen GoBD-gerecht festhalten: was ins Kassenbuch kommt, Regeln, Zählen und Auswertungen.
---

# Kassenbuch

Unter **Kasse** führst du das Kassenbuch für Bargeld: jede Bewegung mit fortlaufender Nummer, Datum, Text, Betrag und dem Bestand danach. Wer nur selten bar bezahlt, braucht es meist nicht; privat ausgelegte Belege laufen über **Privat bezahlt** (siehe [Belege](belege-bezahlen.md#bezahlung)).

## Was ins Kassenbuch kommt

| Art | Buchung (SKR03, SKR04 in Klammern) | Wann |
| --- | --- | --- |
| Beleg | Aufwand und Vorsteuer an 1000 Kasse (1600); bei § 13b oder Erwerb mit früherem Tag der Entstehung 1600 Verbindlichkeiten an 1000 Kasse (3300 an 1600) zum Belegdatum, siehe [Zahlung zum Beleg](buchhaltung-buchungssaetze-belege.md#zahlung-zum-beleg) | automatisch beim Buchen eines Belegs mit **Bar aus der Kasse** |
| Rechnung bar bezahlt | 1000 Kasse an 1400 Forderungen (1600 an 1200) | ein Kunde bezahlt eine Ausgangsrechnung bar, siehe [unten](kasse-rechnung.md#rechnung-bar-bezahlt) |
| Bareinnahme ohne Rechnung | 1000 Kasse an Erlöse und Umsatzsteuer (1600 an Erlöse und Umsatzsteuer); Spende und Zuschuss an 8603 Sonstige betriebliche Erträge (4830), siehe [unten](kasse-bareinnahme.md#bareinnahme-ohne-rechnung) | Barverkauf an Privatkunden ohne Rechnung, auch als Tagessumme; mit Sphären auch Spende und Zuschuss |
| Einlage | 1000 Kasse an 1890 Privateinlagen (1600 an 2180) | privates Geld in die Kasse, z. B. Wechselgeld |
| Entnahme | 1800 Privatentnahmen an 1000 Kasse (2100 an 1600) | Geld aus der Kasse für private Zwecke |
| Abhebung von der Bank | 1000 Kasse an 1360 Geldtransit (1600 an 1460) | Geld vom Geschäftskonto in die Kasse |
| Einzahlung auf die Bank | 1360 Geldtransit an 1000 Kasse (1460 an 1600) | Geld aus der Kasse auf das Geschäftskonto |

In einer GmbH oder UG heißen Einlage und Entnahme „Vom Gesellschafter“ und „An den Gesellschafter“ und buchen gegen das Gesellschafter-Verrechnungskonto (SKR03 0730, SKR04 3510), siehe [Rechtsform](einrichtung-rechtsform.md#rechtsform-einzelunternehmen-ek-gbr-gmbh-oder-ug).

In einer GbR wählst du bei Einlage und Entnahme den Gesellschafter; die [Feststellung](jahreserklaerung.md#feststellung-für-die-gbr) weist sie je Gesellschafter aus.

Bei Abhebung und Einzahlung ordnest du den Umsatz auf dem Bankkonto im [Bankabgleich](bank.md) als **Geldtransit** zu; dann ist das Geldtransitkonto wieder ausgeglichen.

## Regeln

- Jede Zeile wird sofort gebucht und festgeschrieben. Ändern oder Löschen geht nicht (GoBD), auch nicht in der Datenbank.
- Eine falsche Zeile hebst du mit **Stornieren** auf: Haben schreibt eine Gegenzeile mit neuer Nummer und heutigem Datum und bucht auf denselben Konten gegen (nach einem Wechsel des Kontenrahmens auf den entsprechenden).

    Danach trägst du sie richtig neu ein. Bar bezahlte Belege sind gebucht und lassen sich hier nicht stornieren; das geht am Beleg selbst mit **Beleg stornieren**, dann schreibt Haben die Gegenzeile ins Kassenbuch (siehe [Belege](belege-stornieren.md)).
- Der Kassenbestand darf an keinem Tag negativ sein. Würde eine Zeile ihn ins Minus bringen, auch an einem späteren Tag, lehnt Haben sie mit dem Datum ab.

    Dann fehlt eine frühere Bewegung, etwa eine Einlage oder Abhebung. Trage sie zuerst ein.
- Datum in der Zukunft ist nicht möglich.
- „Übernommene Kassenbewegungen“ aus dem [JSON-Eingang für Umzüge](belegimport.md) lassen sich hier nicht einzeln stornieren; eine Korrektur stimmst du mit dem übernommenen Originaljournal ab.

Bucht die [Eröffnung aus dem DATEV-Stapel](umzug-gmbh.md#eröffnung-aus-dem-datev-stapel-gmbh-und-ug) (GmbH, UG) einen Kassenbestand, ist er der Anfangsbestand im Kassenbuch; erfasse ihn nicht zusätzlich als Einlage.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-bank-outline: **[Rechnung bar bezahlt](kasse-rechnung.md)**

    Teilzahlung, Skonto, Storno.

- :material-receipt-text-outline: **[Bareinnahme ohne Rechnung](kasse-bareinnahme.md)**

    Marktstand und Tagessumme.

- :material-account-cash-outline: **[Kasse zählen](kasse-zaehlen.md)**

    Zählprotokoll und Differenz.

- :material-file-document-edit-outline: **[Auswertungen](kasse-auswertungen.md)**

    PDF, CSV und Grenzen.

</div>

Außerdem: [Belege zu Einlage, Entnahme und Geldtransit](kasse-belege.md).
