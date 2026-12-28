---
title: "Darlehen: Auszahlung, Tilgung und Zinsen buchen"
description: >-
  Aufgenommenes Darlehen in Haben anlegen und die Raten im Bankabgleich auf Tilgung, Zinsen und Gebühren aufteilen.
---

# Darlehen

Ein aufgenommenes Darlehen legst du unter **Geld › Darlehen** an:

## Darlehen anlegen

- **Felder:** Name, **Darlehensgeber** (Kreditinstitut oder anderer Darlehensgeber; Darlehen von Gesellschaftern laufen weiter über das Gesellschafter-Verrechnungskonto), **Restlaufzeit** und **Verwendung** (laufender Betrieb oder Finanzierung von Anlagevermögen).
- **Restschuld:** Ein laufendes Darlehen bringt seine Restschuld zum Stichtag mit, etwa beim Umzug in Haben; ein neues beginnt bei null und bekommt seinen Bestand mit der Auszahlung.
- **Stichtag:** Die Restschuld gilt nach Tagesabschluss. Einen Bankumsatz von diesem Tag oder früher lehnt Haben deshalb als Auszahlung oder Tilgung ab; Zinsen und Gebühren aus dieser Zeit gehen.
- **Kostenstellen:** Als Vorgabe gibst du [KOST1 und KOST2](buchhaltung.md#kostenstellen) an, etwa bei [mehreren Betrieben](buchhaltung.md#mehrere-betriebe) die KOST1 des Betriebs, zu dem die Zinsen gehören. Ändern kannst du sie in der Liste mit **Ändern**; schon Gebuchtes bleibt.
- **Eigenes Zinskonto** (nur für den laufenden Betrieb): Hast du unter [Eigene Konten](buchhaltung.md#eigene-zins--und-privatkonten) eines zur Restlaufzeit angelegt, wählst du es hier oder später mit **Ändern**. Darauf bucht Haben die Zinsen, nicht die Gebühren. Ein archiviertes gilt weiter, bis du ein anderes wählst.
- **Nach der ersten Zuordnung** sind Geber, Restlaufzeit, Verwendung und Restschuld fest, weil sie die Konten bestimmen; Kostenstellen und eigenes Zinskonto bleiben änderbar.

Die Seite zeigt je Darlehen das Konto und den **Bestand**: Restschuld beim Anlegen plus Auszahlungen minus Tilgungen aus dem Bankabgleich.

## Im Bankabgleich zuordnen

Im Bankabgleich ordnest du unter **Direkt buchen** bzw. mit **Aufteilen** „Darlehen“ zu, mit dem Darlehen und dem Teil. KOST1 und KOST2 sind mit der Vorgabe des Darlehens vorbelegt (nicht mit der des Bankkontos) und lassen sich ändern oder auf **Ohne Kostenstelle** setzen; sie stehen an allen Zeilen der Buchung außer dem Geldkonto.

| Teil | Buchung | EÜR (Einzelunternehmen) |
| --- | --- | --- |
| Auszahlung (Eingang) | Bank an Darlehen | keine Wirkung |
| Tilgung (Ausgang, höchstens bis zum Bestand) | Darlehen an Bank | keine Wirkung |
| Zinsen | Zinsaufwand an Bank | Schuldzinsen |
| Gebühren (Bearbeitung, Bereitstellung) | Kreditprovisionen und Verwaltungskostenbeiträge an Bank | Schuldzinsen |

Konten (DATEV-Kontenrahmen 2026): Das Darlehen steht nach Geber und Restlaufzeit auf

| Restlaufzeit | Kreditinstitut SKR03 | SKR04 | Anderer Geber SKR03 | SKR04 |
| --- | --- | --- | --- | --- |
| ohne Angabe | 0630 | 3150 | 1705 Darlehen | 3560 |
| bis 1 Jahr | 0631 | 3151 | 1706 | 3561 |
| 1 bis 5 Jahre | 0640 | 3160 | 1707 | 3564 |
| größer 5 Jahre | 0650 | 3170 | 1708 | 3567 |

Die Restlaufzeit wählst du beim Anlegen; eine feste Grenze gibt Haben nicht vor. Ohne Angabe bestätigst du die Restlaufzeit in einer GmbH oder UG im [Jahresabschluss](gmbh-abschluss.md#vermerke-unter-der-bilanz) je Konto (§ 268 Abs. 5 HGB); die Konten mit Restlaufzeit vermerkt Haben dort von selbst.

Zinsen gehen bei der Finanzierung von Anlagevermögen auf 2126 bzw. 7326 (Zinsen zur Finanzierung des Anlagevermögens), sonst auf 2120 bzw. 7320 (langfristige Verbindlichkeiten), mit Restlaufzeit bis zu einem Jahr auf 2110 bzw. 7310; Gebühren auf 2141 bzw. 7355.

Beispiel: Die Bank bucht eine Rate von 1.000,00 € ab, davon 800,00 € Tilgung und 200,00 € Zinsen. Mit **Aufteilen** in zwei Teile:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 0630 Verbindlichkeiten gegenüber Kreditinstituten | 3150 | 800,00 | |
| 2120 Zinsaufwendungen für langfristige Verbindlichkeiten | 7320 | 200,00 | |
| 1200 Bank | 1800 Bank | | 1.000,00 |

Der Umsatz ist ganz zugeordnet, der Bestand sinkt um 800,00 €, in der EÜR zählen nur die 200,00 € als Schuldzinsen (Anlage EÜR: übrige Schuldzinsen bzw. Schuldzinsen zur Finanzierung von Anlagevermögen). In GmbH und UG rechnet die Steuerberechnung die Zinsen dem Gewerbeertrag anteilig hinzu (§ 8 Nr. 1 a GewStG, über dem Freibetrag).

Die [Liquiditätsvorschau](liquiditaet.md#liquiditätsvorschau) schreibt die zugeordneten Raten fort, bis der Bestand getilgt ist.

Hebst du eine Zuordnung auf, kehrt der Bestand zurück: Eine aufgehobene Tilgung erhöht ihn wieder. Eine Auszahlung lässt sich nur aufheben, solange die Tilgungen danach nicht höher als der Bestand wären; sonst hebst du zuerst die Tilgungen auf.

**Nicht unterstützt:** Darlehen, die das Unternehmen vergibt, Darlehen in Fremdwährung, Disagio und Gesellschafterdarlehen mit eigenem Konto. Die Grenze für Schuldzinsen bei Überentnahmen (§ 4 Abs. 4a EStG, Anlage SZ) rechnet Haben nicht; hast du mehr entnommen, als du Gewinn und Einlagen hattest, prüft das die Steuerberatung.
