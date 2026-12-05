---
title: "BWA: betriebswirtschaftliche Auswertung mit Vergleich"
description: >-
  Einnahmen-Ausgaben-BWA nach DATEV-Form 43, Kurzfristige Erfolgsrechnung für GmbH und UG, Kennzahlen,
  Vorjahres- und Periodenvergleich, Drilldown mit „Warum?“, anteilige AfA, Export als CSV und PDF.
---

# BWA

„BWA“ im Kopf der Auswertungen öffnet die betriebswirtschaftliche Auswertung: wie der Betrieb in einem Monat, einem Quartal, einem Jahr oder einem freien Zeitraum (von–bis) dasteht. Sie bucht nichts. Im Einzelunternehmen rechnet sie aus denselben Zahlungen wie die EÜR; über ein ganzes Jahr ist ihre Zeile „Gewinn laut EÜR“ der Gewinn der EÜR. GmbH und UG bekommen die [Kurzfristige Erfolgsrechnung](#bwa-für-gmbh-und-ug) periodengerecht wie die GuV. Zeitraum und Jahr wählst du rechts im Kopf, ‹ und › daneben blättern um den gewählten Zeitraum, von–bis ohne Blättern. Zeitraum, Vergleich, „Leere Zeilen anzeigen“ und eine aufgeklappte Zeile stehen in der Adresse, ein Link zeigt also dieselbe Auswertung.

Es ist eine eigene Auswertung von Haben, keine Auswertung von DATEV; im Einzelunternehmen gegliedert wie die Einnahmen-Ausgaben-BWA von DATEV (BWA-Form 43, Zeilen nach der DATEV-Musterauswertung BWA, 2016): Erlöse und sonstige Erlöse, Umsatzsteuer und Erstattung, Kosten nach Kostenart (Material, Fremdleistungen, Personal, Raum, Steuern/Versicherungen/Beiträge, Fahrzeug, Werbe- und Reisekosten, Warenabgabe, Instandhaltung, Abschreibungen, verschiedene Kosten), Buchwert der Anlagenabgänge, Zinsen und sonstige Aufwendungen, Vorsteuer und Umsatzsteuer-Zahlungen, darunter das vorläufige Ergebnis. Welche Kostenart ein Konto hat, folgt den Kontengruppen des DATEV-Kontenrahmens 2026 ([SKR 03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf), [SKR 04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf)), soweit beide Rahmen sie gleich gliedern, sonst dem Posten der GuV; ein [eigenes Konto](buchhaltung.md#eigene-konten) zählt wie seine Kategorie.

| Spalte | Bedeutung |
| --- | --- |
| Zeitraum | Zahlungen (GmbH und UG: Buchungen) im gewählten Zeitraum, beide Tage eingeschlossen; von–bis über höchstens drei Kalenderjahre |
| Anteil | Erlöse in % der Summe der Erlöse, Kosten in % der Summe der Kosten (GmbH und UG [siehe unten](#bwa-für-gmbh-und-ug)), die übrigen Zeilen ohne Anteil, ebenso, wenn die Summe 0 oder negativ ist. DATEV zeigt mehrere Prozentspalten (etwa Kosten auch in % der Gesamtleistung bzw. der Erlöse, in Form 01 auch Neutrales und Ergebnisse), Haben je Zeile eine |
| Vergleich | **Vorjahreszeitraum**: dieselben Kalendertage ein Jahr früher, ganze Monate als ganze Monate (Februar mit Februar, auch im Schaltjahr); **Vorperiode**: gleich viele ganze Monate direkt davor (der Monat, das Quartal, das Jahr davor); bei einem freien Zeitraum, der nicht aus ganzen Monaten besteht, gleich viele Tage direkt davor |
| Abweichung, in % | Zeitraum minus Vergleich, in Prozent des Vergleichs; ohne Prozent, wenn der Vergleich 0 ist |
| Kumuliert | Vom 1. Januar bis zum Ende des Zeitraums; beim Vorjahresvergleich daneben dasselbe im Vorjahr |

Zeilen, die in allen Spalten 0 sind, fehlen, Summen und Ergebnisse ausgenommen; mit **Leere Zeilen anzeigen** steht jede Zeile der Form, etwa um die BWA Zeile für Zeile neben die der Steuerberatung zu legen.

Über der Tabelle stehen **Kennzahlen** für den Zeitraum, mit Vergleich klein darunter der Wert im Vergleichszeitraum, dazu in einer Zeile, was durch was geteilt ist. Die Formeln folgen der DATEV-Musterauswertung BWA (Form 01 S. 3, Spalten „% Ges.-Leistg.“ und „Aufschlag“; Form 43 S. 32, Spalte „% Ges.-Erlöse“); die Rohertragsquote des Einzelunternehmens zieht wie der Rohertrag der Form 01 Material und Fremdleistungen ab:

| Kennzahl | Einzelunternehmen (Form 43) | GmbH und UG (Form 01) |
| --- | --- | --- |
| Rohertragsquote | (Summe der Erlöse − Material − Fremdleistungen) / Summe der Erlöse | Rohertrag / Gesamtleistung |
| Personalkostenquote | Personalkosten / Summe der Erlöse | Personalkosten / Gesamtleistung |
| Kostenquote | Summe der Kosten / Summe der Erlöse | Gesamtkosten / Gesamtleistung |
| Umsatzrendite | (Summe der Erlöse − Summe der Kosten − Buchwert der Anlagenabgänge − Zinsen und sonstige Aufwendungen) / Summe der Erlöse | Vorläufiges Ergebnis / Gesamtleistung |
| Aufschlag | – | Rohertrag / Material- und Wareneinkauf, nur wenn Material gebucht ist |

Die Umsatzrendite im Einzelunternehmen rechnet ohne Umsatzsteuer und Vorsteuer, denn die schwanken im Monat mit den Zahlungen an das Finanzamt; DATEV teilt dort das Ergebnis mit Steuern durch die Betriebseinnahmen. Ist der Nenner 0 oder negativ, steht „–“.

Darüber weist die BWA auf **Unvollständiges** im Zeitraum hin, mit einem Knopf dorthin, wo es sich beheben lässt, im gebündelten Hinweis mit Links (die Steuerberatung sieht den Weg zur Bank nicht):

- offene Ausgaben und Zahlungseingänge auf dem Konto, ungebuchte Belege und, nur bei GmbH und UG, Rechnungsentwürfe, gezählt wie in der [Vorprüfung der Voranmeldung](umsatzsteuer.md#vorprüfung);
- „Umsätze vom Konto … nur bis TT.MM.“, wenn Kontoauszug und Umsätze eines Kontos (außer privaten) vor dem Ende des Zeitraums aufhören, im laufenden Zeitraum vor gestern, auch bis 3 Monate vor Beginn des Zeitraums; mehrere Konten in einem Hinweis. Fällt dieser Tag auf ein Wochenende oder einen bundesweiten Feiertag, reicht der Bankarbeitstag davor. Das Jahr steht dabei, wenn Tag und Zeitraum nicht im selben Jahr liegen („nur bis 20.10.2025“).

Jeder Hinweis sagt, was dadurch fehlen kann, vorsichtig, denn ein offener Umsatz kann auch eine Einlage, Entnahme, ein Geldtransit oder eine Tilgung sein. Was die Zahlen sicher verfälscht, steht je als eigener Hinweis. Bei GmbH und UG zählt eine Rechnung schon festgeschrieben als Erlös und ein gebuchter Beleg als Aufwand; offene Ausgaben, Zahlungseingänge, Entwürfe und „nur bis“ stehen dort gebündelt als ruhiger Hinweis, denn nach dem letzten Umsatz fehlt nur, was erst die Bank bucht (Gebühren, Zinsen). Die Hinweise gelten für den Zeitraum, nicht für die kumulierte Spalte und den Vergleich.

Anders als die EÜR zählt die BWA nicht abziehbare Ausgaben (30 % der Bewirtung, Gewerbesteuer, nicht abziehbare Nebenleistungen) als Kosten, denn bezahlt sind sie trotzdem. Die Zeile „nicht abziehbare Ausgaben“ darunter führt zum Gewinn laut EÜR. Eine Umsatzsteuer-Vorauszahlung, die die EÜR dem Vorjahr zurechnet ([Vorauszahlung um den Jahreswechsel](auswertungen.md#umsatzsteuer-vorauszahlung-um-den-jahreswechsel)), steht in der BWA am 31. Dezember des Vorjahres.

Ein Klick auf eine Zeile mit Beträgen zeigt darunter, was darin steht: je Zeile der EÜR die Zahlungen mit Datum, Betrag und Link zur Rechnung oder zum Beleg. Die Kontonummer führt zum Kontenblatt; das zeigt die Buchungen nach Buchungsdatum, nicht nach Zahlung. Zahlungen ohne Rechnung und Beleg, etwa Lohn oder Umsatzsteuer an das Finanzamt, führen zu ihrer Buchung im Kontenblatt: am Tag der Zahlung, auch wenn die BWA sie am 31. Dezember des Vorjahres zeigt, die Zeile markiert. Ein Anteil der Abschreibungen führt zu seiner Anlage; steht die AfA einer Anlage ganz im Monat der Anschaffung (siehe [Abschreibungen](#abschreibungen)), heißt sie dort „voll im Anschaffungsmonat“. Über mehr als einen Monat steht je Anlage eine Zeile mit der Summe und der Zahl der Monate, etwa „Firmenwagen · 11 Monate anteilig“; die Abweichung der Jahres-AfA (nach dem Buchen oder durch einen Investitionsabzugsbetrag) und der Restbuchwert stehen an ihrem Tag.

Mit einem Vergleich steht darüber „Warum?“: die Abweichung der Zeile nach Kontakt, bei den Abschreibungen nach Anlage mit Link, die fünf größten einzeln, der Rest als „übrige“. Zusammen ergeben sie genau die Abweichung der Zeile.

- **neu**: im Vergleich keine Zahlung mit dem Kontakt; **weggefallen**: jetzt keine; sonst **gestiegen** oder **gesunken**.
- Die Spalte „Vorgänge“ zeigt Anzahl und Betrag je Zahlung („3 × 240,00 € statt 1 × 90,00 €“), also ob es mehr Zahlungen waren oder höhere Beträge; drei Teilzahlungen auf eine Rechnung zählen dreimal.
- Kontakt ist der Kunde der bezahlten Rechnung bzw. der Lieferant des Belegs; bei einer Rechnung oder einem Beleg aus Lexware Office ohne eigenen Kontakt der Kontakt am archivierten Beleg. Ein verknüpfter Kontakt ist verlinkt, für die Steuerberatung nicht, weil sie keine Kontakte öffnet.
    - Vorgänge desselben Kunden bzw. Lieferanten stehen in einer Zeile, mit und ohne Kontakt: gleicher Kontakt, gleiche USt-IdNr. oder gleicher Name (ohne Groß- und Kleinschreibung, auch Name und USt-IdNr. am Kontakt), auch über mehrere Schritte.
    - Zwei Kontakte stehen nie in einer Zeile. Passen Vorgänge ohne Kontakt, allein oder erst zusammen, zu zwei Kontakten, stehen sie bei keinem, sondern in einer eigenen Zeile mit den übrigen Vorgängen ohne Kontakt, die bei keinem Kontakt stehen und denselben Namen oder dieselbe USt-IdNr. tragen.
    - Ohne Kontakt, Namen und USt-IdNr. und bei Zahlungen ohne Rechnung und Beleg (Pauschalen, Lohn, Finanzamt) steht der Betrag unter „Ohne Kontakt“.

Grenzen:

- Ein Konto ohne Import meldet die BWA nicht, ebenso wenig Lücken mitten im Zeitraum. Endet ein Konto mehr als 3 Monate vor dem Zeitraum, gilt es als stillgelegt und fehlt ebenfalls. Nennt ein Kontoauszug keinen Zeitraum, reicht das Konto bis zum letzten Umsatz; ein Konto mit wenigen Umsätzen kann die BWA dann melden, obwohl nichts fehlt. Ruft Haben Stripe oder PayPal über eine [Verbindung](bank-zahlungsdienstleister.md#verbindungen-über-die-api) ab, reicht das Konto bis zum Tag vor dem letzten Abruf, wenn der gelungen ist.
- Ist im Jahr eine Anlage noch nicht gebucht, nimmt die EÜR alle Abschreibungen aus dem Anlagenverzeichnis und lässt AfA weg, die ohne Anlage gebucht oder importiert ist. Die BWA zählt diese AfA an ihrem Tag mit; „Gewinn laut EÜR“ weicht dann um ihren Betrag ab, bis das Jahr gebucht ist.
- Im Einzelunternehmen stehen Zinserträge und andere steuerfreie Einnahmen bei den Erlösen, weil die EÜR sie in einer Zeile mit den steuerfreien Umsätzen führt.

## Export

**CSV** im Kopf und **PDF › A4 quer** oder **PDF › A3 quer** (größer gesetzt) laden genau die gezeigte Auswertung herunter: Zeitraum, Vergleich und „Leere Zeilen anzeigen“ wie auf der Seite, auch für die Steuerberatung. In der Datei stehen:

- der Kopf mit Firma, Gewinnermittlung, Kontenrahmen, Versteuerung, Zeitraum, kumuliertem Zeitraum, Vergleich und Stand; die Zahlen sind vorläufig, was später gebucht wird, ändert sie,
- die Hinweise der Seite, die Kennzahlen und die Tabelle,
- der Kontennachweis für den Zeitraum, im PDF ab einer neuen Seite:
    - Einzelunternehmen: je Zeile die Konten aus den Buchungen mit Nummer, Name und Betrag, für Erlöse (netto), Umsatzsteuer, Vorsteuer und Umsatzsteuer-Zahlungen wie für die Kosten; eine Zahlung zählt anteilig auf die Konten ihrer Rechnung bzw. ihres Belegs. Bewirtung und Gewerbesteuer stehen mit dem vollen Betrag wie im Kontenblatt und dem Vermerk „davon … nicht abziehbar“ bzw. „nicht abziehbar“, unter „+ nicht abziehbare Ausgaben“ je Konto der nicht abziehbare Teil. Ohne Konto stehen die Abschreibungen je Anlage mit dem Vermerk, wie die BWA sie verteilt („anteilig“, „voll im Anschaffungsmonat“).
    - GmbH und UG: je Zeile die Konten mit ihrem Saldo, darunter mit „davon“ die Anlagen, deren Abschreibungen darin stehen.

Die CSV hat Semikolon und Dezimalkomma wie die EÜR, Prozente stehen als Zahl mit zwei Nachkommastellen; „nicht abziehbare Ausgaben“ steht ohne „+“, damit ein Tabellenprogramm die Zeile nicht als Formel liest. Im Kontennachweis nennt die Spalte „Zeile“ die Zeile der BWA. Die Datei heißt nach dem Zeitraum und dem Betrieb, wie er in den Firmendaten steht, etwa `BWA-2026-03-Muster-GmbH.pdf`, `BWA-2026-Q1-Muster-GmbH.csv`, `BWA-2026-Muster-GmbH.pdf` oder `BWA-2026-01-15-bis-2026-02-10-Muster-GmbH.csv`.

## Abschreibungen

Die Abschreibungen aus dem [Anlagenverzeichnis](anlagen.md) verteilt die BWA auf die Monate, vor und nach dem Buchen gleich, auch im Vergleich und bei GmbH und UG. Darüber steht dann „Abschreibungen anteilig aus dem Anlagenverzeichnis; gebucht wird zum Jahresende.“

- Linear und degressiv: je Monat ein Zwölftel ab dem Monat der Anschaffung, bis zum Ende der Nutzungsdauer, im Jahr des Abgangs bis zum Abgangsmonat.
- GWG, Computer und Software und Elektrofahrzeuge im ersten Jahr: alles im Monat der Anschaffung. Elektrofahrzeuge ab dem zweiten Jahr: gleichmäßig auf die Monate, im Jahr des Abgangs bis zum Abgangsmonat.
- Sammelposten: das Fünftel des Jahres gleichmäßig auf die Monate, im ersten Jahr ab dem Monat der Anschaffung.
- Sonder-AfA und die Minderung durch einen Investitionsabzugsbetrag (§ 7g EStG) stehen dort, wo sie gebucht werden: im Dezember bzw. am Tag des Abgangs.
- Restbuchwert und Entnahme einer Anlage stehen am Tag des Abgangs, die Privatnutzung eines Fahrzeugs in jedem Monat.

Ist das Jahr gebucht, verteilt die BWA die gebuchte AfA ebenso; weicht sie vom Plan ab, steht der Unterschied am Tag der Buchung. AfA, die ohne Anlage von Hand gebucht ist, bleibt an ihrem Tag.

## BWA für GmbH und UG

GmbH und UG bilanzieren; ihre BWA ist eine eigene Auswertung von Haben, gegliedert wie die Kurzfristige Erfolgsrechnung von DATEV (BWA-Form 01, Musterauswertung BWA, 2016): Umsatzerlöse, Bestandsveränderungen und aktivierte Eigenleistungen bis zur Gesamtleistung, Material- und Wareneinkauf (mit Fremdleistungen) bis zum Rohertrag, sonstige betriebliche Erlöse, die Kostenarten bis zum Betriebsergebnis, dann neutraler Aufwand (Zinsen, sonstiger neutraler Aufwand) und neutraler Ertrag (Zinserträge, sonstiger neutraler Ertrag, verrechnete kalkulatorische Kosten), das Ergebnis vor Steuern, die Steuern vom Einkommen und Ertrag (mit der Gewerbesteuer) und das vorläufige Ergebnis. Spalten, Vergleich und leere Zeilen wie oben; der **Anteil** steht für Leistung, Material und sonstige Erlöse bis zum betrieblichen Rohertrag in % der Gesamtleistung, für die Kostenarten in % der Gesamtkosten, nicht für Neutrales, Steuern und Ergebnisse.

Sie rechnet aus den Salden der Erfolgskonten im Journal nach Buchungsdatum, mit manuellen Buchungen, ohne Eröffnungsbuchungen. Welche Zeile ein Konto hat, folgt den Kontengruppen des DATEV-Kontenrahmens 2026 wie oben. **Neutral** sind im SKR03 die übrigen Abgrenzungskonten der Klasse 2, etwa Forderungsverluste (2400), nicht abziehbare Vorsteuer (2170 bis 2176), Kursdifferenzen (2150, 2660; [§ 277 Abs. 5 HGB](https://www.gesetze-im-internet.de/hgb/__277.html) verlangt die Währungsumrechnung gesondert), Anlagenabgänge, Spenden und periodenfremde Posten; im SKR04 die gleich benannten Konten (6930, 6860 bis 6871, 6880, 4840 …). Neutral ist auch die nicht abziehbare Vorsteuer außerhalb der Klasse 2 (SKR03 3600 und 4300, SKR04 5600) und die Erlöse aus Anlagenverkäufen (SKR03 8800 bis 8839, SKR04 4844 bis 4852 und 6884 bis 6892): Ein Anlagenabgang steht mit Erlös und Restbuchwert im neutralen Ergebnis. Neutral sind auch die Abschreibungen auf Finanzanlagen und auf Wertpapiere des Umlaufvermögens (SKR03 4866 bis 4878, SKR04 7200 bis 7255): Sie gehören zum Finanzergebnis ([§ 275 Abs. 2 Nr. 12 HGB](https://www.gesetze-im-internet.de/hgb/__275.html)). Konten der Ergebnisverwendung nach dem Jahresergebnis (Einstellungen in Rücklagen, Gewinnvortrag, Vorabausschüttung) fehlen wie in der GuV. Ein Erfolgskonto, das im Kontenrahmen in einer Lücke liegt, steht unter „Kontenklasse unbesetzt“.

Über ein ganzes Jahr ist das vorläufige Ergebnis der Jahresüberschuss bzw. Jahresfehlbetrag der [GuV im Jahresabschluss](gmbh-abschluss.md), solange nichts unter „Kontenklasse unbesetzt“ steht (die GuV führt solche Konten als nicht zugeordnet). Vorläufig ist es, weil Abschlussbuchungen (Rückstellungen, Abgrenzungen) erst gebucht zählen; was davon noch fehlt, fehlt auch hier. Die [Abschreibungen](#abschreibungen) stehen schon vor dem Buchen anteilig darin.

Ein Klick auf eine Zeile zeigt ihre Konten mit Betrag, ohne „Warum?“; die Kontonummer öffnet das Kontenblatt für genau den Zeitraum der BWA. Darunter stehen die Anlagen mit ihrem Anteil im Zeitraum, mit Link. Reicht der Zeitraum über den Jahreswechsel, zeigt das Kontenblatt das letzte Jahr darin ab dem 1. Januar.
