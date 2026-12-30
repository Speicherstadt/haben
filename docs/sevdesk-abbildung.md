---
title: "Wie sevDesk-Belege in Haben ankommen"
description: >-
  Belegarten, Gutschriften, Kategorien nach Buchungskonto, Privates und Darlehen sowie die Steuerarten aus
  sevDesk im Abgleich je Jahr.
---

# Wie sevDesk-Belege abgebildet werden

| sevDesk | Haben-Archiv |
| --- | --- |
| Rechnung, Abschlagsrechnung | Rechnung bzw. Abschlagsrechnung |
| Stornorechnung | Gutschrift, negativ; hebt die Rechnung auf ([Stornierte Rechnungen](sevdesk-zahlungen.md#stornierte-rechnungen)) |
| Gutschrift | Gutschrift, negativ; Honorar, Provision und Gutschriften auf ein Aufwandskonto als Ausgabe-Gutschrift (siehe unten) |
| Beleg „Einnahme“ | Einnahmebeleg, bei negativer Summe Einnahme-Gutschrift |
| Beleg „Ausgabe“ | Ausgabebeleg, bei negativer Summe Ausgabe-Gutschrift |

**Gutschriften für Honorar und Provision** bucht sevDesk auf ein Aufwandskonto mit Vorsteuer: Sie stehen als Ausgabe-Gutschrift auf der Ausgabenseite und in Kz 66, offene übernimmt Haben als Eingangsbeleg (Gutschriftverfahren, [§ 14 Abs. 2 Satz 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).

Steuerlich ist diese Zuordnung nicht geprüft. Eine Gutschrift auf ein Buchungskonto ordnet Haben nach dem Konto ein: Erlöskonto mindert die Einnahmen, Aufwandskonto ist eine Ausgabe-Gutschrift.

**Unklare Gutschrift:** Erkennt Haben das Konto nicht, nennt die Belegansicht „Buchungskonto nicht erkannt“, und der Abgleich sperrt die Umsatzsteuer je Monat für das Jahr der Gutschrift, bei Ist-Versteuerung auch für das Jahr ihrer Zahlung. Ruf zuerst noch einmal ab.

Klärt das nichts oder ist sevDesk schon gekündigt, sieh in sevDesk oder im DATEV-Export nach und wähle in der Belegansicht **Als Erlöskonto festlegen** oder **Als Aufwandskonto festlegen**. Die Entscheidung steht im Änderungsprotokoll; eine spätere ersetzt sie.

**Kategorien** folgen dem Buchungskonto je Position, nach SKR03 bzw. SKR04:

| Konto | Kategorie in Haben |
| --- | --- |
| Konto einer Ausgabenkategorie, etwa SKR03 4930 / SKR04 6815 | diese Kategorie, hier Bürobedarf; der nicht abzugsfähige Teil einer Bewirtung (4654 / 6644) zählt zur Bewirtung. Steht bei einem offenen Beleg nur dieses Konto und nicht das der abzugsfähigen Bewirtung, oder stehen dort mehr als 30 % der Bewirtung (ohne Trinkgeld), [übernimmt Haben den Beleg bei EÜR nicht](umzug-offene-posten.md#was-nicht-übernommen-wird). Es zöge sonst zu viel ab. Konten ohne passende Kategorie in Haben, etwa Zinsen oder abzugsfähige Verspätungszuschläge (4396 / 6436), als „Sonstiger Aufwand“ mit dem Namen des Kontos |
| Privat, Geldtransit, Darlehen, Umsatzsteuer, bei GmbH und UG Gesellschafter, Kapital und Steuern vom Einkommen; Anlagekonten | Name des Kontos, bei verwandten Konten ein gemeinsamer wie „Umsatzsteuerforderungen und -verbindlichkeiten“, bei Anlagekonten ohne eigene Art in Haben „Anlagevermögen“; [weder Einnahme noch Ausgabe](#weder-einnahme-noch-ausgabe) bzw. Anlage ([Schritt 4](sevdesk-anlagen.md#schritt-4-anlagen-übernehmen)) |
| Nicht abzugsfähige Zinsen und Zuschläge zu Steuern, etwa § 233a AO (2105 / 7308) oder Verspätungszuschläge (4397 / 6437) | Name des Kontos; wie die Gewerbesteuer keine Betriebsausgabe ([Steuerzahlungen](bank-steuern-darlehen.md)). Bei GmbH und UG weder Einnahme noch Ausgabe, im Einzelunternehmen im Abgleich Ausgabe. Offen übernimmt Haben sie nicht: die Zahlung im Bankabgleich als „Steuerzahlung“ zuordnen |
| Erlöskonto | Erlöse |
| anderes Konto, Konto ohne Nummer | „Sonstiges“, in der Belegansicht mit dem Konto; ändere übernommene Belege bei Bedarf in Haben. Im Abgleich zählen sie als Einnahme bzw. Ausgabe: Privates, Darlehen und Umsatzsteuer an das Finanzamt darunter ziehst du selbst ab |

**Eigene Kategorien** aus sevDesk haben keine Nummer nach SKR03 und SKR04, nur die Nummer im Kontenrahmen deines sevDesk-Kontos. Haben liest sie mit dem Kontenrahmen ab, den sevDesk dazu nennt. Eine eigene Kategorie „Darlehen“ auf 1705 zählt dann wie das Darlehenskonto.

Eine Nummer, die der DATEV-Kontenrahmen nicht kennt (etwa 4531), bleibt „Sonstiges“, ebenso jede eigene Kategorie aus einem anderen Kontenrahmen als SKR03 und SKR04. Ein früherer Abruf hat die Nummer nicht mitgeholt: Ruf einmal erneut ab.

Ein übernommener offener Ausgabebeleg behält die Kategorie jeder Position. Positionen mit gleicher Kategorie und gleichem Steuersatz fasst Haben zusammen. **Trinkgeld** führt sevDesk neben den Positionen. Haben nimmt es ohne Umsatzsteuer zur Kategorie der Position mit dem größten Nettobetrag, bei einer Bewirtung also zur Bewirtung.

Das gilt auch für Belege aus einem früheren Abruf, du musst nicht erneut abrufen. Belege, die du vorher schon in Haben übernommen hast, behalten ihre Aufteilung: Dort steckt das Trinkgeld im Netto des Steuersatzes mit dem größten Nettobetrag.

## Weder Einnahme noch Ausgabe

sevDesk kennzeichnet Privates nicht. Der Abgleich lässt deshalb Belege ohne Umsatzsteuer weg, deren Positionen alle auf Privat- ([§ 4 Abs. 1](https://www.gesetze-im-internet.de/estg/__4.html), [§ 12 EStG](https://www.gesetze-im-internet.de/estg/__12.html)), Geldtransit- oder Darlehenskonten oder den [Verrechnungskonten der Umsatzsteuer](umsatzsteuer-rundung.md#umbuchung-der-steuerkonten-im-abschluss) stehen, etwa SKR03 1780 oder 1545 bzw. SKR04 3820 oder 1420, bei GmbH und UG auch die Konten für Gesellschafter, Kapital und Steuern vom Einkommen.

Steht bei einem offenen Posten nur ein Teil auf einem solchen Konto, ist er mit dem Grund „teils Privates …“ gesperrt ([was du tust](umzug-offene-posten.md#was-nicht-übernommen-wird)).

## Steuerarten im Abgleich

**Einnahmen:**

| Steuerregel in sevDesk | Abgleich |
| --- | --- |
| Umsatzsteuerpflichtige Umsätze | Kz 81, Kz 86 |
| Ausfuhren | Kz 43 |
| Innergemeinschaftliche Lieferungen | Kz 41 |
| Steuerfreie Umsätze § 4 UStG, § 19 UStG | Steuerfrei |
| Reverse Charge gem. § 13b UStG | Kz 60 |
| Nicht im Inland steuerbare Leistung | Kz 45 |
| One Stop Shop | OSS, nicht in der Voranmeldung |
| Reverse Charge gem. § 18b UStG | Kz 21 |
| eigene Steuerart | Kennzahlen der Steuerart |
| alles andere | Andere Sätze |

„Nicht im Inland steuerbare Leistung“ kann in sevDesk auch eine Ausfuhrlieferung sein, die in Kz 43 gehört: Vergleiche solche Rechnungen mit der übermittelten Voranmeldung.

Im [Gesamtumsatz nach § 19 UStG](auswertungen-gesamtumsatz.md#gesamtumsatz-nach--19-ustg) zählt Reverse Charge nach § 13b als Inlandsumsatz; „Nicht im Inland steuerbare Leistung“, § 18b und One Stop Shop bleiben ungeklärt, weil der Leistungsort im Ausland nicht bestätigt ist.

**Ausgaben:** Vorsteuer Kz 66 wie im Beleg. Reverse Charge nach § 13b Abs. 2 UStG mit Vorsteuerabzug zählt in Kz 84, 85 und 67 (auch Umsätze nach § 13b Abs. 2 Nr. 3, die eigentlich in Kz 73/74 gehören), Reverse Charge nach § 13b Abs. 1 für EU-Umsätze in Kz 46, 47 und 67.

Innergemeinschaftliche Erwerbe und Reverse Charge ohne Vorsteuerabzug haben noch keine eigenen Kennzahlen.

> [!WARNING]
> **Eigene Steuerarten:** Haben übernimmt die Kennzahlen einer eigenen Steuerart aus sevDesk ungeprüft. Stimmt der Abgleich mit der Voranmeldung, heißt das nur, dass beide dieselbe Steuerart verwendet haben. Vergleiche die Kennzahlen mit der [Anleitung zur Umsatzsteuer-Voranmeldung 2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/2025-12-29-vordruckmuster-USt-voranmeldung-2026.html), vor allem bei [§ 13b UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html): Kz 46/47 nur für sonstige Leistungen von Unternehmern aus dem übrigen EU-Gebiet (§ 13b Abs. 1), Leistungen aus dem Drittland in Kz 84/85. Ob Voranmeldungen zu berichtigen sind, klärst du mit der Steuerberatung.
