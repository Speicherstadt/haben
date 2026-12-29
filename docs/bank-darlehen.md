---
title: "Darlehen: Auszahlung, Tilgung und Zinsen buchen"
description: >-
  Aufgenommenes Darlehen in Haben anlegen und die Raten im Bankabgleich auf Tilgung, Zinsen und Gebühren aufteilen.
---

# Darlehen

Ein aufgenommenes Darlehen legst du unter **Geld › Darlehen** an:

- **Felder:** Name, **Darlehensgeber** (Kreditinstitut oder anderer Darlehensgeber; Darlehen von Gesellschaftern laufen weiter über das Gesellschafter-Verrechnungskonto), **Restlaufzeit** und **Verwendung** (laufender Betrieb oder Finanzierung von Anlagevermögen).
- **Restschuld:** Ein laufendes Darlehen bringt seine Restschuld zum Stichtag mit, etwa beim Umzug in Haben; ein neues beginnt bei null und bekommt seinen Bestand mit der Auszahlung.
- **Stichtag:** Die Restschuld gilt nach Tagesabschluss. Einen Bankumsatz von diesem Tag oder früher lehnt Haben deshalb als Auszahlung oder Tilgung ab; Zinsen und Gebühren aus dieser Zeit gehen. In der EÜR bucht die Übernahme nichts.
- **Kostenstellen:** Als Vorgabe gibst du [KOST1 und KOST2](buchhaltung-kostenstellen.md) an, etwa bei [mehreren Betrieben](buchhaltung-betriebe.md#kostenstellen-zuordnen) die KOST1 des Betriebs, zu dem die Zinsen gehören. Ändern kannst du sie in der Liste mit **Ändern**; schon Gebuchtes bleibt.
- **Eigenes Zinskonto** (nur für den laufenden Betrieb): Hast du unter [Eigene Konten](buchhaltung-eigene-konten.md#eigene-zins--und-privatkonten) eines zur Restlaufzeit angelegt, wählst du es hier oder später mit **Ändern**. Darauf bucht Haben die Zinsen, nicht die Gebühren. Ein archiviertes gilt weiter, bis du ein anderes wählst.
- **Nach der ersten Zuordnung** sind Geber, Restlaufzeit, Verwendung und Restschuld fest, weil sie die Konten bestimmen; Kostenstellen und eigenes Zinskonto bleiben änderbar.

Die Seite zeigt je Darlehen das Konto und den **Bestand**: Restschuld beim Anlegen plus Auszahlungen minus Tilgungen aus dem Bankabgleich.

Der Name führt auf die Seite des Darlehens. Sie nennt Bestand heute, Restschuld, Darlehensgeber, Restlaufzeit, Verwendung und Konto, dazu gesetzte Kostenstellen und das eigene Zinskonto, darunter alle zugeordneten **Zahlungen**, die jüngste zuerst: eine aufgeteilte Rate als eine Zahlung mit Tilgung und Zinsen, mit Link auf ihren Umsatz. Daneben liegen die [Unterlagen](#unterlagen).

## Stichtag bei Bilanzierung

Bei Bilanzierung nimmst du als Stichtag den Tag vor der Eröffnung in Haben, meist den 31.12. Derselbe Betrag muss in der Eröffnung auf dem Konto des Darlehens stehen:

- **GmbH und UG:** in der [Eröffnungsbuchung](gmbh-abschluss-eroeffnung.md#saldenvortrag-und-eröffnung-gmbh-und-ug).
- **Einzelunternehmen:** als Schuld in den [Eröffnungsbeständen](einzelunternehmen-bilanz.md#bilanzbeginn).

Prüfe vorher, ob er dort schon steht, etwa aus einem DATEV-Stapel.

Wechselst du mit einem laufenden Darlehen von der EÜR zur Bilanz, trägst du den Bestand am Tag vor dem Bilanzbeginn ein; der Entwurf kennt nur die Zahlungen, nicht die übernommene Restschuld.

## Bestand

### Bestand an einem Tag

Mit **Bestand am** über der Liste der Darlehen siehst du ihn am Ende eines Tages, etwa zum 31.12.; künftige Raten rechnet Haben nicht ein, und vor dem Stichtag der Übernahme kennt es den Bestand nicht.

Es zählt der Tag der Buchung:

- eine Rate ab ihrem Buchungstag, auch wenn du sie erst später zuordnest,
- eine Aufhebung und eine neue Zuordnung danach ab dem [Tag der Aufhebung](bank-aufheben.md),
- bei einem vorgemerkten Umsatz frühestens ab dessen Buchungstag.

Eine Auszahlung lässt sich nur aufheben, solange die Tilgungen danach nicht höher als der Bestand wären; sonst hebst du zuerst die Tilgungen auf.

### Abgleich mit dem Journal

Bei Bilanzierung vergleicht Haben den Bestand mit den Darlehenskonten im Journal samt Eröffnung, getrennt nach Kreditinstituten und anderen Darlehensgebern, jeweils über alle Restlaufzeiten.

Weicht er ab, sagen es die Seiten **Darlehen** und **Jahresabschluss**; der Hinweis sperrt nichts. Meist fehlt die Restschuld in der Eröffnung. Sonst steht auf dem Konto eine Schuld, die hier nicht als Darlehen angelegt ist, oder du hast von Hand darauf gebucht, etwa zugeschlagene Zinsen.

## Im Bankabgleich zuordnen

Im Bankabgleich ordnest du unter **Direkt buchen** bzw. mit **Aufteilen** „Darlehen“ zu, mit dem Darlehen und dem Teil. KOST1 und KOST2 sind mit der Vorgabe des Darlehens vorbelegt (nicht mit der des Bankkontos) und lassen sich ändern oder auf **Ohne Kostenstelle** setzen; sie stehen an allen Zeilen der Buchung außer dem Geldkonto.

| Teil | Buchung | EÜR (Einzelunternehmen) |
| --- | --- | --- |
| Auszahlung (Eingang) | Bank an Darlehen | keine Wirkung |
| Tilgung (Ausgang, höchstens bis zum Bestand am Tag der Zahlung und danach) | Darlehen an Bank | keine Wirkung |
| Zinsen | Zinsaufwand an Bank | Schuldzinsen |
| Gebühren (Bearbeitung, Bereitstellung) | Kreditprovisionen und Verwaltungskostenbeiträge an Bank | Schuldzinsen |

Konten (DATEV-Kontenrahmen 2026): Das Darlehen steht nach Geber und Restlaufzeit auf:

| Restlaufzeit | Kreditinstitut SKR03 | SKR04 | Anderer Geber SKR03 | SKR04 |
| --- | --- | --- | --- | --- |
| ohne Angabe | 0630 | 3150 | 1705 Darlehen | 3560 |
| bis 1 Jahr | 0631 | 3151 | 1706 | 3561 |
| 1 bis 5 Jahre | 0640 | 3160 | 1707 | 3564 |
| größer 5 Jahre | 0650 | 3170 | 1708 | 3567 |

Die Restlaufzeit wählst du beim Anlegen; eine feste Grenze gibt Haben nicht vor. Sie bestimmt Konto und Zinskonto und bleibt, auch wenn das Darlehen kürzer wird ([Restlaufzeit im Jahresabschluss](#restlaufzeit-im-jahresabschluss)).

Zinsen gehen bei der Finanzierung von Anlagevermögen auf 2126 bzw. 7326 (Zinsen zur Finanzierung des Anlagevermögens), sonst auf 2120 bzw. 7320 (langfristige Verbindlichkeiten), mit Restlaufzeit bis zu einem Jahr auf 2110 bzw. 7310; Gebühren auf 2141 bzw. 7355.

Beispiel: Die Bank bucht eine Rate von 1.000,00 € ab, davon 800,00 € Tilgung und 200,00 € Zinsen. Mit **Aufteilen** in zwei Teile:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 0630 Verbindlichkeiten gegenüber Kreditinstituten | 3150 | 800,00 | |
| 2120 Zinsaufwendungen für langfristige Verbindlichkeiten | 7320 | 200,00 | |
| 1200 Bank | 1800 Bank | | 1.000,00 |

Der Umsatz ist ganz zugeordnet, der Bestand sinkt um 800,00 €, in der EÜR zählen nur die 200,00 € als Schuldzinsen (Anlage EÜR: übrige Schuldzinsen bzw. Schuldzinsen zur Finanzierung von Anlagevermögen). In GmbH und UG rechnet die Steuerberechnung die Zinsen dem Gewerbeertrag anteilig hinzu (§ 8 Nr. 1 a GewStG, über dem Freibetrag).

Die [Liquiditätsvorschau](liquiditaet-loehne.md#darlehen) schreibt die zugeordneten Raten fort, bis der Bestand getilgt ist.

**Nicht unterstützt:** Darlehen, die das Unternehmen vergibt, Darlehen in Fremdwährung, Disagio und Gesellschafterdarlehen mit eigenem Konto. Die Grenze für Schuldzinsen bei Überentnahmen (§ 4 Abs. 4a EStG, Anlage SZ) rechnet Haben nicht; hast du mehr entnommen, als du Gewinn und Einlagen hattest, prüft das die Steuerberatung.

## Restlaufzeit im Jahresabschluss

Die Bilanz weist bei den Verbindlichkeiten aus, was bis zu einem Jahr und was darüber hinaus läuft ([§ 268 Abs. 5 HGB](https://www.gesetze-im-internet.de/hgb/__268.html)). Das ändert sich jedes Jahr, auch ohne Umbuchung.

Im [Jahresabschluss](gmbh-abschluss-bilanz.md#vermerke-unter-der-bilanz) trägst du je Darlehenskonto ein, was laut Tilgungsplan erst nach dem Ende des Folgejahres fällig ist. Konto, Zinskonto und frühere Buchungen bleiben, wie sie sind.

Beispiel: Von einem Darlehen mit „1 bis 5 Jahre“ stehen zum 31.12.2025 noch 19.200,00 € offen, 2026 sind zwölf Raten mit je 800,00 € Tilgung fällig. Du trägst 9.600,00 € ein; Bilanz und E-Bilanz zeigen 9.600,00 € bis zu einem Jahr und 9.600,00 € darüber.

### Umgliederung auch im Journal

Will die Steuerberatung die Umgliederung auch im Journal und im DATEV-Export sehen, buchst du sie als [manuelle Buchung](buchhaltung-manuell.md), im Beispiel:

| Datum | Buchung | Betrag |
| --- | --- | ---: |
| 31.12.2025 | 0640 an 0631 (SKR04: 3160 an 3151) | 9.600,00 |
| 01.01.2026 | 0631 an 0640 (SKR04: 3151 an 3160) | 9.600,00 |

Die Rückbuchung ist nötig, weil Haben die Raten weiter auf das Konto des Darlehens bucht. Die Gesamtschuld und der Gewinn ändern sich dadurch nicht. Im Jahresabschluss schlägt Haben dann für 0640 den Rest als länger als ein Jahr vor; 0631 gilt als kurzfristig.

## Unterlagen

Auf der Seite des Darlehens legst du in der Karte **Unterlagen** ab, was dazugehört, etwa Darlehensvertrag, Tilgungsplan oder eine Vertragsänderung.

- **Wie am Kontakt:** Vom Hinzufügen bis zu Aufbewahrung, Änderungsprotokoll, Backup und Umzug gilt dasselbe wie bei den [Unterlagen am Kontakt](kontakte-notizen.md#unterlagen).
- **Wer sie sieht:** in Haben nur Inhaber, nicht die Steuerberatung. Auch im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport) liegen die Dateien nicht.
- **Tilgungsplan:** Haben liest nichts daraus, auch nicht für die [Restlaufzeit im Jahresabschluss](#restlaufzeit-im-jahresabschluss).
