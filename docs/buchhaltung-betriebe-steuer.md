---
title: "Steuern je Betrieb: Umsatzsteuer und EÜR"
description: >-
  Umsatzsteuer, Zahlungen ans Finanzamt und EÜR je Betrieb: wie Haben aufteilt, was fest bleibt und was du mit
  der Steuerberatung abstimmst.
---

# Steuern je Betrieb

Diese Seite gehört zu [Mehrere Betriebe](buchhaltung-betriebe.md).

> [!IMPORTANT]
> Voranmeldung und Umsatzsteuererklärung gibst du für alle Betriebe zusammen ab ([§ 2 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__2.html)); nur den Vorsteuerabzug wählst du je Betrieb.

Für jeden Betrieb ist dagegen eine eigene Anlage EÜR zu übermitteln ([Anleitung zur EÜR](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), „Allgemeines“).

## Umsatzsteuer je Betrieb

Der Schalter **Umsatzsteuer** neben **Ergebnis** zeigt für einen Monat oder ein Quartal wie in der [Voranmeldung](umsatzsteuer.md) Umsatzsteuer, Vorsteuer und Zahllast je Betrieb.

- **n Kennzahlen** öffnet Bemessung und Steuer je Kennzahl.
- Der Name des Betriebs führt zu seinen Buchungen im Ergebnis (bei einem Quartal für das ganze Jahr).
- Die Steuer folgt der KOST1 der Erlös- und Aufwandszeilen, bei Ist-Versteuerung der Zahlung.

Alle Gruppen ergeben zusammen die Kennzahlen der Voranmeldung, wie gebucht. Darunter stehen die Rundung auf volle Euro, im letzten Zeitraum des Jahres die Sondervorauszahlung (Kz 39) und Kz 83.

### Unter „Ohne KOST1“

Dort steht:

- was keine KOST1 trägt: Rechnungspositionen ohne KOST1, Steuerzeilen und Umsätze zu 0 % aus älteren Buchungen, Bareinnahmen ohne gewählte KOST1, freie Buchungen (samt Sachentnahme) und Fremdrechnungen ohne KOST1;
- was die Voranmeldung nicht aus Buchungen nimmt: die private Nutzung von Fahrzeugen, entnommene Anlagen, Umsätze als Kleinunternehmer und Kz 43 und 48 nach dem Leistungstag von Rechnungen ohne KOST1.

Die Bemessungsgrundlage von Skonto und Forderungsausfall trägt selbst keine KOST1. Sie steht bei den Betrieben ihrer Steuerzeilen, im Verhältnis der Steuerbeträge mit Vorzeichen; Gesamt und Kz 50 bleiben gleich.

Ohne Steuerzeile (0 %, steuerfrei) teilt sie nach den Erlösen der Rechnung zu 0 % je KOST1.

### Kz 43 und 48

Sie zählen bei Ist und Soll im Zeitraum der Leistung. Sie folgen der KOST1 der Rechnung, geteilt nach deren Erlösen je KOST1; eine spätere Verrechnung ändert den Monat der Leistung nicht.

