---
title: "Kostenstellen und Steuer: so verteilt Haben"
description: >-
  Wie Haben Umsatzsteuer, Vorsteuer, Skonto und Korrekturen auf KOST1 verteilt, was bei Ist und Soll gilt und
  welche Fälle du prüfen solltest.
---

# Kostenstellen und Steuer

Diese Seite ist zum Nachschlagen, wenn du prüfst, warum Umsatz- oder Vorsteuer bei einer bestimmten [Kostenstelle](buchhaltung-kostenstellen.md) steht.

## Beim Buchen

Beim Buchen von Rechnung, Beleg, [Direktbuchung](bank-direkt-buchen.md), [manueller Buchung mit Steuerschlüssel](buchhaltung-manuell.md#freie-buchung-mit-steuerschlüssel) und Bareinnahme ohne Rechnung tragen die Umsatz- und Vorsteuerzeilen die KOST1 ihrer Erlös- oder Aufwandszeile, KOST2 nicht.

- **Mehrere Kostenstellen:** Haben teilt die Umsatzsteuer eines Satzes im Verhältnis der Erlöse. Voranmeldung und EÜR ändern sich dadurch nicht.
- **Anzahlungen bei Bilanzierung:** Die Steuer aus [Anzahlungsanforderungen vor Leistung](buchhaltung-anzahlungen.md) bleibt ohne Kostenstelle, die aus einer [Vorauszahlung auf eine normale Rechnung](rechnungen-abschlaege.md#vorauszahlung-auf-normale-rechnungen) nicht.
- **Normale Rechnungen mit Leistungsdatum** (keine Abschlags- oder Schlussrechnung), bei Bilanzierung: „Umsatzsteuer nicht fällig“ trägt keine KOST1, die fällige Umsatzsteuer schon.
- **DATEV:** Wie der Stapel damit umgeht, beschreibt der [DATEV-Export](exporte-datev.md#datev-export-für-die-steuerberatung).

Bei Belegen teilen die Umbuchungen vom [Zwischenkonto](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66) je KOST1 im Verhältnis des Zwischenkontos: zum Leistungsdatum, bei Erstattung oder Verrechnung einer Gutschrift. Das gilt auch für die Steuer nach § 13b.

Das Skonto teilt ebenso, solange auf dem Zwischenkonto Vorsteuer steht, sonst im Verhältnis der gebuchten Vorsteuer je KOST1.

## Zahlungen, Skonto und Ausfälle

Zahlungen, Skonto, Forderungsausfall und Kursdifferenzen einer Rechnung teilen nur die Steuerzeilen und Bemessungsgrundlagen ohne Betrag nach denselben Erlösen. Ebenso die Umsatzsteuer erhaltener Anzahlungen mit festgeschriebener Schlussrechnung.

- **Verrechnete Korrektur:** Sie mindert die Erlöse um ihre eigenen. Bei Skonto und Forderungsausfall tut das auch eine offene oder erstattete Korrektur.
- **Restausbuchung:** Bucht eine Zahlung nach einer erstatteten Korrektur den Rest im selben Schritt aus, trägt sie je KOST1, was danach übrig ist.
- **Ohne KOST1:** Erlösschmälerung, Forderungsverlust und Kursdifferenz.

So steht „Umsatzsteuer nicht fällig“ je KOST1 nach der vollen Zahlung auf 0.

## Korrekturen

### Kostenstelle kommt hinzu oder fällt weg

Gibt eine Korrektur Umsatz ohne Kostenstelle eine KOST1 (oder umgekehrt), bucht sie auf beiden Seiten die Umsatzsteuer auf den jeweiligen Erlös, auch wenn sie zusammen null ist.

Beispiel: Sie nimmt 100,00 € zu 19 % ohne Kostenstelle zurück, berechnet sie bei `LEHRE` neu und mindert zugleich eine Position zu 7 %. Dann stehen zu 19 % −19,00 € ohne Kostenstelle und 19,00 € bei `LEHRE`.

**Zwei verschiedene KOST1** in einer Korrektur, etwa von `PV` auf `LEHRE`, lehnt Haben beim Festschreiben ab, wenn sie im selben DATEV-Satz stünden; er trägt nur eine.

### Position zurückgenommen oder umgehängt

Nimmt eine Korrektur die Position einer KOST1 zurück oder hängt sie um, steht die Umsatzsteuer am Ende bei den KOST1, die bleiben.

- **Ist:** Hat der Kunde vor der [Verrechnung](rechnungen-verrechnen.md#verrechnen-ohne-zahlung) schon etwas bezahlt, gleicht die nächste Zahlung danach das je KOST1 aus, spätestens die letzte Zahlung oder Erstattung.

    Dabei kann ein Teil negativ sein. Kommt keine mehr, bleiben die früheren verteilt, wie sie gebucht sind.
- **Soll:** Schon die Korrektur nimmt die Umsatzsteuer bei ihrer KOST1 zurück.

    Bei Zahlungen vor der Leistung stimmt die Aufteilung spätestens mit der Leistung.

    Umsatzsteuer, die erst mit der [Rückzahlung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung) wegfällt, steht bis dahin bei der KOST1, deren Erlös die Korrektur mindert.
- **Skonto vor der Korrektur:** Was es bei der zurückgenommenen KOST1 gemindert hat, bleibt dort stehen, bis eine weitere Ausbuchung es ausgleicht.
- **Skonto oder Forderungsausfall nach einer erstatteten Korrektur, bei Ist:** Buche sie vor der Zahlung oder zusammen mit ihr, siehe [Ausbuchen](rechnungen-ausbuchen.md#rest-ausbuchen).

## Ältere Buchungen

### Umsatzsteuer nach einer Korrektur

Ältere Versionen haben die Umsatzsteuer nach einer Korrektur gelassen, wo sie war, oder ungenau verteilt, bei Ist und bei einem Leistungsdatum auch Umsätze zu 0 %.

Bei Bilanzierung mit Leistungsdatum fehlt die KOST1 auch ohne Korrektur: bei Ist an der ganzen fälligen Umsatzsteuer, bei Soll an Vorauszahlungen, Skonto, Forderungsausfall und Storno.

Diese Buchungen ändert Haben nicht. Bei Ist berichtigst du eine Zahlung über die Bank selbst ([So hebst du auf und buchst neu](rechnungen-verrechnen.md#so-hebst-du-auf-und-buchst-neu)).

### Neuer Steuersatz durch eine Korrektur

Führt die Korrektur einer Rechnung mit Leistungsdatum einen Satz ein, den die Rechnung nicht hatte, steht dessen Umsatzsteuer in Buchungen bis v0.19.1 ganz ohne KOST1. Die Summe stimmt, darum nennt der [Abgleich](buchhaltung-abgleich.md) es nicht.

Nur wenn du die Korrektur bei Ist verrechnet hast, fehlt der Satz in den Zahlungen danach, und der Abgleich nennt die Rechnung.

- **Ist:** Hebe zuerst eine Verrechnung der beiden auf, dann die Zahlungen auf Rechnung und Korrektur, und buche alles in derselben Reihenfolge neu ([So hebst du auf und buchst neu](rechnungen-verrechnen.md#so-hebst-du-auf-und-buchst-neu)).

    Liegt eine Bankzahlung in einem abgeschlossenen Jahr, geht das nicht mehr; lass dann auch die Verrechnung stehen.
- **Soll:** Gehört zum neuen Satz auch eine Position ohne KOST1, wird die Aufteilung mit dem nächsten Skonto, Forderungsausfall, der nächsten Korrektur oder der Erstattung einer Überzahlung berichtigt.

    Ist die Überzahlung schon erstattet, hebst du die Erstattung auf und ordnest sie neu zu. Andere Zahlungen ändern nichts.

    Trägt zum neuen Satz jede Position eine KOST1, bleibt es, wie es ist.

## Schlussrechnungen mit Abschlägen

Zieht eine Schlussrechnung [Abschläge](rechnungen-abschlaege.md#wann-die-umsatzsteuer-entsteht) ab, kommt es auf deren Art an:

- **Teilleistung:** Ihr Erlös ist schon gebucht.

    Haben zieht sie bei den Kostenstellen ab, bei denen er steht, höchstens bis zu dem, was die Schlussrechnung dort berechnet, einen Nachlass ganz.

    Ein Rest verteilt sich nach den übrigen Leistungen. Berechnet die Schlussrechnung zu einem Steuersatz insgesamt weniger, verteilt sich dieser Satz wie bei einer Anzahlung.
- **Anzahlung:** Sie verteilt sich nach den Leistungen. Bei EÜR bleibt ihr Erlös ohne Kostenstelle, bei Bilanzierung kommt er mit der Leistung zu deren Kostenstellen.

Eine Korrektur der Schlussrechnung nimmt je Kostenstelle anteilig nur den dort gebuchten Teil zurück, den Rest dort, wo er steht.

### Beispiel

Bei EÜR: 1.000,00 € bei `PV`, 100,00 € bei `LEHRE`, davon 300,00 € angezahlt. Die Schlussrechnung bucht 727,27 € bei `PV` und 72,73 € bei `LEHRE`.

Eine Korrektur über 100,00 € bei `LEHRE` bucht dort −72,73 € und −27,27 € ohne Kostenstelle; bei `LEHRE` bleiben Erlös und Umsatzsteuer auf 0,00 €.

Bei Bilanzierung bucht sie −100,00 € bei `LEHRE`. Dort bleiben dann −5,18 € Umsatzsteuer stehen, denn die der Anzahlung trägt keine Kostenstelle.

Ältere Versionen haben auch eine Teilleistung nach den Leistungen verteilt und Korrekturen gebucht, wie sie eingegeben sind. Diese Buchungen ändert Haben nicht; das Storno und weitere Korrekturen richten sich nach ihnen.
