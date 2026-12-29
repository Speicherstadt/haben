---
title: "Papierkram: Abruf per API"
description: >-
  Belege, Kontakte und Bankumsätze per API aus Papierkram abrufen, Originaldateien und Zahlungen prüfen und
  den Bankabgleich fortsetzen.
---

# Abruf per API

Importiere die Belege eines Jahres nur über einen Weg, ZIP oder API: Haben führt beide unter eigener Herkunft, ein gemischter Import kann dieselben Belege zweimal zählen ([Umzug aus Papierkram](papierkram.md#umzug-aus-papierkram)).

1. Öffne in Haben **Einstellungen › Import**, wähle unter **Bisherige Buchhaltung** **Papierkram (API)** und klicke **Import starten**.
2. Gib die Subdomain und den API-Schlüssel deines Papierkram-Kontos ein. Bei `firma.papierkram.de` ist die Subdomain `firma`. Prüfe und speichere den Zugang. Haben liest die Daten aus Papierkram. [API-Hilfe von Papierkram](https://www.papierkram.de/hilfe/api/)
3. Wähle bei Bedarf **Belege ab Jahr** und starte den Abruf. Mit `2025` fragt Haben Rechnungen und Eingangsbelege ab dem 1. Januar 2025 einschließlich bei Papierkram an. Kontakte, Ansprechpartner, Angebote und Bankumsätze ruft Haben weiterhin für alle Jahre ab. Ohne Startjahr werden auch alle Rechnungen und Eingangsbelege abgerufen.
4. Ergänze die Buchungs- und Steuerexporte sowie die Kontoauszüge und vergleiche die Daten je Jahr mit Papierkram.

Nutze für ältere Geschäftsjahre je eine [Jahres-ZIP](papierkram-zip.md#jahres-export), wenn du deren Belege noch nicht per API archiviert hast. Das ZIP enthält auch die offenen Posten dieser Jahre.

Das Startjahr gilt nur für neue Abrufe. Bereits per API archivierte Belege bleiben im Abgleich enthalten und können sich mit danach übernommenen ZIP-Belegen überschneiden.

Der Fortschritt zeigt das API-Restkontingent aus der ersten Antwort, sofern Papierkram den Wert meldet. Bricht der Abruf wegen des Kontingents ab, zeigt Haben den Wert aus der Antwort beim Abbruch, sofern vorhanden.

Starte den Abruf erneut, sobald wieder Kontingent verfügbar ist. Das Startjahr bleibt vorausgewählt und Haben erkennt bereits archivierte Einträge wieder.

Kontakte findest du unter **Kontakte**, Ausgangsrechnungen und Eingangsbelege im **Archiv**, Angebote unter **Auftragsdokumente**. Die Bankumsätze des Altbestands liegen im Jahresarchiv unter `lexoffice/bankumsaetze.csv`. Tage, für die Haben das Konto bereits selbst führt, stehen im Bankteil des Jahresarchivs.

Öffne unter **Archiv › Belege** einen Papierkram-Ausgabebeleg. Unter **Positionen aus Papierkram** siehst du die Bezeichnung, die Quellkategorie, den Steuersatz und den Bruttobetrag je Position, soweit sie vorliegen.

## Originaldateien und Zahlungen prüfen

Lade in Papierkram unter **Einstellungen › Export** die Jahres-ZIP herunter und prüfe fehlende Originaldateien und Anhänge daran. Haben übernimmt aus dem API-Abruf keine laufenden offenen Posten. Wenn du sie übernimmst, braucht jede Zahlung einen Nachweis mit Datum, Betrag und Bezug zum Beleg.

Prüfe dafür die Zahlungsbuchungen im Bank- oder Kassenkontenblatt. Fasst das Kontenblatt mehrere Zahlungen zusammen, prüfe die einzelnen Zahlungen anhand der Originalunterlagen. [Datenexport aus Papierkram](https://www.papierkram.de/hilfe/datenexport/) · [Kontenblätter aus Papierkram exportieren](https://www.papierkram.de/hilfe/summen-und-saldenliste/#kontenblatter-exportieren)

Wenn ein Abruf fehlgeschlagen ist oder Originalanhänge zu prüfen sind, öffne den Papierkram-Beleg unter **Archiv › Belege**. Entpacke die Jahres-ZIP und wähle unter **Dateistand** die passende **Originaldatei**.

Mit **Dateistand speichern** ergänzt du jeweils eine Datei bis 20 MB. Der automatische PDF-Abruf hat dieselbe Grenze. Sichere größere Originaldateien aus der Jahres-ZIP in deinem eigenen Archiv.

Für den Abschluss braucht eine Ausgangsrechnung ihr Original-PDF. Bei einem Eingangsbeleg genügt als Original auch ein Bild oder eine lesbare E-Rechnungs-XML.

Markiere **Alle Originaldateien mit Papierkram abgeglichen** nach der Sichtprüfung und speichere den Dateistand. Bereits vorhandene Dateien musst du dabei nicht erneut hochladen. Der Dateiverlauf hält die Bestätigung mit Namen und Zeitpunkt fest.

## Laufender Bankabgleich

Im **Abgleich je Jahr** siehst du die archivierten Bewegungen pro Quellkonto und Währung. Vergleiche Anzahl, Zuflüsse und Abflüsse mit deinen Unterlagen. Die Summen sind Bewegungen im Archiv und kein Kontostand oder Vollständigkeitsnachweis.

Für den laufenden Abgleich wählst du in Haben unter **Bank** das entsprechende Konto und importierst einen Originalauszug der Bank, möglichst CAMT.053. Prüfe, dass der Zeitraum zusammenhängend ist und sich mit bereits importierten Auszügen nicht überschneidet.

Vor dem ersten automatischen Abruf wählst du unter **Umsätze abrufen ab** den Tag nach dem letzten Tag, den der importierte Auszug abdeckt. [Bankimport in Haben](bank-import.md#so-gehst-du-vor) · [Beginn des Bankabrufs](bank-abruf.md)

Stelle Papierkram erst ab, wenn du die Originale, den Bankbestand und die weitere Bearbeitung der offenen Posten geprüft hast.
