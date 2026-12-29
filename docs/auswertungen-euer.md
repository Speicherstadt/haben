---
title: "EÜR: was zählt, wann und in welcher Zeile"
description: >-
  Haben rechnet die EÜR nach Zufluss und Abfluss. Diese Tabellen zeigen je Vorgang Datum und Position, dazu
  Bruttomethode und CSV-Export.
---

# EÜR nach Zufluss und Abfluss

Haben rechnet die EÜR nach § 4 Abs. 3 EStG: Es zählt, wann Geld fließt, nicht wann eine Rechnung geschrieben oder ein Beleg gebucht wurde.

Gerechnet wird wie bei DATEV aus den Buchungen im Journal; eine Rechnung bzw. ein Beleg auf Ziel zählt mit jeder Zahlung anteilig ([Abgleich im Journal](buchhaltung-abgleich.md)).

## Was zählt

### Rechnungen und Belege

| Quelle | Datum | EÜR-Position |
| --- | --- | --- |
| Zahlungseingang, im Bankabgleich einer Rechnung zugeordnet | Buchungstag des Umsatzes | Einnahmen netto (steuerpflichtig oder steuerfrei) und vereinnahmte Umsatzsteuer |
| Zahlung, im Bankabgleich einem Beleg zugeordnet | Buchungstag des Umsatzes | Ausgabe in der Kategorie des Belegs und gezahlte Vorsteuer |
| Gebuchter Beleg, privat oder bar aus der [Kasse](kasse.md) bezahlt | Belegdatum; ein Storno fließt am Datum der Gegenbuchung zurück | wie oben |
| Bareinnahme auf eine Rechnung im [Kassenbuch](kasse.md) | Datum der Bareinnahme | wie ein Zahlungseingang |
| Beleg mit Kategorie „Anlagegut“, bezahlt | Buchungstag bzw. Belegdatum | nur die Vorsteuer; der Kaufpreis wirkt über die AfA |

