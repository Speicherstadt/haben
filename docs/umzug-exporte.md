---
title: "Exporte und DATEV-Buchungsstapel ablegen"
description: >-
  Schritt 4 beim Umzug: DATEV-Stapel, Export für die Betriebsprüfung, ELSTER-Protokolle und Kontoauszüge
  unveränderlich ins Archiv legen.
---

# Exporte ablegen

## Schritt 4: Exporte ablegen

Was die API nicht liefert, lädst du als Datei hoch: Art, Geschäftsjahr (beim DATEV-Stapel optional) und eine oder mehrere Dateien wählen (bis zu 50 auf einmal, je höchstens 100 MB), dann **Ins Archiv legen**.

Haben übernimmt einen Upload ganz oder gar nicht und nennt bei einer Ablehnung den Grund; lade ihn dann ohne diese Datei noch einmal hoch.

| Art | Was | Was Haben damit macht |
| --- | --- | --- |
| DATEV-Buchungsstapel | je Geschäftsjahr die CSV mit den Buchungen, von der Kanzlei auch als ZIP | Ablegen und zeilenweise einlesen |
| IDEA-Export | Export für die Betriebsprüfung (GoBD) | Ablegen |
| ELSTER-Protokoll | Übertragungsprotokolle der Voranmeldungen | Ablegen |
| Kontoauszug | von der Bank, als PDF | Ablegen |
| Sonstiges | alles andere, was du aufheben willst | Ablegen |

Jede Datei bleibt byte-genau erhalten, Haben erkennt sie an ihrem SHA-256. Dieselbe Datei zweimal lehnt Haben ab.

> [!IMPORTANT]
> Bei IDEA-Export, ELSTER-Protokollen und Kontoauszügen ist das **Geschäftsjahr** Pflicht; danach richten sich Abgleich und Jahresexport.

### DATEV-Buchungsstapel

Haben erkennt einen Buchungsstapel am Inhalt: DATEV-Format EXTF (oder DTVF), Formatkategorie 21. Andere DATEV-Exporte legt es als **Sonstiges** ab und sagt es dir; Debitoren/Kreditoren übernimmst du über den [CSV-Import der Kontakte](csv-import-datev.md#kontakte-aus-datev).

- **Spalten:** Haben sucht sie über ihren Namen, auch die vereinfachten aus Lexware Office. Pflicht sind Umsatz, Soll/Haben-Kennzeichen, Konto, Gegenkonto und Belegdatum.
- **Geschäftsjahr:** Lässt du es leer, nimmt Haben das Jahr aus der Kopfzeile.
- **Fehler** wie ein negativer Umsatz, ein fehlendes Konto oder ein unmögliches Datum lehnen die ganze Datei ab, mit Zeilennummer.
- **Ein Zeitraum nur einmal:** Liegt eine schon eingelesene Buchung im Zeitraum des neuen Stapels, lehnt Haben ihn ab. Herausnehmen lässt sich ein Stapel nicht.
- **Ein Jahr aus der Kanzlei:** DATEV liefert ein Jahr als viele Stapel, die sich überschneiden. Lade sie in einem Upload hoch. Steht dieselbe Buchung in zwei Stapeln, lehnt Haben ab, außer der Upload enthält ihren Storno per Generalumkehr.
- **ZIP aus DATEV:** Haben packt sie aus und legt jeden Stapel mit dem Jahr aus seiner Kopfzeile ab. Jede andere ZIP liegt unverändert im Archiv.

Unter **DATEV-Buchungen** siehst du die Zeilen je Jahr, durchsuchbar nach Text, Belegfeld und Konto, mit den Filtern „Nur ohne passenden Beleg“ und „Aufladung ohne Bezug“ (Aufladungen eines Guthabens ohne Belegnummer, [Bank](bank-ueberzahlung.md#aufladung-eines-guthabens)).

Ein Belegfeld ohne Ziffer gilt nicht als Belegnummer. Wo eine Steuerautomatik greift, sind die Beträge brutto. Ein [KI-Assistent](ki-assistenten-aufgaben.md#voranmeldungen-aus-lexware-office-vergleichen) liest Salden und Buchungen ebenfalls.

## Unveränderlich archiviert

Abgerufene Belege, ihre Dateien, archivierte Exporte und DATEV-Buchungen kann niemand mehr ändern oder löschen ([Architektur](architektur-sicherheit.md)). Jede abgelegte Datei und jeder Abruf stehen im Änderungsprotokoll.

Unter **Belege** findest du den Altbestand je Jahr, filterbar nach Einnahmen und Ausgaben, nach Nummer, Kontakt oder Notiz, ab drei Zeichen nach dem [Text im PDF](suche.md#was-sie-findet) und mit dem Filter „ohne Datei“.

Unter **Originaldateien** liegen die hochgeladenen Exporte. Archivierte Belege stehen auch auf der [Kontaktseite](kontakte-rechnungen.md#rechnungen-und-belege-am-kontakt).

Im [Jahresexport](exporte-jahresarchiv.md#jahresexport) steht der Altbestand jedes Jahres unter `lexoffice/`, gleich aus welchem Programm: Belege mit Dateien, `belege.csv` mit der Spalte „Quelle“, `datev-buchungen.csv` und die Originalexporte unter `originale/`. Angebote und andere Auftragsdokumente liegen unter `sevdesk/`, `fastbill/` bzw. `moco/`, die aus Lexware Office unter `lexoffice/auftraege/`, jeweils mit `auftraege.csv` daneben.

Weiter mit [Schritt 5: Abgleich je Jahr](umzug-abgleich.md).
