---
title: "Kasse: Auswertungen, PDF, CSV und Grenzen"
description: >-
  Wie bar Bezahltes in der EÜR zählt, was in PDF, CSV und Jahresarchiv steht und was das Kassenbuch nicht kann.
---

# Auswertungen

## In der EÜR und je Zeitraum

- In der [Anlage EÜR](jahreserklaerung-euer.md) zählt ein bar bezahlter Beleg am Belegdatum, eine bar bezahlte Rechnung und eine Bareinnahme ohne Rechnung am Tag der Bareinnahme. Einlagen, Entnahmen und Geldtransit sind keine Einnahmen oder Ausgaben.
- **Zeitraum:** Oben auf der Seite wählst du das ganze Jahr, ein Quartal oder einen Monat. Liste, Summen und Downloads gelten für diesen Zeitraum.

    Der Endbestand eines Monats ist der Anfangsbestand des nächsten. Nur eine Eröffnung zum 1. Januar kann den Bestand zum Jahreswechsel ändern.

## PDF und CSV

- **PDF** ist der Bericht zum Ablegen oder für die Steuerberatung: Anfangsbestand, Summe der Einnahmen und Ausgaben, Endbestand, alle Zeilen und die Summen je Art. Vor dem Ende des Zeitraums trägt er den Vermerk „Vorläufig“.
- **CSV** enthält dieselben Zeilen für eine Tabelle. Beide Dateien heißen nach Zeitraum und Betrieb, etwa `Kassenbuch-2026-Q1-Muster-GmbH.pdf`.
- **Erfasst am** (in der CSV „Erfasst“) nennt den Tag, an dem die Zeile eingetragen und festgeschrieben wurde, bei übernommenen Kassenbewegungen den Tag der Übernahme.

    PDF und CSV zeigen ihn immer, die Liste nur, wenn er vom Datum abweicht. Kasseneinnahmen und Kassenausgaben sind täglich festzuhalten (§ 146 Abs. 1 Satz 2 AO), ein späterer Eintrag bleibt so erkennbar ([GoBD](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 85).
- **Umsatzsteuer** steht in beiden Dateien so, wie sie im Betrag der Zeile enthalten ist, im PDF je Steuersatz. Bei einem Beleg sagt sie nicht, ob du sie als Vorsteuer abziehen kannst.

    Steuer nach § 13b UStG oder aus einem Erwerb ist nicht enthalten, weil du sie nicht an den Lieferanten zahlst.
- **Gegenkonto** steht in beiden Dateien so, wie es im Journal gebucht ist. Steuerkonten fehlen dort, ihr Betrag steht unter Umsatzsteuer. Bei übernommenen Kassenbewegungen und beim Bescheid über Einfuhrumsatzsteuer ist es umgekehrt: Das Steuerkonto steht beim Gegenkonto, und Umsatzsteuer bleibt leer.

    Bareinnahmen auf Rechnungen nennen das Sammelkonto der Forderungen, auch wenn der DATEV-Export [Personenkonten](exporte-personenkonten.md#personenkonten) einsetzt. Das Konto der Kasse steht im Kopf des PDF.
- **Beleg in Haben** in der CSV:
    - „ja“: Beleg oder Rechnung in Haben oder eine angehängte Datei.
    - „nein“: An der Einlage, Entnahme, Abhebung oder Einzahlung hängt keine Datei; ein Beleg auf Papier kann trotzdem vorliegen.
    - leer: Bareinnahme ohne Rechnung und übernommene Kassenbewegung, dazu ohne Datei jede stornierte Einlage, Entnahme, Abhebung und Einzahlung samt Gegenzeile.
- **Beleg oder Rechnung** im PDF nennt dasselbe, bei Belegen und Rechnungen deren Nummer.

## Archiv und DATEV

- Im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport) liegen `kasse/kassenbuch.csv` und `kasse/kassenbuch.pdf`, die [angehängten Belege](kasse-belege.md#belege-zu-einlage-entnahme-und-geldtransit) unter `kasse/belege/` je Nummer im Kassenbuch.
- Im DATEV-Export trägt die Buchung einer Bareinnahme die Rechnungsnummer als Belegfeld.

## Grenzen

- Bareinnahmen auf Rechnungen nur auf Ausgangsrechnungen in Euro, nicht auf Stornorechnungen und nicht in Fremdwährung.

    Erstattest du einem Kunden nach einem Storno Geld, geht das über die Bank (Zuordnung zur Stornorechnung im [Bankabgleich](bank.md)). Bareinnahmen ohne Rechnung nur in Euro und nur positiv; eine Barauszahlung an Kunden erfasst Haben nicht.
- Eine Kassendifferenz kann Haben nicht als eigene Art buchen, und manuelle Buchungen auf das Kassenkonto sind gesperrt.
- Keine Registrierkasse und keine Kassensicherungsverordnung (TSE); Haben ist kein Kassensystem für den Ladenverkauf.
- Eine Kasse je Unternehmen.