- **Verkauf aus dem Anlagevermögen:** Bei einer Rechnung mit [diesem Verkauf](rechnungen-steuerhinweise.md#verkauf-aus-dem-anlagevermögen) steht der Erlös als „Veräußerung oder Entnahme von Anlagevermögen“.
- **Beleg ohne Vorsteuerabzug:** Der Bruttobetrag ist Ausgabe.
- **Geschenke:** Nicht abziehbare Geschenke zählen nicht als Ausgabe ([Anlage EÜR](jahreserklaerung-euer.md)).
- **Aufgeteilter Beleg:** Ein [aufgeteilter Beleg](belege-kategorien.md#mehrere-kategorien-auf-einem-beleg) zählt anteilig je Zeile in deren Kategorie.

### Bankumsätze

| Quelle | Datum | EÜR-Position |
| --- | --- | --- |
| Bankumsatz „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“, Ausgang | Buchungstag; die Vorauszahlung für Dezember [um den Jahreswechsel](auswertungen-jahreswechsel.md#umsatzsteuer-vorauszahlung-um-den-jahreswechsel) im Vorjahr | An das Finanzamt gezahlte Umsatzsteuer |
| Bankumsatz „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“, Eingang | Buchungstag | Vom Finanzamt erstattete Umsatzsteuer |
| Bankumsatz „Sondervorauszahlung bei Dauerfristverlängerung (Zahlung oder Erstattung)“ | Buchungstag | wie „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ |
| Bankumsatz „Kontoführung und Bankgebühren“ | Buchungstag | Ausgabe „Kontoführung und Gebühren“ |
| Bankumsatz „Mahngebühren und Verzugszinsen“ oder „Zinserträge“ | Buchungstag | Betriebseinnahmen; zur steuerlichen Zuordnung siehe [Einnahmen ohne gesonderte Umsatzsteuer](#einnahmen-ohne-gesonderte-umsatzsteuer) |
| Bankumsatz „Mahngebühren an Lieferanten (gezahlt)“ | Buchungstag | Ausgabe „Sonstiger Aufwand“, ohne Vorsteuer; eine Erstattung mindert sie |
| Bankumsatz „Verzugszinsen an Lieferanten (gezahlt)“ | Buchungstag | „Übrige Schuldzinsen“, ohne Vorsteuer; eine Erstattung mindert sie |
| Bankumsatz „Steuerzahlung oder Erstattung“ | Buchungstag | je nach Steuerart und Teil ([Steuerzahlungen](bank-steuern-darlehen.md)); Gewerbesteuer nur nachrichtlich, private Steuern gar nicht |
| Bankumsatz „Einnahme oder Ausgabe (Kategorie, Steuersatz)“ | Buchungstag | Einnahme netto und vereinnahmte Umsatzsteuer; Ausgabe brutto in der Kategorie ([Auf eine Kategorie buchen](bank-kategorie.md)) |
| Bankumsatz „Aufladung Guthaben“ | Buchungstag | Ausgabe brutto in der Kategorie, ohne Vorsteuer ([Aufladung eines Guthabens](bank-ueberzahlung.md#aufladung-eines-guthabens)) |
| Beleg, mit einer Aufladung verrechnet | Tag der Aufrechnung | Ausgabe und Vorsteuer wie bei einer Zahlung des Belegs; die Kategorie der Aufladung sinkt um den verrechneten Betrag ([Mit einer Aufladung verrechnen](belege-verrechnen.md#mit-einer-aufladung-verrechnen)) |
| Bankumsatz „Darlehen“ | Buchungstag | Zinsen und Gebühren als „Schuldzinsen zur Finanzierung von Anlagevermögen“ bzw. „Übrige Schuldzinsen“; Auszahlung und Tilgung zählen nicht ([Darlehen](bank-darlehen.md)) |
| Bankumsatz „Überzahlung eines Kunden“ oder „Rückzahlung einer Überzahlung“ | Buchungstag | zählt nicht ([Überzahlung eines Kunden](bank-ueberzahlung.md#überzahlung-eines-kunden)) |
| Bankumsatz „Lohn/Gehalt an Mitarbeiter“, „Lohnsteuer-Anmeldung (Zahlung oder Erstattung)“ oder „SV-Beiträge an Krankenkasse oder Minijob-Zentrale“ | Buchungstag | Löhne und Gehälter einschließlich Lohnsteuer und Sozialversicherung; eine Rückzahlung mindert sie ([Lohn](lohn-buchung.md#buchung)) |

### Kursdifferenz, Nachlass, Darlehen

- **Kursdifferenz** beim Ausgleich einer Rechnung oder eines Belegs in Fremdwährung ([Bankabgleich](bank-skonto.md#kursdifferenz-bei-fremdwährung)): Sie zählt am Buchungstag als Erträge bzw. Aufwendungen aus Kursdifferenzen.

    Die Rechnung bzw. der Beleg zählt dafür in voller Höhe. In der Anlage EÜR: nicht steuerbare Einnahmen bzw. übrige Ausgaben.
- **Rest eines Belegs als „Nachlass eines Dritten“** ([Rest ausbuchen](bank-skonto.md#nachlass-eines-dritten)): Am Buchungstag zählen Aufwand und Vorsteuer des Belegs, als wäre er ganz bezahlt, und der Aufwand sinkt um den Nachlass: zusammen genau die Zahlung.

### Buchungen, Pauschalen, Anlagen

| Quelle | Datum | EÜR-Position |
| --- | --- | --- |
| [Manuelle oder freie Buchung](buchhaltung-manuell.md), im Einzelunternehmen | Datum der Buchung | nach ihren Konten: Erlös als Einnahme, Aufwand in der Zeile seines Kontos, Umsatzsteuer als vereinnahmte Umsatzsteuer; Privatkonten zählen nicht |
| [Sachentnahme](buchhaltung-manuell.md) (freie Buchung mit Steuerschlüssel) | Datum der Buchung | Sonstige Sach-, Nutzungs- und Leistungsentnahmen (netto) und die Umsatzsteuer darauf bei der vereinnahmten Umsatzsteuer |
| [Pauschale](pauschalen.md) | Datum der Pauschale, beim Arbeitszimmer das Jahr | Ausgabe je Pauschale (Homeoffice, Arbeitszimmer, Fahrten, Verpflegung, Wege zur Betriebsstätte) |
| Anlagenverzeichnis | Jahr laut Abschreibungsplan | AfA, Sofortabschreibung GWG, Auflösung Sammelposten, Restbuchwert bei Abgang ([Anlagen und AfA](anlagen.md)) |
| Entnahme einer Anlage | Abgangsdatum | Entnahmewert als „Veräußerung oder Entnahme von Anlagevermögen“, die Umsatzsteuer darauf als „Umsatzsteuer auf unentgeltliche Wertabgaben“ ([Entnahme](anlagen-abgang.md#entnahme)) |

**Journalbuchungen aus dem [Datenimport](belegimport.md#zahlungen-journal-und-eür)** zählen bei offenen Forderungen oder Verbindlichkeiten erst am Tag der zugeordneten Zahlung, sonst zum Buchungsdatum, nach den ursprünglichen Konten und bei Teilzahlungen anteilig. Das gilt auch bei [Steuerkonten](auswertungen-uebernahme.md#steuerkonten-im-übernommenen-journal); eine Rechnung aus einem [Saldenvortrag](auswertungen-uebernahme.md#saldenvortrag-im-übernommenen-journal) zählt nicht immer.

## Teilzahlungen und Raten

Haben teilt eine Teilzahlung im Verhältnis der Rechnung bzw. des Belegs auf Netto und Steuer je Steuersatz auf, nach der [Verrechnung einer Korrektur](rechnungen-verrechnen.md#zahlung-nach-der-verrechnung) im Verhältnis dessen, was von der Rechnung bleibt. Der Anteil einer [Kaution](rechnungen-positionen.md#kaution) zählt nicht.

Raten rechnet Haben über alle Zahlungen fort, auch über den Jahreswechsel: Ist alles bezahlt, ergeben sie auf den Cent die gebuchten Beträge.

## Aufgehobene Zuordnung

Eine aufgehobene Zuordnung hebt die Zahlung in derselben EÜR-Position auf, auch eine Umsatzsteuerzahlung; sie zählt nicht als Erstattung des Finanzamts ([amtliche Anleitung EÜR 2025, Zeilen 18 und 58](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)).

## Konten ohne eigene Zeile

Eine Kanzlei bucht auch auf Erfolgskonten, die Haben selbst nicht bebucht, etwa SKR03 4127 „Geschäftsführergehälter“.

- **GmbH und UG:** Übernimmt der [Datenimport](belegimport.md#zahlungen-journal-und-eür) solche Buchungen, zählen die Auswertungen sie nach dem GuV-Posten des Kontos im DATEV-Kontenrahmen bei den Einnahmen bzw. Ausgaben; eine Erstattung auf ein Aufwandskonto mindert die Ausgaben.
- **Einzelunternehmen und GbR:** Der Import lehnt sie ab; was vorher übernommen wurde, nennt der [Abgleich](buchhaltung-abgleich.md).

Nicht als Einnahme oder Ausgabe zählen bei GmbH und UG:

- die Steuern vom Einkommen und Ertrag: Körperschaft-, Gewerbe- und Kapitalertragsteuer und der Solidaritätszuschlag wie bei Buchungen von Haben, dazu latente Steuern ([§ 274 Abs. 2 Satz 3 HGB](https://www.gesetze-im-internet.de/hgb/__274.html)) und ausländische Steuern;
- die Verwendung des Ergebnisses, etwa eine Einstellung in Rücklagen ([§ 275 Abs. 4 HGB](https://www.gesetze-im-internet.de/hgb/__275.html)) oder eine Vorabausschüttung (DATEV-Kontenrahmen 2026, [SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=18) 2870, [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=29) 7790).

## Was nicht zählt

- Bankumsätze, die du noch nicht zugeordnet hast. Ordne vor dem Jahresabschluss alles im [Bankabgleich](bank.md) zu.
- Belege, die noch nicht gebucht sind, und über die Bank zu zahlende Belege ohne zugeordnete Zahlung (die stehen unter „Offene Verbindlichkeiten“).
- Privatentnahmen und -einlagen sowie Geldtransit zwischen eigenen Konten. Sie sind nicht betrieblich. Ausnahmen sind die Sachentnahme und die private Nutzung von Firmenwagen: Sie zählen als Einnahme (§ 6 Abs. 1 Nr. 4 EStG).
- Rechnungsentwürfe und Rechnungen ohne Zahlungseingang.
- [Umbuchungen der Steuerkonten im Abschluss](umsatzsteuer-rundung.md#umbuchung-der-steuerkonten-im-abschluss) über 1789 bzw. 3840, der Saldenvortrag und die Anrechnung der Sondervorauszahlung. Sie gleichen nur Bestände aus.

## Bruttomethode

Wie in der Anlage EÜR ist die vereinnahmte Umsatzsteuer eine Betriebseinnahme. Gezahlte Vorsteuer und die an das Finanzamt gezahlte Umsatzsteuer sind Betriebsausgaben, eine Erstattung vom Finanzamt ist wieder Einnahme.

Nicht abziehbare Steuer gehört zum Aufwand oder zu den Anschaffungskosten; nur der [abziehbare Anteil](belege-buchen.md#anteiliger-vorsteuerabzug) steht unter den Vorsteuerbeträgen.

Ob du Ist- oder Soll-Versteuerung eingestellt hast, ändert nicht, wann die EÜR eine Zahlung zählt; das betrifft nur die [Umsatzsteuer-Voranmeldung](umsatzsteuer.md) und nach einer [Korrektur](auswertungen-korrektur.md) die Aufteilung der Einnahmen.

## Die EÜR-Tabelle

Die Tabelle „Einnahmen-Überschuss-Rechnung“ zeigt Betriebseinnahmen, Betriebsausgaben (je Belegkategorie und Pauschale eine Zeile) und Gewinn bzw. Verlust, jeweils nur Zeilen mit Betrag. Bei der Bewirtung steht nur der abziehbare Teil von 70 %. Nicht abziehbare Geschenke fehlen in den Betriebsausgaben.

Darunter stehen nachrichtlich die nicht abziehbaren 30 % der Bewirtung, die nicht abziehbaren Geschenke über 50 € (mit Umsatzsteuer) und die nicht abziehbare Gewerbesteuer samt Nebenleistungen; Gewinn und Summen ändern sich dadurch nicht.

Belege ohne gültige Kategorie landen unter „Sonstiger Aufwand“; welche Kategorie auf welches Konto geht, steht unter [Kontenrahmen](buchhaltung-kontenrahmen.md).

### Einnahmen ohne gesonderte Umsatzsteuer

Wohin sie gehören ([Amtliche Anleitung EÜR 2024](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2024), [Amtliche Anleitung EÜR 2025](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)):

| Fall | Zeile der Anlage EÜR |
| --- | --- |
| Kleinunternehmer im Zahlungsmonat, auch mit Befreiung nach § 4 UStG, Reverse Charge oder Leistungsort im Ausland | 12 |
| davon nicht steuerbare Betriebseinnahmen, ab 2025 dazu die Abzüge nach § 19 Abs. 2 UStG; erhöht den Gewinn kein zweites Mal | 13 (nachrichtlich) |
| Regelbesteuerung: umsatzsteuerfrei, nicht steuerbar, Reverse Charge | 16 |
| Leistung aus einem Jahr vor dem Wechsel zur Kleinunternehmerregelung, auch wenn du sie danach als Kleinunternehmer bezahlt bekommst | 15 und 17, ohne Umsatzsteuer 16 |
| Verkauf oder Entnahme einer Anlage | 19 |

## EÜR als CSV

„EÜR als CSV“ lädt `EÜR-<Jahr>-<Firma>.csv` (Firma: der Name aus den Firmendaten) mit allen Zeilen der Tabelle, den beiden Summen, dem Ergebnis und nachrichtlich den nicht abziehbaren Beträgen (30 % der Bewirtung, Geschenke über 50 €, Gewerbesteuer), im [CSV-Format der Exporte](exporte-inhalt.md#csv-format).

Excel und LibreOffice öffnen sie mit Doppelklick.

Bei eingeschalteten [Betrieben](buchhaltung-betriebe-steuer.md#eür-je-betrieb) lädt `/api/auswertungen/<Jahr>?betrieb=<id oder Name>` die EÜR eines Betriebs, als `EÜR-<Jahr>-<Betrieb>-<Firma>.csv`; ohne `betrieb` bleibt es die gemeinsame EÜR. Ein unbekannter Betrieb ergibt `404`.
