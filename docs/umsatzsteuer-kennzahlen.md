---
title: "Kennzahlen 81, 86 und 87: woher die Zahlen kommen"
description: >-
  Wie Haben die Kennzahlen der Voranmeldung aus den Buchungen rechnet, welcher Umsatz wann zählt, Leistungstag
  bei Soll und Fremdwährung.
---

# Wie die Kennzahlen entstehen

Haben rechnet die Kennzahlen wie DATEV aus Konto und Steuerschlüssel der Buchungen im Zeitraum ([Steuerschlüssel und Kennzahlen](buchhaltung-steuerschluessel.md)), nicht aus einer eigenen Eingabe. Welcher Vorgang in welchem Zeitraum zählt, steht hier und unter [Umsätze ohne Steuer](umsatzsteuer-ohne-steuer.md) sowie [Vorsteuer und § 13b](umsatzsteuer-vorsteuer.md).

Ob das Journal in sich und zu den gespeicherten Daten passt, prüft der [Abgleich](buchhaltung-abgleich.md). Gesendete Voranmeldungen ändern sich durch Updates nicht. Bei mehreren [Betrieben](buchhaltung-betriebe-steuer.md#umsatzsteuer-je-betrieb) führt **Je Betrieb aufschlüsseln** unter den Kennzahlen zu Umsatzsteuer, Vorsteuer und Zahllast je Betrieb in **Auswertungen › Betriebe**.

## Umsatzsteuer (Kz 81, 86 und 87)

| Versteuerung | Maßgeblich | Quelle |
| --- | --- | --- |
| Ist (vereinnahmte Entgelte) | Buchungsdatum des Zahlungseingangs | Zuordnungen im [Bankabgleich](bank.md). Bei Teilzahlungen zählt der Anteil der Zahlung, bei mehreren Steuersätzen anteilig je Satz. Aufgehobene Zuordnungen wirken am Tag der Aufhebung ([Zuordnung aufheben](bank-aufheben.md)). |
| Soll (vereinbarte Entgelte) | [Leistungstag](#leistungstag-bei-soll-versteuerung), ohne Angabe das Rechnungsdatum; Ausnahmen: [Anzahlungen](rechnungen-abschlaege.md#wann-die-umsatzsteuer-entsteht) und [Vorauszahlungen auf normale Rechnungen](rechnungen-abschlaege.md#vorauszahlung-auf-normale-rechnungen) | Festgeschriebene Rechnungen, Stornos und Korrekturen des Monats je Steuersatz; auf schon bezahltes Entgelt mindern Storno und Korrektur erst mit der [Rückzahlung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung). |

Kz 81 ist die Bemessungsgrundlage zu 19 %, Kz 86 die zu 7 %. Dazu zählen:

- regulär besteuerte Rechnungen,
- Bankumsätze, die [direkt auf eine Einnahmekategorie](bank-kategorie.md) gebucht sind, bei Ist und Soll am Buchungstag; eine nicht steuerbare Einnahme zählt nicht,
- Bareinnahmen ohne Rechnung im [Kassenbuch](kasse-bareinnahme.md) und [freie Buchungen mit Steuerschlüssel](buchhaltung-manuell.md) einschließlich der Sachentnahme,
- in Kz 81 die private Nutzung von [Firmenwagen](anlagen-firmenwagen.md#private-nutzung-von-firmenwagen), auch [gemieteter und geleaster](anlagen-leasing.md#gemietete-und-geleaste-fahrzeuge), und von [Fahrrädern](anlagen-fahrrad.md#private-nutzung-von-fahrrädern-und-e-bikes) im Monat der Nutzung und die Entnahme einer Anlage mit Vorsteuerabzug im Monat der Entnahme ([Entnahme](anlagen-abgang.md#entnahme)), beide auch bei Ist,
- in Kz 81 der [Privatanteil laut Fahrtenbuch](fahrtenbuch.md#privatanteil-buchen) im letzten Monat seines Zeitraums, auch bei Ist,
- in Kz 81 der [Sachbezug Dienstwagen](lohn-dienstwagen.md#buchung-und-umsatzsteuer) aus dem Lohn im abgerechneten Monat, auch bei Ist.

Kz 87 ist die Bemessungsgrundlage zu 0 % nach [§ 12 Abs. 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__12.html) für Photovoltaikanlagen ([Anleitung zur Umsatzsteuer-Voranmeldung 2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/2025-12-29-vordruckmuster-USt-voranmeldung-2026.pdf?__blob=publicationFile&v=7#page=9), Zeile 15); wann 0 % gilt, steht unter [Umsatzsteuer auf der Rechnung](rechnungen-steuerbehandlungen.md#regulaer).

In Kz 87 stehen die Positionen zu 0 % regulär besteuerter Rechnungen, im selben Zeitraum wie Kz 81 und 86. Den Steuersatz von 0 % gibt es ab 2023 ([UStAE 12.1 Abs. 1](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=44#page=460)).

Ohne Kennzahl bleiben 0 %:

- in [freien Buchungen](buchhaltung-manuell.md) mit dem Schlüssel `frei`,
- in [übernommenen Rechnungen](umzug-buchung.md#wie-gebucht-wird),
- in Rechnungen, die Haben noch auf 8200 bzw. 4200 mit `frei` gebucht hat. Zahlungen, Ausbuchungen, Stornos und Korrekturen, die Haben heute dazu bucht, zählen in Kz 87.

Darauf weist die Vorprüfung hin. Gehören sie in Kz 87, trägst du sie unter [Werte von Hand ändern](umsatzsteuer-abgeben.md#werte-von-hand-ändern) ein; die [Umsatzsteuererklärung](jahreserklaerung-umsatzsteuer.md#umsatzsteuererklärung) rechnet Haben ohne sie.

Ausbuchungen (§ 17 UStG, gewährtes Skonto und Forderungsausfall, siehe [Bank](bank-skonto.md#rest-ausbuchen-skonto-und-forderungsausfall)) mindern bei Soll Kz 81, 86 bzw. 87 und die Steuer im Monat der Ausbuchung, anteilig je Steuersatz. Bei Ist zählt nur, was bezahlt wurde.

Ein Forderungsausfall bei Soll steht zusätzlich in Kz 50, der Minderung der Bemessungsgrundlage ([§ 17 Abs. 2 Nr. 1 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html), [Anleitung zur UStVA 2026](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz50)). Kz 50 ist in Kz 81, 86 und 87 schon enthalten und ändert die Zahllast nicht; Skonto zählt dort nicht.

Zahlt der Kunde doch, steigen Kz 81, 86 und 87 im Monat der Aufhebung wieder; Kz 50 ist nie negativ. Die [Umsatzsteuererklärung](jahreserklaerung-umsatzsteuer.md#umsatzsteuererklärung) übermittelt die Summe des Jahres in Kz 650.

## Leistungstag bei Soll-Versteuerung

Bei Soll-Versteuerung entsteht die Umsatzsteuer mit Ablauf des Voranmeldungszeitraums, in dem die Leistung ausgeführt ist, nicht mit der Rechnung ([§ 13 Abs. 1 Nr. 1 Buchst. a Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)). Haben nimmt dafür den **Leistungstag**: **Leistung bis**, ist nur **Leistung von** angegeben dieser Tag, ohne Angabe das Rechnungsdatum.

Beispiel: Beratung im Oktober, Rechnung vom 03.11. mit Leistungszeitraum 01.10. bis 31.10.: Die Steuer gehört in die Voranmeldung für Oktober. Das gilt unabhängig von Ist und Soll auch für Kz 21, 43 und 48 sowie für EU-Dienstleistungen in der ZM.

Nicht nach dem Leistungstag zählen Anzahlungen vor der Leistung (die Steuer entsteht mit der Zahlung, [Abschlags- und Schlussrechnung](rechnungen-abschlaege.md#wann-die-umsatzsteuer-entsteht)), Stornos und Korrekturen (im Monat ihres Datums, § 17 UStG) sowie die [Sonderfälle Kz 41, 45 und 60](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60).

Weicht der Meldetag vom Rechnungsdatum ab und hast du die Voranmeldung für den Meldetag schon abgegeben, zeigt Haben nach dem Festschreiben an der Rechnung den Zeitraum und den Betrag an.

Fehlt der Umsatz in der abgegebenen Voranmeldung, lege für diesen Zeitraum eine [berichtigte Anmeldung](umsatzsteuer-abgeben.md#berichtigte-anmeldung) an ([§ 153 Abs. 1 AO](https://www.gesetze-im-internet.de/ao_1977/__153.html)).

Vereinbarte **Teilleistungen** (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG) schreibst du als eigene Rechnungen, je Teilleistung mit ihrem Leistungszeitraum, oder als Abschlag mit **Teilleistung bereits erbracht**.

## Fremdwährung

Belege und Rechnungen in Fremdwährung zählen mit ihren Euro-Beträgen, umgerechnet mit dem Umsatzsteuer-Umrechnungskurs des BMF für den Monat (§ 16 Abs. 6 UStG) oder dem eingetragenen Kurs.

Das gilt auch für § 13b: Haben rechnet das Netto um und die Steuer daraus. Kursdifferenzen beim Bezahlen ändern die Umsatzsteuer nicht. Bei Ist-Versteuerung lassen sich Rechnungen in Fremdwährung mit deutscher Steuer nicht festschreiben ([Rechnungen in Fremdwährung](rechnungen-ausland.md#rechnungen-in-fremdwährung)).
