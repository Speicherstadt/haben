---
title: "Aufbewahren, prüfen und Betriebsprüfung"
description: >-
  Wie lange du Unterlagen aufbewahrst, wie du Prüfsummen und Änderungsprotokoll prüfst und was die
  Betriebsprüfung mit dem Archiv anfängt.
---

# Aufbewahrung

Der Text in `LIESMICH.txt` fasst die Fristen nach § 147 AO und den GoBD so zusammen:

- Bücher und Aufzeichnungen: 10 Jahre
- Buchungsbelege: 8 Jahre (seit 2025)
- Handels- und Geschäftsbriefe: 6 Jahre

Die Frist beginnt mit dem Ende des Kalenderjahrs. Am einfachsten bewahrst du das ganze Archiv 10 Jahre auf, für 2025 also bis mindestens 31.12.2035, unverändert und lesbar, zum Beispiel zusätzlich zum Backup auf einem zweiten Datenträger.

Elektronisch empfangene Rechnungen (E-Rechnungen) musst du elektronisch aufbewahren; ein Ausdruck reicht nicht.

> [!IMPORTANT]
> Die Fristen haben sich zuletzt geändert und können für dich abweichen. Kläre mit deiner Steuerberatung, wie lange du was aufbewahren musst, bevor du alte Daten löschst.

Das Jahresarchiv ersetzt kein Backup der Datenbank und der Belegdateien (siehe [Backup und Updates](installation-backup.md)).

## Prüfsummen prüfen

`pruefsummen.sha256` hat das Format von `sha256sum`. Nach dem Entpacken im Archivordner:

```sh
sha256sum -c pruefsummen.sha256           # Linux
shasum -a 256 -c pruefsummen.sha256       # macOS
```

Unter Windows berechnest du den Hash einzelner Dateien in PowerShell mit `Get-FileHash -Algorithm SHA256 <Datei>` und vergleichst ihn mit der Zeile in `pruefsummen.sha256`.

Zusätzlich stehen in `rechnungen.csv` und `belege.csv` die SHA-256-Werte, die Haben beim Festschreiben bzw. Hochladen berechnet hat. Sie müssen zu den Dateien im Archiv passen; so siehst du, dass sich seitdem nichts verändert hat.

## Änderungsprotokoll prüfen

Unter **Einstellungen › Prüfung und Betrieb › Änderungsprotokoll prüfen** rechnet „Kette prüfen“ die Hash-Kette des Audit-Logs und die Siegel aller festgeschriebenen Datensätze nach.

Sie zeigt die Prüfsumme der Trigger und Funktionen zum Vergleich mit den Versionshinweisen und gleicht das Journal mit Umsatzsteuer und EÜR ab ([Abgleich](buchhaltung-abgleich.md)).

In das Feld darunter fügst du einen aufbewahrten Prüfwert ein, etwa aus `protokoll/pruefwert.txt` oder aus der wöchentlichen Mail, und vergleichst ihn mit dem Protokoll. Was die Prüfung erkennt und was nicht, steht unter [Manipulationserkennung: Hash-Kette und Siegel](buchhaltung-siegel.md).

Die Karte **Version** daneben zeigt die installierte und die neueste stabile Version und unter **Eingesetzte Versionen** den Verlauf der Haben- und PostgreSQL-Versionen. Abschalten lässt sich die Abfrage mit `HABEN_UPDATE_CHECK` ([Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen)).

## index.xml für die Prüfsoftware

Bei einer Außenprüfung kann die Finanzverwaltung die Daten auf einem Datenträger verlangen (Datenüberlassung, Z3, § 147 Abs. 6 AO).

Prüfsoftware wie IDEA liest sie ohne Handarbeit ein, wenn eine Beschreibungsdatei `index.xml` nach dem Beschreibungsstandard der Finanzverwaltung (GDPdU, Version 1.6 von 2019) dabeiliegt.

Das Jahresarchiv enthält sie für jede CSV-Datei, die Haben selbst erzeugt, mit Zeichensatz, Trennzeichen und jeder Spalte; pro Jahr eine eigene.

> [!IMPORTANT]
> Die `index.xml` verweist auf die Datei `gdpdu-01-03-2019.dtd`, legt sie aber **nicht** bei: Die DTD darf nicht verändert werden, und Haben hat keine Originalfassung.
>
> Sie gehört mit der `index.xml` zusammen auf den Datenträger.

Die Prüfsoftware bringt sie meist mit; sonst gibt CaseWare Germany sie kostenlos heraus (Beschreibungsstandard, [Haufe](https://www.haufe.de/id/norm/grundsaetze-zur-ordnungsmaessigen-fuehrung-und-aufbewahrung-1-beschreibungsstandard-fuer-die-datenueberlassung-HI16888200.html)).

> [!WARNING]
> **Ungeprüft:** Ob IDEA oder eine andere Prüfsoftware die `index.xml` annimmt, hat niemand ausprobiert.
>
> Offen ist auch, ob sie das Byte Order Mark am Anfang der CSV-Dateien, leere Zahl- und Datumsfelder und negative Beträge mit Minus verträgt. Beziehungen zwischen Tabellen beschreibt die Datei nicht.
