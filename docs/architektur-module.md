---
title: "Architektur: Module im Server"
description: >-
  Wie die Fachbereiche von Haben im Server in Module geschnitten sind, was jedes Modul tut und welche Regeln
  zwischen ihnen gelten.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Module im Server

Die Dienste liegen in `apps/web/src/server/modules/`, ein Ordner je Fachbereich. Ein Modul besitzt seine Tabellen und bietet nach außen nur an, was in seiner `index.ts` steht. Die Tabelle folgt der Schichtung von unten nach oben (`scripts/modulgrenzen/schichten.ts`): Ein Modul importiert nur Module, die vor ihm stehen.

| Modul | Aufgabe |
| --- | --- |
| `zugang` | Zugänge anderer Personen: Einladungen, Links für ein neues Passwort, Konten mit Rolle sperren und entfernen; dazu die Karten der Übersicht je Benutzer |
| `eigene-seiten` | Eigene Menüeinträge, die eine Seite außerhalb von Haben zeigen, mit Prüfung der Adresse |
| `abrufprotokoll` | Verlauf der Abrufe von Banken und Zahlungsdienstleistern, Stores, Marktplätzen und Wechselkursen: je Lauf eine Zeile, nur anhängbar (#2874) |
| `tags` | Tags anlegen, umbenennen, zusammenführen und löschen, ihre Zuordnung an Kontakten, der Filter danach und die Übernahme aus einem Umzug (#2377) |
| `unterlagen` | Unterlagen wie Vertrag oder Tilgungsplan ablegen, ändern und löschen, gemeinsam für Kontakte (`stammdaten`) und Darlehen (`bank`) |
| `stammdaten` | Firmendaten mit Versteuerung und Kleinunternehmer je Jahr, Kontakte, Artikel, Einheiten, SEPA-Mandate, Bestätigung von USt-IdNrn. beim BZSt |
| `eigene-konten` | Eigene Sachkonten, die wie ihre Elternkategorie zählen (#270) |
| `kostenstellen` | Eigene Kostenstellen für KOST1 und KOST2 (#313) |
| `elster` | Zugang, Zertifikat und PIN, Sendesperre und Protokoll jeder Übermittlung (ELSTER-Gateway, siehe [ELSTER-Gateway](architektur-elster.md#elster-gateway)) |
| `betrieb` | Stand für Betreiber: Version, ERiC, Backup, Speicherplatz, Verlauf der Versionen, die Prüfung des Dateispeichers vor dem Start und die Befehle `haben eric pruefen`, `haben dateien-aufraeumen` und `haben dateien-umstellen` im Image; schreibt keine Tabellen |
| `mail` | Versand über SMTP oder Microsoft Graph mit Protokoll, Vorlagen und Signatur |
| `buchhaltung` | Hauptbuch (`ledger`, einziger Schreiber des Journals), Gegenbuchungen, Anlagenverzeichnis und AfA, Pauschalen, manuelle Buchungen und Eröffnungen |
| `fahrtenbuch` | Fahrzeuge, Fahrten und Kilometerstände, betrieblicher Anteil, Privatanteil mit den tatsächlichen Kosten, Export als CSV und PDF |
| `textebene` | PDF-Text für die Suche in Belegen, Fremdrechnungen und dem Umzugsarchiv auslesen und nachtragen, OCR-Text aus dem API-Upload speichern |
| `rechnungen` | Rechnungen, Angebote, Auftragsbestätigungen, Lieferscheine, Mahnungen, Anhänge, Nummernkreise, E-Rechnung und Versand; dazu lesend der Zahlungsstand einer Rechnung |
| `ablage` | Festgeschriebene Rechnungen und auf Wunsch Eingangsdokumente an ein Dokumentenarchiv übertragen |
| `leistungen` | Abrechenbare Zeiteinträge je Kunde und ihre Abrechnung als Rechnung |
| `weiterberechnung` | Teile gebuchter Belege, die Kunden weiterberechnet werden, ihre Grenze aus dem Journal und ihre Abrechnung als Rechnung; bucht nichts |
| `vollstaendigkeit` | Was in einem Zeitraum offen ist (Bankumsätze, neue Belege, Entwürfe, fällige Vorlagen, Stand der Konten), nur lesend, für Vorprüfung und BWA |
| `umsatzsteuer` | Voranmeldung, Dauerfrist, Zusammenfassende Meldung: Kennzahlen aus dem Journal, Hinweise zum Zeitraum, Senden und Vermerken |
| `lohn` | Mitarbeiter, Lohnabrechnung, Lohnkonto, Lohnsteuer-Anmeldung und -Bescheinigung |
| `jahresabschluss` | Bilanz, GuV, Abschlusskontrollen und Jahressperre; setzt `buchhaltung` und `lohn` zusammen |
| `bank` | Bankkonten, Kontoauszüge und Abruf, Zuordnung von Umsätzen, Kassenbuch, Steuerzahlungen, Darlehen, SEPA-Dateien |
| `belege` | Eingangsbelege mit Positionen, Auslesen per KI, Buchen und Storno, Dauerbelege, Eingang per Mail (IMAP oder Microsoft Graph) |
| `sv-meldungen` | Ausfüllliste für das SV-Meldeportal und Vermerke „im Portal abgegeben“ |
| `auswertungen` | EÜR, BWA, offene Posten, DATEV-Export, [Abgleich im Journal](buchhaltung-abgleich.md), Prüfung von Kette, Siegeln, Sperren und Dateien (`integrity`, `file-integrity`) samt Prüfwert-Mail, Sperren der Firmendaten, Kleinunternehmergrenze |
| `koerperschaft` | GmbH und UG: Angaben je Jahr, Körperschaft- und Gewerbesteuer, Steuerrückstellungen; für alle Bilanzierenden der Jahresabschluss, der fehlende AfA mitbucht |
| `ausschuettung` | Gewinnverwendung, Kapitalertragsteuer-Anmeldung, Steuerbescheinigung |
| `jahreserklaerung` | Umsatzsteuererklärung, Anlage EÜR, Gewinn für die Einkommensteuer, Erklärungen und E-Bilanz für GmbH und UG, Hinterlegung, Werte für Mein ELSTER |
| `umstellung` | Prüfung beim Update auf das Journal als einzige Quelle (#1116) |
| `finanzamt` | Postfach und Bescheide, Fristen und Erinnerungen |
| `instanzstatus` | Der Befehl `haben status`: Stand aus `betrieb`, mit `--json` dazu die Anzahl überfälliger Rechnungen und die nächste Frist für das [Firmenportal](installation-firmenportal.md#überfällige-rechnungen-und-nächste-frist) (#4220), nur lesend |
| `liquiditaet` | Liquiditätsvorschau (#1381), je Quelle ein Adapter, und Steuer-Rücklage (#1629); schreibt nur Planposten (#2760) und die wöchentliche Momentaufnahme |
| `verfahrensdoku` | Angaben zum Betrieb und die [Verfahrensdokumentation](verfahrensdokumentation.md) aus dem Stand der Instanz |
| `archiv` | Jahresarchiv mit `index.xml` als Download oder für alle Jahre mit [`haben export`](installation-fuer-andere.md#alle-jahre-exportieren), gefilterte Rechnungs- und Beleglisten als ZIP, Umzüge mit gemeinsamem Kern (`umzug-*`) und Originalbelegen (`legacy-store`), DATEV-Eröffnung und -Abschluss |
| `datenimport` | CSV-Import und der geprüfte Belegimport per Betreiber-CLI ([Belegimport](belegimport.md)) |
| `instanzwechsel` | Einstellungen und Stammdaten in eine neue Instanz übernehmen (#488) |
| `stores`, `amazon`, `etsy` | Abruf der Finanzberichte von Google Play und App Store, Amazon und Etsy |
| `zahlungsdienstleister` | Abruf der übrigen Zahlungsdienstleister über ihre API, gemeinsam für alle Anbieter (#1729) |
| `mcp` | Endpunkt für KI-Assistenten und API-Tokens mit Rechten |
| `api` | REST-API unter `/api/v1` |
| `carddav` | Adressbuch per CardDAV unter `/api/carddav`, nur zum Lesen ([Adressbuch am Handy](adressbuch.md#adressbuch-am-handy)) |
| `webhooks` | Ausgehende Webhooks: Outbox in der Transaktion der Aktion (`melden`), signierte Zustellung mit Wiederholungen, Protokoll; unterste Schicht, jedes Fachmodul darf melden |

<a id="prüfung-der-modulgrenzen"></a>Die Prüfung der Modulgrenzen (`scripts/modulgrenzen/`) läuft mit `bun run lint` und löst jeden relativen Import auf, auch `export … from`, `import()` und Typimporte:

- **Aus einem anderen Modul nur über dessen `index.ts`.** Fehlt dort etwas, wird es ergänzt. Die Datei enthält nur `export { … } from "./…"`, keine Logik.
- **Infrastruktur importiert keine Module.** `server/*.ts` und `server/db/` bleiben unabhängig von der Fachlogik. SQL-Bausteine, die mehrere Module brauchen und nichts rechnen, stehen deshalb in `server/db/` ([Entscheidung](adr/belege-positionen.md)). Ausgenommen sind die Stellen, die Module zusammensetzen: `server/functions/`, `server/plugins/` und `scheduler.ts`.
- **Module importieren weder Server Functions noch Oberfläche.** Gemeinsames ohne Serverbezug liegt in `src/lib/`.
- **Ein Modul importiert nur Module unter sich**, in der Reihenfolge aus `schichten.ts`. Bewusste Ausnahmen stehen dort unter `AUSNAHMEN`; jede ist ein Ring, der noch aufzulösen ist.

Tests dürfen auch Dateien hinter der `index.ts` anderer Module importieren.

Braucht ein Modul etwas von einem Modul über sich, gehört der Code woanders hin. Lesen darf jedes Modul die Tabellen anderer; ein reiner Leser steht im untersten Modul, das ihn braucht (der Zahlungsstand einer Rechnung in `rechnungen`, obwohl `bank` die Zahlungen schreibt).

Was mehrere Module zusammensetzt, steht über ihnen. Braucht ein unteres Modul ein Ergebnis von oben, übergibt es der Aufrufer als Pflicht-Parameter, etwa den vereinnahmten Umsatz für die Kleinunternehmergrenze beim Festschreiben (#1108).
