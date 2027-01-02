---
title: "CSV-Import: Anlagen mit Restbuchwert übernehmen"
description: >-
  Anlagen aus der bisherigen Buchhaltung per CSV übernehmen: Spalten, Prüfungen, was der Import nicht bucht
  und was er ablehnt.
---

# Anlagen

So läuft der Import mit Vorschau und Dubletten: [CSV-Import](csv-import.md#so-gehst-du-vor).

Der Import ist eine [Übernahme aus der bisherigen Buchhaltung](anlagen-uebernehmen.md#übernahme-aus-einer-anderen-buchhaltung) für viele Anlagen auf einmal, mit denselben Regeln wie **Anlage übernehmen**.

Den **ersten Tag in Haben** wählst du für die ganze Datei: einen Monatsersten, in der Regel den 01.01. des ersten Jahres, das du in Haben buchst.

| Feld | Spaltennamen, die Haben vorschlägt | Prüfung |
| --- | --- | --- |
| Bezeichnung | Bezeichnung, Anlagegut, Wirtschaftsgut | Pflicht |
| Art | Art, Anlagenart, Kategorie | Fahrzeug (auch Pkw, Lkw), Computer (auch Hardware, Software, Laptop), Büromöbel, Sonstige Transportmittel (auch Anhänger, Lastenrad; ein Transporter ist ein Fahrzeug), Schutzrecht (auch Marke, Patent), Sonstiges. Leer ist Sonstiges |
| Abschreibung | Abschreibung, AfA-Art, AfA-Methode | linear, degressiv, Elektro (§ 7 Abs. 2a EStG, nur Fahrzeuge, nicht in GmbH und UG), GWG, Sammelposten oder digital (Computer mit einem Jahr). Leer: der Vorschlag zur Art ([Art und Abschreibung](anlagen-abschreibung.md#art-und-abschreibung)) |
| Anschaffungsdatum | Anschaffungsdatum, Kaufdatum, Zugangsdatum | Pflicht, vor dem ersten Tag in Haben |
| Anschaffungskosten | Anschaffungskosten, AK, AHK | Pflicht; Anschaffungskosten aus der bisherigen Buchhaltung ohne damals abziehbare und einschließlich damals nicht abziehbarer Vorsteuer ([§ 9b Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__9b.html)) |
| Nutzungsdauer | Nutzungsdauer (Jahre), Nutzungsdauer (Monate) | Bei linearer und degressiver AfA Pflicht; in Jahren auch als Bruchteil, solange ganze Monate herauskommen (`2,5` = 30 Monate) |
| Degressiver Satz | Degressiver Satz, AfA-Satz | In Prozent (`25`, `23,07`); leer: der Höchstsatz ([Degressive AfA](anlagen-degressiv.md#degressive-afa)) |
| Restbuchwert zum Vortag | Restbuchwert, Buchwert | Buchwert am Tag davor, beim 01.01. der 31.12. des Vorjahres |
| Bisherige AfA | bisherige AfA, kumulierte AfA | Statt des Restbuchwerts: Anschaffungskosten minus bisherige AfA. Stehen beide da, müssen sie zusammenpassen |
| Notiz | Notiz, Bemerkung, Inventarnummer | |

Bei der Dublettenprüfung vergleicht Haben Bezeichnung, Anschaffungsdatum und Anschaffungskosten. Ist die Notiz oder Inventarnummer in der Importzeile ausgefüllt, muss sie ebenfalls übereinstimmen. So kannst du baugleiche Anlagen mit unterschiedlichen Inventarnummern einzeln übernehmen.

Steht dieselbe Anlage mit und ohne Inventarnummer oder Notiz in einer Datei, zählt die Zeile ohne diese Angabe als Dublette. Die Zeilen mit verschiedenen Inventarnummern bleiben einzeln sichtbar.

## Was der Import bucht: nichts

Die Übernahme erzeugt keine Buchung. Wie bei einer von Hand übernommenen Anlage bucht Haben die Eröffnung (Anlagekonto an Saldenvortrag zum ersten Tag in Haben) erst mit der ersten **AfA … buchen**.

Bis dahin lässt sich jede übernommene Anlage auf ihrer Seite ändern oder löschen; ein Fehler in der Datei ist also ohne Storno zu beheben. Die AfA ab dem ersten Tag in Haben steht sofort in der EÜR.

## Was der Import ablehnt

Diese Fälle lehnt der Import ab, weil Haben sonst im Jahr des ersten Tages in Haben abschriebe, was in frühere Jahre gehört, ein schon gebuchtes Jahr änderte, der Tag den Monat doppelt zählte oder das Jahr vertippt ist:

| Fall | Warum |
| --- | --- |
| Erster Tag in Haben kein Monatserster | Der Import sperrt die ganze Datei: Haben schreibt ab dem Monat des ersten Tages ab, nimm den Monatsersten. |
| Erster Tag in Haben nach dem 31.12.2100 | Ein vertipptes Jahr; der Import sperrt die ganze Datei. |
| Anschaffung am oder nach dem ersten Tag in Haben | Das ist ein Zugang, keine Übernahme. Buche den Beleg mit der Kategorie **Anlagegut**; dann stimmen Vorsteuer und Anlagekonto ([Anschaffung per Beleg](anlagen-beleg.md#anschaffung-per-beleg)). |
| GWG oder Computer mit einem Jahr aus einem Vorjahr mit Restbuchwert über 0 | Beide sind im Anschaffungsjahr voll abgeschrieben. |
| Linear mit abgelaufener Nutzungsdauer und Restbuchwert über 0, Sammelposten nach fünf Jahren mit Restbuchwert | Der Rest müsste schon abgeschrieben sein. |
| Restbuchwert unter 0 oder über den Anschaffungskosten, Sammelposten oder GWG außerhalb der Grenzen | Wie im Formular ([Art und Abschreibung](anlagen-abschreibung.md#art-und-abschreibung)). |
| Degressive oder Elektro-AfA mit einem Restbuchwert, der nicht zum Plan passt, mit einem ersten Tag in Haben nicht am 01.01. oder außerhalb der Zeiträume | Haben kann nicht nachrechnen, wie die bisherige Buchhaltung abgeschrieben hat, und nennt den rechnerischen Wert. Übernimm die Anlage dann linear mit Restbuchwert; das ist der Wechsel zur linearen AfA nach § 7 Abs. 3 EStG ([Übernahme](anlagen-uebernehmen.md#übernahme-aus-einer-anderen-buchhaltung)). |
| Erster Tag in Haben in einem Jahr, für das schon AfA gebucht ist, oder in einem abgeschlossenen Jahr | Der Import sperrt dann die ganze Datei: Er änderte die AfA eines Jahres, dessen EÜR, Bilanz oder Voranmeldungen womöglich schon abgegeben sind. Nachträge für frühere Jahre klärst du mit der Steuerberatung. |

Privatnutzung und Abgang übernimmt der Import nicht. Beides trägst du danach auf der Seite der Anlage ein ([Firmenwagen](anlagen-firmenwagen.md#private-nutzung-von-firmenwagen), [Fahrrad](anlagen-fahrrad.md#private-nutzung-von-fahrrädern-und-e-bikes), [Abgang](anlagen-abgang.md#abgang)).
