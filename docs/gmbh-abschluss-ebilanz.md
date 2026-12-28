---
title: "E-Bilanz aus Haben senden"
description: >-
  Haben baut die E-Bilanz aus den Buchungen, prüft sie mit ERiC und sendet sie. Taxonomie, Inhalt,
  Kontenzuordnung und Berichtigung.
---

# E-Bilanz (GmbH und UG)

Eine Kapitalgesellschaft übermittelt Bilanz und GuV elektronisch an das Finanzamt (§ 5b EStG), mit derselben Frist wie die Steuererklärungen.

Auf der Seite **Jahresabschluss** steht dafür unten der Abschnitt **E-Bilanz**: Haben baut sie aus den Buchungen des Jahres, lässt sie von ERiC prüfen und sendet sie wie die [Jahreserklärungen](jahreserklaerung.md) mit Zertifikat und PIN.

## So gehst du vor

1. Bucht vorher die Rückstellungen für [Körperschaft- und Gewerbesteuer](gmbh-abschluss-steuern.md) und eure übrigen Abschlussbuchungen.
2. **Nur prüfen** geht schon vor dem Abschluss, sobald die AfA gebucht ist.
3. Echt senden erst, wenn das Jahr [abgeschlossen](gmbh-abschluss-abschliessen.md) ist, wie unter [Abgabe an ELSTER](elster-direkt.md#direkt-aus-haben).

Jeder Versuch steht mit Werten, XML und Übertragungsprotokoll im Verlauf.

> [!WARNING]
> Die E-Bilanz verwendet die gebuchten Werte und übernimmt die steuerlichen Abweichungen durch [IAB](anlagen-iab.md#investitionsabzugsbetrag-nach--7g-estg) und [Sonder-AfA](anlagen-iab.md#sonder-afa-nach--7g-estg). Lasst sie von der Steuerberatung ansehen, bevor ihr echt sendet.

Haben bietet eine Berichtigung an, wenn sich die steuerlichen Anlagenwerte durch IAB oder Sonder-AfA ändern; andere Berichtigungen reichst du über die Steuerberatung oder Mein ELSTER ein.

## Taxonomie

Nach den BMF-Schreiben vom 10. Juni 2025 und 8. Juni 2026:

| Wirtschaftsjahr beginnt | Taxonomie | ERiC |
| --- | --- | --- |
| bis 31.12.2026 | HGB-Taxonomie 6.9 | ab 43 |
| ab 01.01.2027 | HGB-Taxonomie 6.10 | ab 45; Echtfälle voraussichtlich ab dem ERiC-Release im Mai 2027 |

Ein Wirtschaftsjahr vom 01.10.2026 bis 30.09.2027 (2027) hat also noch 6.9. Mit einem älteren ERiC nennt der Abschnitt für ein Jahr mit 6.10 einen offenen Punkt und sendet nicht.

Im Rumpfwirtschaftsjahr ([Wirtschaftsjahr](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug)) beginnt der Zeitraum der E-Bilanz am Gründungsdatum aus den [Angaben zu den Erklärungen](jahreserklaerung-gmbh.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug), und die Taxonomie richtet sich nach diesem Beginn. Im Jahr danach beginnt das Vorjahr der E-Bilanz am Gründungsdatum.

## Was gesendet wird

Ein Einzelabschluss nach deutschem Steuerrecht, Kerntaxonomie, GuV nach dem Gesamtkostenverfahren, mit:

- **Bilanz und GuV** in der Gliederung der Taxonomie. Die ist feiner als der Kleinst-Abschluss: Umsatzerlöse nach Umsatzsteuer (Regelsatz, ermäßigt, nicht steuerbar, steuerfrei), sonstige Aufwendungen nach Art (Kommunikation, Beratung, Fuhrpark, Werbung …), Anlagen nach Bilanzposition.

    Hat ein Jahr keine Buchung in der GuV, etwa im Gründungsjahr, steht der Jahresüberschuss mit 0 da; eine leere GuV lehnt ERiC ab.
- **Anlagenspiegel** je Bilanzposition des Anlagevermögens aus dem [Anlagenverzeichnis](anlagen.md): Anschaffungskosten am Jahresanfang, Zugänge, Abgänge, kumulierte AfA und AfA des Jahres.

    Eine übernommene Anlage bringt ihre Anschaffungskosten mit, die AfA davor ist der Unterschied zum übernommenen Buchwert. GWG und Sammelposten gehen ab, sobald sie abgeschrieben sind.
- **Kontennachweis:** jedes Konto mit Saldo am Jahresende einzeln, mit Nummer, Bezeichnung und Saldo auf seiner Position (§ 5b Abs. 1 EStG, für Wirtschaftsjahre ab 2025).
- **Betriebsvermögensvergleich:** siehe [unten](#betriebsvermögensvergleich).
- **Davon-Positionen zu Restlaufzeiten**, sobald sie [bestätigt](gmbh-abschluss-bilanz.md#restlaufzeiten-bestätigen) sind: je Gruppe der Forderungen und Verbindlichkeiten (aus Lieferungen und Leistungen, gegenüber Kreditinstituten, gegenüber Gesellschaftern, sonstige) „Restlaufzeit bis 1 Jahr“ und „größer 1 Jahr“ und die Summen über alle Forderungen und Verbindlichkeiten.

    Die Taxonomie verlangt sie nicht; ohne Bestätigung fehlen sie, und der Abschnitt weist darauf hin.

### Betriebsvermögensvergleich

- **Eigenkapital am Ende des Vorjahres:** der EB-Wert der Eigenkapitalkonten aus Vortrag und Eröffnungsbuchung.
- **Einlagen:** Buchungen im Haben der Eigenkapitalkonten im Jahr.
- **Ausschüttungen:** Buchungen im Soll.

Er muss den Jahresüberschuss der GuV ergeben. Das Stammkapital im Gründungsjahr ist deshalb eine normale Buchung, keine Eröffnung; die [Einrichtung](gmbh.md#stammkapital-und-eröffnungsbilanz) bucht es so. Nicht eingeforderte Einlagen mindern die Einlagen und zählen nicht als Ausschüttung.

### Kontennachweis und Gesellschafter

Den Kontennachweis sendet Haben in 6.9 und 6.10 mit (Technischer Leitfaden 6.10, Tz. B.12.1). In 6.9 geht das nur, wenn in Bilanz und GuV je mindestens ein Konto einen Saldo hat (Technischer Leitfaden 6.9, Tz. B.12).

Sonst, etwa ohne Buchung in der GuV, sendet Haben stattdessen die Begründung `NoKS`, und ihr reicht den Kontennachweis auf anderem Weg beim Finanzamt ein (BMF-Schreiben vom 10. Juni 2025).

Den Gesellschafter führen die Stammdaten als Mussfeld, für eine GmbH ohne Angaben (Tz. B.14.3.1.19).

## Zuordnung der Konten

Jedes Konto, das Haben selbst bucht, hat eine feste Position, abhängig vom Saldo wie im Kleinst-Abschluss. Dabei gilt:

- **Zwischenkonten der Umsatzsteuer,** etwa für „erstattet bereits Bezahltes“ (SKR03 1548, SKR04 1434) und die geparkte Steuer nach § 13b (SKR03 1725, SKR04 3865): im Soll unter den sonstigen Vermögensgegenständen, im Haben unter den Verbindlichkeiten aus Umsatzsteuer.
- **[Verrechnungskonten der Umsatzsteuer](umsatzsteuer.md#umbuchung-der-steuerkonten-im-abschluss),** auch „Umsatzsteuer laufendes Jahr“ (SKR03 1789, SKR04 3840) aus dem Journal einer Kanzlei: bei den Umsatzsteuerforderungen bzw. Umsatzsteuerverbindlichkeiten.
- **Sonstige Erträge:** die [nicht steuerbare Einnahme](bank-kategorie.md) (SKR03 2742, SKR04 4970) sowie [Karten-Cashback, sonstige betriebliche Erträge](bank-kategorie.md), [Spende und Zuschuss](bank-kategorie.md#spende-und-zuschuss) (SKR03 8603, SKR04 4830).
- **Gesellschafterkonten** des DATEV-Kontenrahmens: auf den Positionen für Gesellschafter (§ 42 Abs. 3 GmbHG). Ausleihungen an Gesellschafter brauchen einen Anlagenspiegel, den Haben dafür nicht führt.
- **Weitere feste Positionen** haben:
    - die Konten, die Haben der [Gewerbesteuer hinzurechnet](gmbh-abschluss-steuern.md#hinzurechnung-nach--8-nr-1-gewstg),
    - die Erlöse aus dem [Verkauf einer Anlage](anlagen-abgang.md#verkauf),
    - im Eigenkapital gezeichnetes Kapital, Gewinn- und Verlustvortrag und die gesetzliche Rücklage einer UG nach [§ 5a Abs. 3 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__5a.html) (SKR03 0846, SKR04 2930).
- **Andere Konten,** etwa aus einer manuellen Buchung, kommen auf die Auffangposition ihres Postens. Anlagevermögen, Eigenkapital und Steuern haben keine; ein solches Konto nennt der Abschnitt als offenen Punkt, und die E-Bilanz geht nicht raus, bis es umgebucht ist.

## E-Bilanz außerhalb von Haben übermittelt

Übermittelt die Steuerberatung die E-Bilanz, etwa über DATEV, vermerkst du das neben dem Sendekasten unter **Schon anders übermittelt?** mit **Übermittlung vermerken**: Tag der Übermittlung und eine Notiz, wenn du willst.

Das geht, sobald das Jahr abgeschlossen ist, und nur, solange Haben die E-Bilanz nicht selbst gesendet hat.

Mit dem Vermerk ist die [Frist](fristen.md) der E-Bilanz erledigt, der Ablauf geht weiter zu „Hinterlegen“, und der Sendekasten fehlt; Haben sendet keine zweite E-Bilanz.

Anders als der [Abgabevermerk einer Jahreserklärung](jahreserklaerung-vermerken.md#abgabe-außerhalb-von-haben-vermerken) fragt er nicht nach Transferticket und Protokoll und lässt sich mit **Vermerk zurücknehmen** löschen. Er steht im Änderungsprotokoll und ändert keine Buchung.
