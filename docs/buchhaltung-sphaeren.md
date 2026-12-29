---
title: "Sphären für steuerbegünstigte GmbH und UG"
description: >-
  Sphären an Kostenstellen einschalten, Kosten des Sammelpostens umlegen und Ertrag, Aufwand und Ergebnis je
  Sphäre auswerten.
---

# Sphären

Für eine steuerbegünstigte GmbH oder UG kannst du unter **Einstellungen › Eigene Konten › Kostenstellen** die **Sphären** einschalten.

## So gehst du vor

1. **Sphären** einschalten.
2. Beim [Anlegen einer KOST1-Kostenstelle](buchhaltung-kostenstellen.md#so-gehst-du-vor) die Sphäre wählen. Die Kennung allein ordnet ihr keine Sphäre zu.
3. Jeder Aufwands- und Ertragsposition eine KOST1 mit Sphäre geben.
4. Unter **Auswertungen › Sphären** [auswerten](#sphären-auswerten) und den Sammelposten prüfen.

Der DATEV-Export übergibt die Kennung unverändert. Der Kontenrahmen SKR42 ist noch nicht verfügbar.

## Kennungen und Zuordnung

| Zuordnung | Standardkennung für KOST1 |
| --- | --- |
| Ideeller Bereich | `1` |
| Vermögensverwaltung | `2` |
| Zweckbetrieb | `3`, weitere Zweckbetriebe `31` bis `39` |
| Wirtschaftlicher Geschäftsbetrieb | `4`, weitere Geschäftsbetriebe `41` bis `49` |
| Sammelposten für Ungeklärtes und gemeinsame Kosten | `9` |

- **Sammelposten:** Wähle ihn beim Anlegen ausdrücklich aus. Eine vorhandene `9` ohne Zuordnung bleibt unter **KOST1 ohne Sphäre**.
- **Fest:** Die Zuordnung bleibt fest. Auch nach dem Archivieren kannst du eine Kennung im selben Feld nicht erneut vergeben.
- **Belegte Standardkennung:** Vereinbare mit der Kanzlei eine freie Kennung, etwa `KULTUR`.
- **Ohne Zuordnung:** Eine Standardkennung kannst du ohne Zuordnung oder mit der Zuordnung aus der Tabelle anlegen.

## Was Haben verlangt

Bei eingeschalteten Sphären braucht jede Aufwands- und Ertragsposition eine KOST1 mit Sphäre, auch der Sammelposten zählt. Die Auswahllisten nennen die Sphäre unter dem Namen der Kostenstelle. Bestandskonten brauchen keine Sphäre, auch **Hardware** und Anlagegüter nicht. KOST2 bleibt frei für Projekte.

Geprüft wird beim:

- Festschreiben von eigenen Rechnungen,
- Übernehmen von [Rechnungen aus einem Fremdsystem](rechnungen-fremdsystem.md#rechnungen-aus-einem-fremdsystem),
- Buchen von Eingangsbelegen,
- Buchen von [Direktbuchungen im Bankabgleich](bank-direkt-buchen.md) samt Gebühren und von [Bareinnahmen ohne Rechnung](kasse-bareinnahme.md#bareinnahme-ohne-rechnung).

### Besondere Rechnungen

- **Schlussrechnung:** Die KOST1 steht an den Leistungen, Anzahlungen und ihre Abzüge brauchen keine.
- **Korrektur:** Fehlt auf der ursprünglichen Rechnung bei einer Erlösposition die Sphäre, darf auch die Korrektur ohne bleiben. Sonst stünde nur die Minderung in einer Sphäre.

    Positionen mit Nettobetrag null und Anzahlungsabzüge zählen dabei nicht mit.
- **Storno und Rechnungsaustausch:** Beide behalten die Zuordnung der ursprünglichen Rechnung.
- **Steuerfreie Rechnung mit einer Minusposition:** Plus und Minus passen nur mit derselben KOST1 in einen DATEV-Satz. Stelle für verschiedene Sphären getrennte Rechnungen.

### Was nicht geprüft wird

Ohne Prüfung stehen im Bericht unter **Ohne Zuordnung**:

- Darlehenszinsen und -gebühren ohne KOST1 ([Darlehen](bank-darlehen.md));
- Steuern und Kursdifferenzen, für die du im Bankabgleich keine Kostenstelle wählen kannst;
- Skonto, Forderungsausfall und andere Ausbuchungen; nur ein [Nachlass eines Dritten](bank-skonto.md#nachlass-eines-dritten) folgt der KOST1 des Belegs;
- Abschreibung und Abgang einer Anlage ohne KOST1;
- Löhne und manuelle Buchungen ohne KOST1;
- Korrekturen aus einem Fremdsystem zu Rechnungen vor dem Start.

Abschreibungen folgen der KOST1 der [Anlage](anlagen.md#so-gehst-du-vor). Wähle sie vor der ersten Abschreibung, danach ist sie fest.

## Sphären auswerten

Unter **Auswertungen › Sphären** stehen Ertrag, Aufwand und Ergebnis je Sphäre nach Buchungsdatum. Getrennt davon stehen der Sammelposten, Kennungen ohne Sphäre und Buchungen ohne KOST1.

Zusammen ergeben sie das Ergebnis der GuV im selben Zeitraum. Von jeder Zeile gelangst du zu den Buchungen.

Wählst du **Gesamtes Jahr**, zeigt der Bericht einen Hinweis, wenn der Saldo des Sammelpostens von null abweicht.

Über **Buchungen des Sammelpostens ansehen** prüfst du, welche Kosten du zum Jahresende noch auf die Sphären verteilen musst. Haben bucht nichts automatisch um und sperrt den Abschluss nicht.

## Kosten des Sammelpostens umlegen

1. Im Jahresbericht den **Sammelposten** öffnen.
2. Ist das Buchungsdatum offen, als Inhaber unter **Kosten umlegen** die noch nicht verteilten Aufwandszeilen der aktuellen Seite wählen.

    Dazu zählen auch Gutschriften. Stornierte Zeilen, Gegenbuchungen und künftige Buchungen stehen nicht zur Wahl.
3. Nur Kosten mit demselben Schlüssel wählen und je Zielkostenstelle den Anteil in Prozent eingeben.
4. Mit **Umlage prüfen** Verteilung und Buchungsdatum ansehen.
5. **Umlage buchen:** Erst damit wird je ausgewählter Zeile eine Umbuchung festgeschrieben.

Gebucht wird im laufenden Wirtschaftsjahr zum heutigen Tag, sonst zum letzten Tag des offenen Wirtschaftsjahrs. Sachkonto, KOST2 und Gesamtergebnis bleiben gleich.

Beispiel: Bei 200 € Verwaltungskosten ergeben 70 % für den ideellen Bereich und 30 % für den Zweckbetrieb 140 € und 60 €.

Im Journal kannst du die Umlage stornieren und die Kosten danach erneut verteilen. Wenn du den ursprünglichen Beleg stornierst, storniere auch die Umlage. Wie die Umbuchung im DATEV-Export aussieht, steht unter [Exporte](exporte-datev-kostenstellen.md#umlage-des-sammelpostens).

## Bestehende Buchungen und Ausschalten

Bereits gebuchte Vorgänge bleiben unverändert. Du kannst sie auch ohne Sphäre stornieren.

Schaltest du Sphären aus, verschwinden die Zuordnungen in den Einstellungen und der Bericht. Gespeicherte Zuordnungen bleiben erhalten. Ein alter Link zum Bericht öffnet dann die Übersicht der Auswertungen.
