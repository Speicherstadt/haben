---
title: "Jahresarchiv als ZIP herunterladen"
description: >-
  Alles, was Haben zu einem Jahr gespeichert hat, in einer ZIP-Datei: wann du es lädst und was mit fehlenden
  Dateien passiert.
---

# Jahresexport

Unter **Einstellungen › Export › Jahresarchiv** wählst du ein Jahr und lädst mit „ZIP herunterladen“ alles herunter, was Haben zu diesem Jahr gespeichert hat. Die Datei heißt `Haben-<Jahr>-<Datum>.zip`.

## Wann du es lädst

Ein guter Zeitpunkt ist, wenn das Jahr abgeschlossen ist: alle Umsätze zugeordnet, alle Belege gebucht, die Dezember-Voranmeldung abgegeben. Du kannst den Export jederzeit wiederholen; spätere Änderungen, etwa eine berichtigte Voranmeldung, stehen dann im neuen ZIP.

Wer Haben selbst betreibt, schreibt mit [`haben export`](installation-fuer-andere.md#alle-jahre-exportieren) alle Jahre auf einmal in einen Ordner.

## Welche Jahre zur Auswahl stehen

Zur Auswahl steht jedes Jahr von 2000 bis 2100, in dessen Archiv etwas steht, auch wenn es nur ein festgeschriebenes Angebot, eine übernommene Mahnung oder ein Eintrag im Änderungsprotokoll ist.

Anlagen und geleaste Fahrzeuge zählen bis zum laufenden Jahr, solange sie im Archiv eine Zeile haben, auch ohne gebuchte Abschreibung. Das laufende und das vorige Jahr sind immer dabei.

## Nach welchem Datum

Zugeordnet wird nach Datum: Rechnungen zählen nach Rechnungsdatum, Belege nach Belegdatum (ohne Datum nach Tag des Hochladens), Buchungen nach Buchungsdatum, Bankumsätze nach Buchungstag, Voranmeldungen nach Zeitraum, das Protokoll nach Zeitpunkt der Änderung.

Die Stammdaten sind nicht nach Jahr gefiltert, sondern der Stand beim Export; nur die Bestätigungen beim BZSt zählen nach dem Zeitpunkt der Anfrage.

Was im Einzelnen drinliegt, steht unter [Inhalt des Jahresarchivs](exporte-inhalt.md).

## Originale und fehlende Dateien

PDF-, XML- und Bilddateien sind byte-genau die gespeicherten Originale. Ausgenommen sind `kasse/kassenbuch.pdf`, `kasse/zaehlprotokolle.pdf` und die PDFs unter `belege/bewirtung/`, die Haben bei jedem Export neu erstellt. Das XML unter `rechnungen/` ist der gespeicherte Text in UTF-8; nennt sein Kopf bei einer [aus einem Fremdsystem übernommenen Rechnung](rechnungen-fremdsystem.md) eine andere Kodierung, gilt das Original im PDF daneben.

- **Belegdatei fehlt** im Speicher oder ihr Inhalt passt nicht mehr zum Hash: Der Export bricht nicht ab. Die Zeile in `belege.csv` trägt dann „FEHLT“, und `FEHLER.txt` nennt den Beleg.
- **Datei zu einer Kassenzeile fehlt:** Das nennt nur `FEHLER.txt`.
- **PDF eines Dokuments fehlt** oder passt nicht zum Hash (Rechnung, Angebot, Auftragsbestätigung oder Lieferschein): Die Spalte „Datei PDF“ in `rechnungen.csv`, `angebote.csv`, `auftragsbestaetigungen.csv` bzw. `lieferscheine.csv` bleibt leer, und `FEHLER.txt` nennt das Dokument.

## Kostenstellen und Betriebe

Die Kennungen aus `journal.csv` und `pauschalen.csv` schlägst du in `stammdaten/kostenstellen.csv` nach. Die KOST1 einer Anlage nennt das Anlagenverzeichnis (bei Quelle „Anlage“ ist die Quell-ID im Journal dort die ID), die Einkunftsart der Betriebe `stammdaten/firma.json`.

Bei [mehreren Betrieben](buchhaltung-betriebe-steuer.md#eür-je-betrieb) nennt in `stammdaten/kostenstellen.csv` die Zeile ohne Kennung den Betrieb für Buchungen ohne KOST1; zu ihm gehören auch Buchungen mit einer KOST1 ohne Betrieb.

Welche Zeilen die EÜR anders zuordnet, steht vollständig im Liesmich des Archivs, die Regeln dazu auch unter [Mehrere Betriebe](buchhaltung-betriebe-steuer.md#eür-je-betrieb).

## Keine Geheimnisse im Export

Das ELSTER-Zertifikat und der Lexware-API-Schlüssel sind nie im Archiv. Im Änderungsprotokoll fehlen die verschlüsselten Inhalte, vom Zertifikat stehen nur Dateiname, Ablaufdatum, Status und Hochladezeitpunkt drin.

> [!WARNING]
> Firmendaten, Kontakte und Bankverbindungen sind im Archiv enthalten. Behandle das ZIP wie deine Buchhaltung selbst.
