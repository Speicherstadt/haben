---
title: "Mehrere Betriebe in Haben erfassen"
description: >-
  Mehrere Betriebe eines Einzelunternehmens anlegen, je Betrieb Vorsteuerabzug und Steuernummer wählen und
  Ertrag und Aufwand je Betrieb sehen.
---

# Mehrere Betriebe

Ein Einzelunternehmen oder ein e.K. mit mehreren Betrieben, etwa einer Photovoltaikanlage und einer Lehrtätigkeit, kann die Betriebe getrennt erfassen.

GbR, GmbH und UG gibt es dafür nicht: Mehrere gewerbliche Betriebe kann nach [BFH X R 8/23, Rz. 19](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202610137) nur eine natürliche Person unterhalten.

Ob zwei gewerbliche Tätigkeiten zwei Betriebe sind, entscheidet Haben nicht; frag dazu die Steuerberatung. Es hängt davon ab, wie gleichartig sie sind und wie eng sie wirtschaftlich, organisatorisch und finanziell zusammenhängen.

Für einen finanziellen Zusammenhang sprechen etwa gemeinsame Kassen, Aufzeichnungen oder Bankkonten ([BFH X R 8/23, Rz. 18 bis 23](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202610137)).

## So gehst du vor

1. Unter **Einstellungen › Eigene Konten › Betriebe** **Mehrere Betriebe erfassen** einschalten.
2. Den [ersten Betrieb](#der-erste-betrieb) prüfen und weitere mit Name und Einkunftsart anlegen.
3. Beim Anlegen jeder [KOST1-Kostenstelle](#kostenstellen-zuordnen) den Betrieb wählen.
4. Je Betrieb [Vorsteuerabzug](#vorsteuerabzug-je-betrieb) und bei Bedarf [eigene Steuernummer](#eigene-steuernummer-und-w-idnr) eintragen.

## Der erste Betrieb

Beim ersten Einschalten legt Haben ihn aus den Firmendaten an, mit der Einkunftsart. Sein Name kommt aus „Art des Betriebs“; ist das Feld leer, heißt er „Hauptbetrieb“. Er ist der Betrieb für Buchungen ohne KOST1.

Name und Einkunftsart jedes Betriebs kannst du später ändern. Der Name geht als Art des Betriebs in die Anlage EÜR, dort höchstens 25 Zeichen; die Grenze steht am Feld.

## Kostenstellen zuordnen

Beim Anlegen einer KOST1-Kostenstelle wählst du den Betrieb; vorgewählt ist keiner. Mehrere Kennungen können zum selben Betrieb gehören, etwa `PV_DACH1` und `PV_DACH2`.

Der Betrieb bleibt ab dem Anlegen fest, auch nach dem Archivieren; für einen anderen Betrieb legst du eine neue Kennung an. KOST2 hat keinen Betrieb.

**Kennungen aus der Zeit vor dem Einschalten** bleiben ohne Betrieb und bebuchbar; sie stehen im Bericht unter „KOST1 ohne Betrieb“.

Sollen sie zu einem Betrieb gehören, archivierst du sie und legst eine neue Kennung mit dem Betrieb an. Buchungen auf die alte Kennung bleiben unter „KOST1 ohne Betrieb“.

Belege ohne KOST1 und Positionen mit einer KOST1 ohne Betrieb gehören zum Betrieb für Buchungen ohne KOST1.

## Vorsteuerabzug je Betrieb

Du wählst am Betrieb: wie in den Firmendaten, mit oder ohne Abzug.

**Ohne** gilt etwa bei einem Betrieb, der nur steuerfreie Umsätze ausführt, die den Vorsteuerabzug ausschließen ([§ 15 Abs. 2 und 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)).

Beispiele sind Heilbehandlungen (§ 4 Nr. 14 UStG) oder Schul- und Bildungsleistungen (§ 4 Nr. 21 UStG). Steuerfreie Ausfuhren und innergemeinschaftliche Lieferungen (§ 4 Nr. 1 UStG) schließen ihn nicht aus.

- Eine Position ohne KOST1 bekommt ganz den Vorsteuerabzug des Betriebs für Buchungen ohne KOST1.
- Gemeinsam genutzte Kosten teilst du auf Positionen mit den KOST1 beider Betriebe auf.
- Die Einstellung wirkt beim Buchen, in der Vorsteuervorschau des Belegs und unter [Verträge](auswertungen-vertraege.md#verträge). Die Liquiditätsvorschau der Dauerbelege rechnet weiter mit den Firmendaten.
- Ein Beleg mit Positionen in mehreren Betrieben teilt seine Vorsteuer je Position, siehe [Anteiliger Vorsteuerabzug](belege-buchen.md#anteiliger-vorsteuerabzug).

## Eigene Steuernummer und W-IdNr

Beides trägst du am Betrieb über **Bearbeiten** im Abschnitt **Eigene Steuernummer und W-IdNr** ein. Der Abschnitt ist zugeklappt, solange nichts darin steht.

- **Steuernummer:** eine eigene mit Bundesland, wenn das Finanzamt den Betrieb unter einer eigenen führt; das Feld für das Bundesland erscheint mit der Steuernummer.
- **W-IdNr:** mit dem Unterscheidungsmerkmal des Betriebs, sobald das Bundeszentralamt für Steuern sie dir mitgeteilt hat ([Hilfe zur Anlage EÜR](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), „Wirtschafts-Identifikationsnummer“).
- **Prüfung:** Haben prüft die Steuernummer wie die der Firma und die W-IdNr nach Form (`DE123456788-00001`) und Prüfziffer.

> [!IMPORTANT]
> Die Steuernummer am Betrieb hat kein Gültigkeitsjahr: Haben setzt sie auch für Jahre ein, bevor das Finanzamt sie vergeben hat. Gibst du ein solches Jahr ab, prüfe vorher, unter welcher Steuernummer der Betrieb damals geführt wurde.

Wie Haben beide in der Anlage EÜR übermittelt, steht unter [Mehrere Betriebe](jahreserklaerung-betriebe.md#mehrere-betriebe). Für den [Investitionsabzugsbetrag](anlagen-iab.md#investitionsabzugsbetrag-nach--7g-estg) gilt § 7g EStG je Betrieb.

## Ergebnis je Betrieb

Unter **Auswertungen › Betriebe** stehen Ertrag, Aufwand und Ergebnis je Betrieb nach Buchungsdatum für ein Jahr oder einen Monat. Das ist nicht der Gewinn der EÜR nach Zufluss.

Getrennt davon stehen KOST1-Kennungen ohne Betrieb, wenn auf sie gebucht ist, und Buchungen ohne KOST1; diese gehören zum ersten Betrieb. Zusammen ergeben alle Zeilen das Gesamtergebnis. Von jeder Zeile gelangst du zu den Buchungen.

Zu Umsatzsteuer, Zahlungen und EÜR je Betrieb siehe [Steuern je Betrieb](buchhaltung-betriebe-steuer.md).

## Ausschalten

Schaltest du die Betriebe aus, verschwinden die Betriebe in den Einstellungen und der Bericht. Betriebe und Zuordnungen bleiben gespeichert; ein alter Link zum Bericht öffnet die Übersicht der Auswertungen.