- **Korrektur:** Sie zählt in ihrem Zeitraum bei der KOST1 ihrer Positionen.
- **Abgezogene Anzahlung:** Sie zählt mit der Schlussrechnung bei deren KOST1, auch wenn ihr Erlös bei EÜR [ohne Kostenstelle](buchhaltung-kostenstellen-steuer.md#schlussrechnungen-mit-abschlägen) gebucht ist.

    Deshalb mindert auch eine Korrektur der Schlussrechnung dort, selbst wenn sie zum Teil ohne Kostenstelle gebucht ist. Eine Teilleistung bleibt, wo sie gebucht ist.
- **Rechnung schon bezahlt:** Korrektur und Storno mindern erst mit der [Rückzahlung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung), bei der KOST1 des Belegs, dem du sie zuordnest.
- **Storno nach einer erstatteten Korrektur:** Haben storniert auch die Korrektur.

    Zahlt der Kunde deren Betrag zurück, erhöht das die Kennzahl bei der KOST1 der Korrektur.

    Erstattest du vorher die ganze Rechnung, ist der Betrag darin schon abgezogen, und die Zahlung des Kunden ändert nichts mehr.
- **Rechnung nur zum Teil bezahlt:** Der unbezahlte Teil mindert schon im Monat der Korrektur oder des Stornos, nur die Überzahlung erst mit der Rückzahlung.

    Er zählt zuerst bei den Korrekturen, von der ältesten an, dann anteilig bei den Stornos. Jede weitere Zahlung oder Verrechnung kann ihn neu verteilen, auch auf andere Betriebe. Diese Verteilung ist eine Vorgabe von Haben.

## Zahlungen ans Finanzamt

Für ein **Jahr** zeigt die Ansicht, wie sich die Zahlungen auf die Betriebe verteilen, mit den Zeilen der Anlage EÜR für gezahlte und erstattete Umsatzsteuer. Ein negativer Anteil ist eine Erstattung, auch wenn insgesamt gezahlt wird.

- **Voranmeldung:** Jeder Betrieb trägt seine gebuchte Zahllast im Zeitraum, abzüglich dessen, was ihm für den Zeitraum schon zugeordnet ist. Weicht die Zahlung ab, etwa bei einer Teilzahlung, teilt Haben anteilig.
- **Sondervorauszahlung:** Haben teilt sie nach den Anteilen des Vorjahres und rechnet sie im letzten Zeitraum mit denselben an.
- **Abschluss:** Jeder Betrieb trägt seine Zahllast des Jahres abzüglich des schon Zugeordneten.

### Betrieb für Buchungen ohne KOST1

Er trägt, was die anderen Betriebe an einer Zahlung nicht tragen:

- die Rundung,
- die Abweichung der Kz 83 von der gebuchten Zahllast,
- Zahlungen ohne Bezug, die keine Voranmeldung genau treffen,
- ohne Grundlage im Vorjahr die Sondervorauszahlung.

Dazu kommen Buchungen ohne Zuordnung wie übernommene; sie stehen im Dialog seiner Zahlungen als eigene Zeile.

### Wann die Aufteilung fest wird

Haben teilt beim Lesen nach dem heutigen Journal; buchst du später im Zeitraum, teilt es auch frühere Zahlungen neu.

Das gilt nicht mehr, sobald die erste Anlage EÜR des Jahres übermittelt oder vermerkt ist, mit Abgabe je Betrieb die eines beliebigen Betriebs.

Die Aufteilung der Zahlungen, die darin zählen, bleibt dann für alle Betriebe, wie sie bei der Abgabe war. Eine spätere Buchung gleicht die nächste Zahlung für denselben Zeitraum aus, die noch nicht fest ist, sonst den Abschluss.

Hast du die Anlage EÜR ohne eingeschaltete Betriebe oder mit einer Version von Haben abgegeben, die die Aufteilung noch nicht festhielt, teilt Haben dieses Jahr weiter nach dem heutigen Journal.

Werte, die du daraus schon übernommen hast, können sich dann ändern.

Die Anleitung zur Anlage EÜR verlangt bei mehreren Betrieben eine Aufteilung „entsprechend der auf den einzelnen Betrieb entfallenden Zahlungen“, sagt aber nicht, wie diese zu bestimmen sind ([Anleitung 2026, Zeile 59](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2026)).

Die Aufteilung ist daher eine Vorgabe von Haben; stimme sie mit der Steuerberatung ab. Buchungen, Voranmeldung und Export ändern sich dadurch nicht.

## EÜR je Betrieb

Haben rechnet und übermittelt die EÜR je Betrieb, siehe [Jahreserklärungen](jahreserklaerung-betriebe.md#mehrere-betriebe).

Das [KI-Werkzeug](ki-assistenten.md) `euer` und die [EÜR als CSV](auswertungen-euer.md#eür-als-csv) liefern ihre Zeilen wie die [Auswertung](auswertungen.md#grenzen), ohne Entnahmen und Einlagen, Investitionsabzugsbetrag, Ausschluss der Tagespauschale und Anlagenverzeichnis.

### Welche Zeile zu welchem Betrieb gehört

- **KOST1:** Eine Zeile der EÜR gehört zum Betrieb ihrer KOST1, auch wenn eine Rechnungskorrektur diese [ändert](buchhaltung-kostenstellen.md#eür-datum).

    Die Summe aller Betriebe ist je Zeile die gemeinsame EÜR, bei gezahlter und erstatteter Umsatzsteuer ihr Saldo.
- **Anlagen:** Buchungen einer Anlage, auch Privatnutzung und Entnahme, gehören zum Betrieb der Anlage.
- **Gewerbesteuer:** zum einzigen Betrieb mit Einkunftsart Gewerbe, sonst zum ersten Betrieb.
- **Zinsen und Zuschläge zur Umsatzsteuer:** nach den Anteilen der Betriebe an der gezahlten Umsatzsteuer.
- **Entnahmen und Einlagen:** nach der KOST1 ihrer Zeile, sonst dem einen Betrieb der übrigen Zeilen der Buchung, sonst dem ersten Betrieb.
- **Ohne KOST1:** etwa Lohn, gemietete Fahrzeuge und Bareinnahmen ohne gewählte KOST1 stehen beim ersten Betrieb.

    Die Wirkung auf den Gewinn nennt das KI-Werkzeug `euer` als `ohneZuordnung`.
- **Nachrichtlich:** Beim ersten Betrieb stehen auch die nicht steuerbaren Umsätze und Abzüge nach § 19 Abs. 2 UStG (Zeile 13).

Die Zuordnung von Gewerbesteuer, Zinsen und Zuschlägen und alles, was beim ersten Betrieb steht, sind Vorgaben von Haben; stimme sie mit der Steuerberatung ab.

Die Aufgabe eines Betriebs und der Wechsel des Betriebs für Buchungen ohne KOST1 sind noch nicht möglich.
