---
title: "Angebote schreiben und mit einem Klick zur Rechnung machen"
description: >-
  Angebote im selben Editor wie Rechnungen schreiben, als PDF versenden und nach der Annahme mit
  einem Klick in eine E-Rechnung umwandeln.
---

# Angebote

Unter **Angebote** schreibst du Angebote mit demselben Editor wie Rechnungen. Nimmt der Kunde an, machst du daraus mit einem Klick eine Rechnung. Das Suchfeld über der Liste filtert nach Nummer, Kunde und Bruttobetrag, ab drei Zeichen auch nach [Positionen und Texten](suche.md#was-sie-findet); die [Schnellsuche](suche.md) sucht über alle Bereiche.

## Angebot schreiben

Einleitung, Texte zu Positionen und Hinweis unterstützen [fett, kursiv, unterstrichen und Listen](rechnungen.md#fett-kursiv-unterstrichen-und-listen), mit derselben Darstellung in Vorschau und PDF.

**Neues Angebot** öffnet den Editor:

- Kunde und, wenn er Personen hat, ein [Ansprechpartner](kontakte.md#ansprechpartner) („z. Hd.“ im PDF und in Auftragsbestätigung und Lieferschein; der einzige aktive ist gleich ausgewählt)
- Angebotsdatum
- **Gültig bis**, vorbelegt mit 30 Tagen
- optional der geplante Leistungszeitraum
- optional **Bestellnummer**, **Eigene Auftragsnummer** und **Lieferscheinnummer**; sie stehen im Kopfblock des PDFs und gehen in die Rechnung aus dem Angebot über ([wie bei der Rechnung](rechnungen.md#bestellnummer-auftrag-und-lieferschein))
- optional eine abweichende **Lieferanschrift**; sie steht im PDF und geht in Auftragsbestätigung, Lieferschein und die Rechnung aus dem Angebot über ([wie bei der Rechnung](rechnungen.md#lieferanschrift))
- Umsatzsteuer: dieselbe Auswahl und ausdrückliche Zuordnung wie bei der [Rechnung](rechnungen.md#umsatzsteuer-auf-der-rechnung), auch eine eigene §-4-Befreiung neben § 19 oder ein geklärter ausländischer Leistungsort. Die Rechnung übernimmt die gespeicherte Zuordnung.
- Sprache, vorbelegt vom Kunden (siehe [Rechnungen auf Englisch](rechnungen.md#rechnungen-auf-englisch))
- mit weiteren Zahlungskonten das **Zahlungskonto**, vorbelegt mit dem bevorzugten des Kunden; die Rechnung aus dem Angebot übernimmt es ([Zahlungskonto](rechnungen-zahlung.md#zahlungskonto))
- Preise netto oder brutto inklusive Umsatzsteuer, wie bei der [Rechnung](rechnungen.md#nettopreise-oder-bruttopreise)
- Einleitung über den Positionen, Positionen und ein Hinweis, beide auch aus [Textbausteinen](rechnungen.md#textbausteine) und mit [Platzhaltern](rechnungen.md#platzhalter-in-einleitung-und-hinweis) wie `{nummer}` oder `{gueltig}`; Einleitung und Hinweis sind mit dem [Standard-Textbaustein](rechnungen.md#standard-je-belegart) für Angebote vorbelegt, wenn es einen gibt
- zu jeder Position optional ein mehrzeiliger **Text zur Position** wie bei der [Rechnung](rechnungen.md#positionen); er steht im PDF unter der Bezeichnung und geht in die Rechnung aus dem Angebot über
- auf Wunsch der Anteil der Arbeits-, Maschinen- und Fahrtkosten unter den Summen, je Position gekennzeichnet; optionale und alternative Positionen zählen nicht mit; die Auftragsbestätigung zeigt den Satz ebenso ([§ 35a EStG](rechnungen.md#arbeits--maschinen--und-fahrtkosten--35a-estg))
- zu jeder Position optional die **Art.-Nr.**, aus dem Artikelkatalog übernommen; sie steht im PDF, in Auftragsbestätigung und Lieferschein und geht in die Rechnung aus dem Angebot über (in der E-Rechnung BT-155, siehe [Positionen](rechnungen.md#positionen))
- **Positionsrabatt** und **Gesamtrabatt** in Prozent oder als Betrag wie bei der [Rechnung](rechnungen.md#rabatte); die Rechnung aus dem Angebot übernimmt beide
- Positionen zu 0,00 €, etwa eine kostenlose Anfahrt, wie bei der [Rechnung](rechnungen.md#positionen); die Angebotssumme muss positiv sein
- **optionale** und **alternative** Positionen, die nicht zur Summe zählen (siehe unten)
- optional ein **Zahlungsplan** (siehe unten)
- optional **Anhänge**: weitere PDF-Dateien wie AGB oder eine Leistungsbeschreibung (siehe unten)

**Vorschau** im Kopf zeigt das Angebot, von rechts über das Formular oder neben ihm angeheftet ([wie bei der Rechnung](rechnungen.md#vorschau)). Der Entwurf lässt sich beliebig speichern, ändern und löschen. **Kopieren** speichert, was noch nicht gespeichert ist, und legt daraus einen neuen Entwurf an, mit denselben Angaben wie beim Kopieren eines festgeschriebenen Angebots (unten); so lässt sich ein Entwurf als Vorlage für ähnliche Angebote aufheben, dann erst kopieren und in der Kopie ändern. **Entwurf als PDF** lädt ihn als PDF aus der Vorlage des festgeschriebenen Angebots, mit „ENTWURF“ über jeder Seite und statt der Nummer, ohne eine Nummer zu vergeben ([wie bei der Rechnung](rechnungen.md#entwurf-als-pdf)).

Überschriften, Zwischensummen und ausgeblendete Preise setzt du wie in der [Rechnung](rechnungen.md#überschriften-zwischensummen-und-paketpreise) über das Menü `⋯` der Position. Ein Angebot hat kein XML, ein ausgeblendeter Preis steht dort also nirgends. Zwischensummen zählen wie die Angebotssumme ohne optionale und alternative Positionen. Eine Überschrift an einer Alternative beginnt keine Gruppe: Die Alternative gehört zur Gruppe ihrer Hauptposition (2.1a).

### Optionale und alternative Positionen

Wie in Lexware Office bietest du in einem Angebot Wahlmöglichkeiten an:

- **Optional** ist eine Zusatzleistung, die der Kunde dazu bestellen kann, etwa eine Schulung. Er kann keine, eine oder mehrere optionale Positionen nehmen.
- Eine **Alternative** ist eine andere Variante der Position direkt darüber, ihrer Hauptposition, etwa „Website mit Shop“ statt „Website“. Unter einer Hauptposition können mehrere Alternativen stehen; der Kunde nimmt genau eine Variante.

So legst du sie an und stellst sie um:

- **Alternative hinzufügen** unter einer Position legt eine Alternative zu ihr an, hinter ihren übrigen Alternativen. Alternativen stehen eingerückt und tragen die Nummer ihrer Hauptposition mit Buchstaben, etwa 1a und 1b.
- Der Pfeil an **Position hinzufügen** bietet **Optionale Position hinzufügen**.
- Im Menü `⋯` der Position stellst du um: **Als optional anbieten** und zurück **Fest anbieten**, eine Alternative **Als eigene Position**. Wird eine Hauptposition optional, werden ihre Alternativen es auch, jede für sich. An der letzten Position, die zur Summe zählt, fehlt **Als optional anbieten**, denn mindestens eine muss zählen; aus demselben Grund fehlt dort **Entfernen**, solange keine Alternative nachrücken kann.
- Folgen einer Alternative weitere derselben Hauptposition, etwa bei 1a vor 1b, bietet das Menü zwei Wege: **Als eigene Position hinter Pos. 1** stellt sie hinter die Gruppe, 1b bleibt Alternative zu Pos. 1. **Als eigene Position, mit 1b als Alternative** lässt sie an ihrer Stelle, 1b gehört dann zu ihr.
- Löschst du eine Hauptposition, rückt ihre erste Alternative an ihre Stelle und zählt zur Summe.

Beide zählen nicht zur Angebotssumme, auch nicht für Gesamtrabatt und Zahlungsplan. Darüber steht „Optional“ bzw. „Alternative zu Pos. 1“, unter dem Betrag „nicht in der Angebotssumme“. Im Editor ist ihr Betrag gedämpft und kursiv, im PDF die ganze Zeile. Die Auswahl des Kunden nennt dieselben Nummern. Beim [Verschieben](rechnungen.md#positionen) wandert eine Hauptposition mit ihren Alternativen; nur sie hat einen Griff.

Auf dem festgeschriebenen Angebot hältst du unter **Auswahl des Kunden** fest, was er nimmt: optionale Positionen per Haken, je Hauptposition eine Variante. Die Auswahl gilt mit **Angenommen**, **Rechnung erstellen**, den Abschlägen und **Auswahl speichern**. Rechnung, Abschläge, Zahlungsplan, Auftragsbestätigung und Lieferschein übernehmen nur die gewählten Positionen, als normale Positionen; ohne Auswahl die Hauptpositionen. Sobald eine Rechnung zum Angebot festgeschrieben ist, ist die Auswahl fest (auch in der Datenbank); nach dem Storno dieser Rechnung lässt sie sich wieder ändern.

Nach der Auswahl des Kunden (Auftragsbestätigung, Lieferschein, Rechnung) tritt eine gewählte Alternative mit Überschrift und Zwischensumme an die Stelle ihrer Hauptposition. Fällt eine andere Position weg, geht ihre Überschrift an die nächste Position ihres Abschnitts und ihre Zwischensumme an die vorige ihres Blocks; bleibt dort keine, fallen sie mit weg.

### Zahlungsplan

Bei größeren Aufträgen legst du im Abschnitt **Zahlungsplan** fest, in welchen Teilen abgerechnet wird, z. B.:

| Nr. | Bezeichnung | Anteil | Fällig bei |
| --- | --- | --- | --- |
| 1 | Anzahlung | 30 % | Auftragserteilung |
| 2 | Abschlag | 40 % | Lieferung |
| 3 | Schlussrechnung | Rest | Abnahme |

- Je Zahlung ein **Prozentsatz** des Angebotsbetrags oder ein **fester Betrag**. Der Betrag gilt im Preismodus des Angebots, bei Bruttopreisen also brutto.
- Die letzte Zahlung ist immer der **Rest**; ihn rechnet die Schlussrechnung ab. Ein Plan hat höchstens 12 Zahlungen.
- Die **Fälligkeit** ist Text, etwa „Lieferung“; ein Datum schlägt Haben daraus nicht vor.
- Haben zeigt je Zahlung Netto und Brutto und prüft, dass der Plan den Angebotsbetrag nicht übersteigt.
- **Vorlage übernehmen** setzt einen Plan aus den [Vorlagen](einrichtung.md#vorlagen-für-den-zahlungsplan) ein, ab Werk 30/40/30 und 50/50.
- Der Plan steht im Angebots-PDF unter den Summen; mit **Zahlungsplan auch in der Auftragsbestätigung** auch dort.

**Mehrere Steuersätze:** Jede Zahlung teilt sich anteilig je Steuersatz auf. Ein Prozentsatz gilt für jeden Satz gleich, ein fester Betrag im Verhältnis der Nettobeträge je Satz; den Rundungsrest trägt der größte Satz. Bei einem Angebot über 7.000 € zu 19 % und 3.000 € zu 7 % ergeben 30 % also 2.100 € und 900 €, ein fester Abschlag von 2.000 € 1.400 € und 600 €.

### Anhänge

Mit einem Angebot gehen oft weitere Unterlagen mit: AGB, Widerrufsbelehrung, eine Leistungsbeschreibung oder eine auftragsspezifische Vereinbarung. Solche PDF-Dateien hängst du im Entwurf an das Angebot; beim Versand per E-Mail wählst du, welche mitgehen. Anhängen und Entfernen gehen genau wie [an einer Rechnung](rechnungen.md#zusätzliche-anhänge).

Was mit fast jedem Angebot mitgeht, etwa AGB oder Widerrufsbelehrung, hinterlegst du einmal als [Standardanhang](einrichtung.md#standardanhänge-für-angebote): Jedes neue Angebot hat diese Dateien dann schon beim ersten Speichern unter **Anhänge**, beim Senden sind sie vorausgewählt, und im Entwurf nimmst du heraus, was für dieses Angebot nicht passt. Sie hängen nur an Angeboten, die du danach neu anlegst: Ein schon bestehender Entwurf bekommt sie nicht; dort hängst du sie bei Bedarf selbst an.

Es gelten dieselben Regeln wie bei Rechnungen, mit höchstens zehn Dateien je Angebot. Hängt dieselbe Datei an mehreren Angeboten oder Rechnungen, liegt sie nur einmal im Belegverzeichnis.

Mit dem Festschreiben sind die Anhänge zusammen mit dem Angebot gesperrt: Die Datenbank lehnt Hinzufügen, Ändern und Entfernen ab. Auf der Seite des festgeschriebenen Angebots stehen sie weiter unter **Anhänge** zum Ansehen und Herunterladen. Das PDF des Angebots bleibt, wie es ist; die Anhänge gehen nur als eigene Dateien in der E-Mail mit. In die Rechnung aus dem Angebot gehen sie nicht über.

**Festschreiben** vergibt die Nummer und erzeugt das PDF:

- Angebote haben einen eigenen Nummernkreis: ab Werk `AN-2026-001`, `AN-2026-002` und so weiter, je Jahr neu oder auf Wunsch durchlaufend. Das Format lässt sich ändern, siehe [Nummernformat](einrichtung.md#nummernformat).
- Das PDF hat dasselbe Layout wie die Rechnung, mit Angebotsnummer, Gültigkeit und dem Satz „Dieses Angebot gilt bis zum …“ oder deinem eigenen aus den [Firmendaten](einrichtung.md#firmendaten).
- Ein E-Rechnungs-XML gibt es für Angebote nicht.

Gebucht wird nichts: Ein Angebot ist kein Geschäftsvorfall.

Ein festgeschriebenes Angebot ändert sich nicht mehr, so wie eine Rechnung. Für eine geänderte Fassung legt **Kopieren** einen neuen Entwurf an, mit Kunde, Ansprechpartner (solange aktiv), Einleitung, Positionen (samt Art, Text, Artikelnummer, Rabatt, Kennzeichen für § 35a EStG, Überschrift, Zwischensumme und ausgeblendetem Preis) und dem Haken zum Nummerieren nach Überschriften, Hinweis, Bestell-, Auftrags- und Lieferscheinnummer, abweichende Lieferanschrift, Umsatzsteuer, Preismodus, Sprache, Gesamtrabatt, Zahlungsplan und [Anhängen](#anhänge); im neuen Entwurf lassen sich die Anhänge wieder ändern. Datum und Gültigkeit sind dabei neu, die Dauer der Gültigkeit bleibt gleich; der Leistungszeitraum bleibt leer.

## Per E-Mail senden

**Angebot senden** schickt das PDF über deinen [E-Mail-Zugang](einrichtung-email.md):

- Empfänger, Betreff und Text sind vorbelegt und lassen sich ändern. Betreff und Text kommen aus der Vorlage Angebot (siehe [Vorlagen](rechnungen.md#per-e-mail-versenden)); gibt es mehrere, wählst du unter **Vorlage** eine andere.
- Hat das Angebot [Anhänge](#anhänge), stehen sie unter **Zusätzliche Anhänge mitsenden**, alle angehakt. Was nicht mitgehen soll, hakst du ab; sie kommen nach dem PDF des Angebots in die E-Mail.
- Auf Wunsch geht eine Blindkopie an dich.
- Jeder Versand steht beim Angebot mit Empfänger und den Dateinamen der tatsächlich versandten Anhänge, in der Liste markiert ✉ versendete Angebote.

Für Kunden mit Sprache Englisch sind Angebot und E-Mail englisch, siehe [Rechnungen auf Englisch](rechnungen.md#rechnungen-auf-englisch).

## Antwort und Rechnung

Auf der Seite des Angebots hältst du die Antwort des Kunden fest:

| Status | Bedeutung | Darunter in der Liste |
| --- | --- | --- |
| Entwurf | noch nicht festgeschrieben | – |
| Offen | festgeschrieben, Gültigkeit läuft | wie viele Tage es noch gilt |
| Abgelaufen | keine Antwort und „Gültig bis“ ist vorbei | seit wie vielen Tagen |
| Angenommen | als angenommen markiert; das Wort steht in Grün, weil die Rechnung ansteht | noch nicht abgerechnet |
| Abgelehnt | als abgelehnt markiert | – |
| Abgerechnet | aus dem Angebot ist eine Rechnung entstanden | Nummer der Rechnung, sobald sie festgeschrieben ist |

Bei eingeschaltetem **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung.md#bereiche-ausblenden) kannst du Angebote abrechnen. **Rechnung erstellen** legt einen Rechnungsentwurf an und markiert das Angebot als angenommen. Der Entwurf übernimmt:

- Kunde, Einleitung, Positionen mit ihrem Text, Leistungszeitraum und Umsatzsteuer aus dem Angebot,
- Bestell- und Lieferscheinnummer aus dem Angebot, als eigene Auftragsnummer (in der E-Rechnung BT-14) die des Angebots, sonst die Angebotsnummer,
- Datum heute,
- Zahlungsziel aus den Firmendaten, Skonto wie bei einer neuen Rechnung (vom Kunden, sonst aus den Firmendaten),
- E-Rechnungsformat des Kunden bzw. das Standardformat,
- den Hinweis „Gemäß unserem Angebot AN-2026-001 vom …“.

Vor dem Festschreiben passt du den Entwurf an, etwa die tatsächlich geleisteten Stunden. Die Rechnung zeigt das Angebot, aus dem sie stammt.

Jedes Angebot lässt sich nur einmal abrechnen. Löschst du den Rechnungsentwurf, kannst du das Angebot wieder abrechnen. Ein abgelehntes Angebot rechnet Haben nicht ab; mit **Antwort zurücknehmen** setzt du es wieder auf offen.

Eine Auftragsverwaltung oder ein eigenes Skript liest Angebote samt Antwort des Kunden, Rechnung und [PDF](api.md#pdf-festgeschriebener-rechnungen-und-angebote) über die [REST-API](api.md#angebote), angemeldet mit einem API-Token, das das Recht „Angebote und Entwürfe lesen“ (`angebote:lesen`) hat. Mit dem Recht „Angebote lesen, Entwürfe anlegen, ändern und löschen“ (`angebote:entwuerfe`) legt sie auch [Entwürfe](api.md#angebotsentwürfe) an, mit „Rechnungen lesen, Entwürfe anlegen, ändern und löschen“ (`rechnungen:entwuerfe`) aus einem festgeschriebenen Angebot einen [Rechnungsentwurf](api.md#rechnung-aus-einem-angebot). Festgeschrieben und versendet wird in Haben, ein bereits bezahlter Rechnungsentwurf einer freigegebenen Quelle auch über die API ([Festschreiben und versenden](api.md#festschreiben-und-versenden)).

### In Abschlägen abrechnen

Bei größeren Aufträgen rechnest du das Angebot in Teilen ab (siehe [Abschlags- und Schlussrechnung](rechnungen.md#abschlags--und-schlussrechnung)):

- **Mit Zahlungsplan** steht auf dem Angebot die Übersicht **Zahlungsplan**: je Zahlung Plan (netto und brutto), die Rechnung dazu mit Link und Betrag und der Status **Offen**, **Entwurf**, **Festgeschrieben** oder **Bezahlt**. **Abschlagsrechnung erstellen** legt zu einer Zahlung den Entwurf an, mit Kunde, Preismodus und Umsatzsteuer aus dem Angebot und je Steuersatz einer Position wie „2. Abschlag 40 % gemäß Angebot AN-2026-004 vom 01.10.2026“, den Betrag anteilig aus dem Auftrag nach der Auswahl des Kunden; mit gekennzeichneten Positionen je Steuersatz bis zu zwei, für Arbeits-, Maschinen- und Fahrtkosten und für Material ([§ 35a EStG](rechnungen.md#arbeits--maschinen--und-fahrtkosten--35a-estg)). Den Betrag kannst du im Entwurf noch ändern; die Übersicht zeigt dann Plan und Ist. Je Zahlung gibt es eine Abschlagsrechnung; nach ihrem Storno oder dem Löschen des Entwurfs wieder eine neue. Beim Rest steht **Schlussrechnung erstellen**. Darunter der Fortschritt: „Abgerechnet 7.000,00 € von 10.000,00 € (70 %), offen 3.000,00 €“, gerechnet aus den festgeschriebenen, nicht stornierten Rechnungen zum Angebot.
- **Ohne Zahlungsplan** legt **Abschlagsrechnung erstellen** einen Entwurf mit Rechnungsart „Abschlagsrechnung“ an, mit Kunde, Umsatzsteuer und Preismodus aus dem Angebot und einer Position „Abschlag gemäß Angebot AN-2026-004 vom …“ zu 0,00 €. Den Betrag trägst du selbst ein, z. B. 30 % der Angebotssumme; bis dahin steht unter der Position der Hinweis „Position zu 0,00 €“. Das Angebot gilt als angenommen, bleibt aber offen für weitere Abschläge.
- **Schlussrechnung erstellen** erscheint, sobald ein Abschlag festgeschrieben ist. Der Entwurf übernimmt alle Positionen des Angebots und zieht die festgeschriebenen Abschläge **dieses** Angebots ab, nicht die anderer Aufträge desselben Kunden. Erst die Schlussrechnung rechnet das Angebot ab.
- Unter **Rechnungen zu diesem Angebot** stehen alle Abschläge, die Schlussrechnung bzw. die Rechnung aus dem Angebot mit Datum, Betrag und Status, darunter wie viel schon in Abschlägen abgerechnet ist.

## Auftragsbestätigung und Lieferschein

Eine **festgeschriebene Auftragsbestätigung** hat eine eigene Nummer und ein gespeichertes PDF. Es entsteht keine Rechnung, keine Buchung und keine E-Mail.

- **Direkt:** unter **Verkauf › Auftragsbestätigungen** mit Kunde, Belegdatum und Positionen.
- **Aus einem Angebot:** bei einem angenommenen Angebot mit **Bestätigung festschreiben** unter **Antwort des Kunden**. Sie übernimmt die bestätigte Auswahl mit Preisen und Rabatten und die Lieferanschrift, auf Wunsch auch den Zahlungsplan; ihr Belegdatum liegt frühestens am Tag der Annahme. Zu einem Angebot kann es mehrere geben: Am Angebot stehen sie unter **Auftragsbestätigungen zu diesem Angebot**, und vor einer weiteren nennt der Dialog die vorhandenen.
- **Über die [REST-API](api.md#auftragsbestätigungen):** direkt oder aus einem Angebot.

Die Nummer hat die feste Form `AB-JJJJ-NNN`, etwa `AB-2026-001`: Das Jahr ist das Kalenderjahr des Belegdatums, der Zähler beginnt in jedem Jahr bei 001. Anders als bei Angeboten lassen sich Format und Zähler nicht einstellen.

Bei einem angenommenen Angebot steht unter **Antwort des Kunden** außerdem die **Auftragsbestätigung (PDF)** auf Abruf: dieselben Positionen, Preise und Rabatte wie im Angebot, nach der Auswahl des Kunden bei optionalen und alternativen Positionen, datiert auf den Tag der Annahme, mit Bezug auf das Angebot, Bestell-, Auftrags- und Lieferscheinnummer und der Auftragssumme; auf Wunsch mit dem Zahlungsplan, gerechnet auf die Auftragssumme, in der Sprache des Angebots. Sie entsteht bei jedem Abruf neu und bucht nichts; Firma und Kunde kommen aus dem aktuellen Stand der Einstellungen und des Kontakts (siehe [Pflichtangaben einer GmbH oder UG](rechnungen.md#pflichtangaben-einer-gmbh-oder-ug)), Bankverbindung, Steuernummer und Kundennummer bleiben wie im Angebot. Hat das Angebot keine Einleitung oder keinen Hinweis, nimmt sie dafür den aktuellen [Standard-Textbaustein](rechnungen.md#standard-je-belegart).

### Lieferscheine

Lieferscheine legst du an einer festgeschriebenen Auftragsbestätigung an, unter **Auftragsbestätigungen** auf ihrer Seite, beliebig viele, etwa für Teillieferungen. Am Angebot stehen seine Auftragsbestätigungen und deren Lieferscheine. Entwürfe legt auch eine Integration über die [REST-API](api.md#lieferscheine) an. Jeder Lieferschein ist ein eigener Beleg:

- **Entwurf:** Er übernimmt die Positionen der Auftragsbestätigung mit ihrer Nummer und der Menge, die noch offen ist, und als Hinweis den [Standard-Textbaustein](rechnungen.md#standard-je-belegart) des Lieferscheins. Datum, Lieferdatum, Lieferanschrift (ab Werk die der Bestätigung), Mengen, je Position einen Zusatztext wie Seriennummern (er steht in einer neuen Zeile unter dem Positionstext) und den Hinweis änderst du bis zum Festschreiben; eine Position mit Menge 0 steht nicht darauf. Nummeriert die Bestätigung nach Überschriften (2.1, 2.2), rechnet der Lieferschein die Nummern aus den Positionen, die auf ihm stehen; fehlt bei einer Teillieferung eine Position, können sie von denen der Bestätigung abweichen, und eine Überschrift an einer ausgelassenen Position fällt mit ihr weg. Lieferdatum ist das Ende des Leistungszeitraums der Bestätigung, bei nur einem Leistungsdatum dieser Tag, ohne Leistungsdatum der Tag des Anlegens.
- **Mehr als offen** geht, etwa ein Ersatzteil mehr. Der Entwurf zeigt dann einen Hinweis mit der Restmenge der Position, sperrt aber nichts.
- **Festschreiben** gibt ihm die nächste Nummer im [Nummernformat](einrichtung.md#nummernformat) aus **Einstellungen › Rechnungen**, ab Werk `LS-2026-001`; der Zähler beginnt jedes Jahr neu. Das PDF wird gespeichert und bleibt unverändert.
- Als **geliefert** zählt nur, was auf festgeschriebenen Lieferscheinen steht; Entwürfe zählen nicht. Ist zu einem Angebot ein Lieferschein festgeschrieben, lässt sich die Antwort „angenommen“ nicht mehr zurücknehmen.

Das PDF zeigt die Positionen mit Menge und Text zur Position, ohne Preise, die Lieferscheinnummer, den Bezug auf die Auftragsbestätigung, Bestell- und Auftragsnummer, die [Lieferanschrift](rechnungen.md#lieferanschrift) und ein Feld für die Empfangsbestätigung des Kunden. Der Kopf nennt den **Leistungszeitraum**, wenn die Leistung über mehrere Tage geht, sonst das Lieferdatum. Lieferscheine buchen nichts; festgeschriebene stehen im [Jahresarchiv](auswertungen.md#jahresexport) und in der [Schnellsuche](suche.md).

Einen Lieferschein ohne eigene Nummer gibt es auch zu jeder festgeschriebenen Rechnung, nicht zu Storno und Korrektur (Schaltfläche **Lieferschein** auf der Rechnung). Er entsteht bei jedem Abruf neu, mit dem Leistungsdatum der Rechnung als Lieferdatum, ohne Leistungsdatum mit dem Rechnungstag, und dem aktuellen Standard-Textbaustein als Hinweis.

## Aufbewahrung

Angebote sind Handelsbriefe (§ 257 HGB, § 147 AO) und werden sechs Jahre aufbewahrt.

- In der Datenbank sind sie nach dem Festschreiben gesperrt, mit Rabatten, Art der Positionen, Zahlungsplan und Anhängen. Ein Trigger lässt nur noch die Antwort des Kunden und den Verweis auf die Rechnung zu. Ab dem Festschreiben tragen sie samt Positionen, Anhängen und PDF ein [Siegel](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel); Antwort und Rechnung gehören nicht dazu. Die Auswahl des Kunden steht in einer eigenen Tabelle mit Änderungsprotokoll und ist fest, sobald eine Rechnung zum Angebot festgeschrieben ist.
- Im [Jahresarchiv](auswertungen.md#jahresexport) liegen sie unter `angebote/`: die PDFs plus `angebote.csv` mit Beträgen, Antwort, Rechnungsnummer und SHA-256, die Anhänge unter `angebote/anhaenge/` mit `anhaenge.csv`.
- Festgeschriebene Auftragsbestätigungen lassen sich weder ändern noch löschen; das Änderungsprotokoll hält ihr Anlegen mit dem SHA-256 des PDFs fest, ein Siegel tragen sie nicht.
