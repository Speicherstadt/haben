---
title: "Papierkram: Jahres-Export als ZIP importieren"
description: >-
  Den Jahres-Export aus Papierkram hochladen: ZIP-Aufbau, CSV-Formate, PDF-Zuordnung, Testlauf, Import und was
  der ZIP nicht mitbringt.
---

# Jahres-Export

Importiere die Belege eines Jahres nur über einen Weg, ZIP oder API: Haben führt beide unter eigener Herkunft, ein gemischter Import kann dieselben Belege zweimal zählen ([Umzug aus Papierkram](papierkram.md#umzug-aus-papierkram)).

Unter **Einstellungen › Import** wählst du unter **Bisherige Buchhaltung** **Papierkram-Export** und öffnest mit **Import starten** den Jahres-Export. Du brauchst dafür keinen API-Schlüssel.

Export in Papierkram: **Einstellungen › Export** (eine ZIP je Geschäftsjahr). [Datenexport aus Papierkram](https://www.papierkram.de/hilfe/datenexport/)

## ZIP-Aufbau

Typische Ordner (je nach Export `CSV/` oder `CSVs/`; Haben sucht die Dateien rekursiv):

| Pfad / Datei | Inhalt |
| --- | --- |
| `CSV/Kontakte.csv` | Stammdaten Kunden/Lieferanten |
| `CSV/Rechnungen.csv` | Ausgangsrechnungen |
| `CSV/Belege.csv` | Eingangsbelege |
| `CSV/Zahlungseingänge.csv` | Zahlungszeilen (auch ohne Umlaut im Dateinamen) |
| `CSV/Kontoumsätze.csv` | Bankumsätze (optional; auch ohne Umlaut im Dateinamen) |
| `CSV/Bankverbindungen.csv` | Konten zu den Umsätzen (optional; ID-Spalte wenn vorhanden) |
| `CSV/Zeiteinträge.csv` | Zeiteinträge → [Leistungen](leistungen.md) (optional; auch ohne Umlaut) |
| `CSV/Waren_oder_Dienstleistungen.csv` | Artikelstammdaten (optional) |
| `CSV/Angebote.csv` | Angebote → Archiv-Auftragsdokumente (optional) |
| `CSV/Lieferscheine.csv` | Lieferscheine → Archiv (optional; ohne Beträge) |
| `CSV/Mahnungen.csv` | Mahnungen → Archiv (optional; keine Forderung) |
| `CSV/Projekte.csv` | wird **nicht** importiert (Projekt nur als Text an Zeiteinträgen) |
| `Rechnungen/*.pdf` | Rechnungs-PDFs |
| `Belege/*.pdf` | Beleg-PDFs |
| `Angebote/*.pdf` | Angebots-PDFs |
| `Lieferscheine/*.pdf` | Lieferschein-PDFs |
| `Mahnungen/*.pdf` | Mahnungs-PDFs |
| `SEPA-Lastschriftmandate/` | wird **ignoriert** |

**Erkennung:** ZIP gilt als Papierkram-Export, wenn alle vier Pflicht-CSVs (Kontakte, Rechnungen, Belege, Zahlungseingänge) irgendwo im Archiv liegen. Fehlt eine, bricht der Testlauf ab. Grenze: 100 MB je Upload.

**Mehrere Jahre:** Eine ZIP je Geschäftsjahr nacheinander. Kontakte (Nummer/Name), Belege, Aufträge, Mahnungen, Kontoumsätze, Zeiteinträge (Fingerprint) und Artikel (Nummer bzw. Bezeichnung) werden nicht verdoppelt.

Zahlungszeilen zu Rechnungen oder Belegen eines früheren Jahres-ZIPs (Zahlung oder Storno im Folgejahr) hängt Haben beim Import an die schon archivierten Belege; der Testlauf warnt nur bezogen auf das aktuelle ZIP.

Das Jahr der ZIP unter **Archiv › Originaldateien** kommt für neue Importe aus den Belegdaten im Export, sonst aus den übrigen datierten Zeilen und zuletzt aus dem Dateinamen. Bereits abgelegte ZIPs behalten ihr bisheriges Jahr.

## CSV-Formate

Trennzeichen `;`, Beträge deutsch (`1.234,56`), UTF-8.

| Datei | Datumsspalten | Beträge / Dauer | Status |
| --- | --- | --- | --- |
| `Rechnungen.csv`, `Belege.csv` | Beleg-/Rechnungsdatum, Fristen: `TT.MM.JJJJ` | Belege oft **negativ** (Ausgabe) | Rechnungen deutsch (`Bezahlt`, `Entwurf`, …); Belege englisch (`paid`, `partially_paid`, …) |
| `Zahlungseingänge.csv` | `JJJJ-MM-TT` | Vorzeichen aus Papierkram (Ausgaben negativ) | — |
| `Kontoumsätze.csv` | Buchungsdatum / Valuta: `TT.MM.JJJJ` | `Zahlungswert` deutsch mit Vorzeichen | `imported` / `discarded` / `cleared` (alle archiviert) |
| `Zeiteinträge.csv` | `TT.MM.JJJJ` | Dauer `hh:mm` (nicht die Spalte `Betrag`) | `Nicht-Abrechenbar` ja/nein; kein Feld „abgerechnet“ |
| `Waren_oder_Dienstleistungen.csv` | — | `Netto-Preis`; `USt.-Satz` 0/7/19 | — |
| `Angebote.csv` | `TT.MM.JJJJ` | Netto/USt./Brutto deutsch | Status-Text (`Angenommen`, `Abgelehnt`, …) |
| `Lieferscheine.csv` | Datum deutsch; Sendungsdatum oft ISO mit Uhrzeit | keine Beträge | — |
| `Mahnungen.csv` | Mahnung deutsch; Rechnungs-/Frist-Daten oft ISO; Sendungsdatum mit Offset | `Rechnungsbetrag` oft Punkt-Dezimal (`258.4`) | `Level` als Stufe |

## PDF-Zuordnung

| Art | Dateiname | Regel |
| --- | --- | --- |
| Beleg | `{Belegnummer}_1.pdf` | Nummer vor `_n`; `_2`, `_3`, … = weitere Anhänge |
| Rechnung | `Rechnung_<nr>_<Kunde>_<YYYY-MM-DD>.pdf` | Nummer bis zum ersten `_` nach `Rechnung_`; Datum auch mit `_` (`YYYY_MM_DD`) |
| Entwurf | `Rechnung_Entwurf_…` | wird **nicht** übernommen |
| Angebot | `Angebot_<nr>_<Kunde>_<YYYY-MM-DD>.pdf` | wie Rechnung, Präfix `Angebot_` |
| Lieferschein | `Lieferschein_<nr>_…` | Präfix `Lieferschein_` |
| Mahnung | `Mahnung_<nr>_…` | Präfix `Mahnung_` |

Fehlende PDFs: Warnung im Testlauf, Beleg bzw. Dokument landet trotzdem. Zweiter Upload derselben IDs hängt fehlende Dateien und Zahlungszeilen nach; schon vorhandene Belege und Aufträge werden nicht erneut angelegt.

## Testlauf und Import

1. ZIP wählen → **Testlauf starten** (nur lesen).
2. Gegenprobe in der Vorschau: Anzahlen (Kontakte, Rechnungen, Belege, Zahlungszeilen, Angebote, Lieferscheine, Mahnungen, Zeiteinträge, Artikel, Kontoumsätze/Bankkonten, mit/ohne PDF), Summen Brutto Rechnungen / Belege, Summe aller Zahlungszeilen (Vorzeichen wie in der CSV — **nicht** gleich Brutto Rechnungen + Belege).
3. **Diese Daten importieren** → Belege, Aufträge, Mahnungen und Kontoumsätze unveränderlich archiviert, Zeiteinträge und Artikel in den Stammdaten/Leistungen; Original-ZIP unter Archivdateien.
4. Weitere Jahres-ZIPs ebenso — Duplikate werden übersprungen.

Entwürfe (`Rechnungsnr.` oder Status `Entwurf`) zählen als ausgelassen, landen nicht im Archiv.

## Nach dem Import

Im [Abgleich je Jahr](umzug-abgleich.md#schritt-5-abgleich-je-jahr) können fehlende Beleg-PDFs und fehlende DATEV-/ELSTER-/Kontoauszüge als unvollständig stehen; die Jahres-ZIP liegt schon unter Archivdateien. Offene Posten und Nummernkreis: wie [Umzug nach Haben](umzug-offene-posten.md#schritt-3-offene-posten-übernehmen) bzw. [Rechnungsnummern weiterzählen](umzug-abgleich.md#rechnungsnummern-weiterzählen).

| Meldung bei offenen Posten | Bedeutung |
| --- | --- |
| Übernehmen | Offen und mit PDF |
| keine Datei aus Papierkram-Export | Offen, PDF fehlt schon im ZIP |
| teilweise bezahlt – Rest … | Skonto oder Rest trotz Status „bezahlt“ — Rest erst in Papierkram ausgleichen oder in Haben buchen |

Nur Posten ohne Blocker übernehmen. Zeiteinträge unter Leistungen prüfen (CSV ohne „abgerechnet“).

## Was fehlt / woanders her

| Fehlt im ZIP-Umzug | Alternative |
| --- | --- |
| SEPA-Mandate | manuell / später |
| Live-Bankabgleich (Abruf, CAMT/CSV) | [Bank](bank.md); Kontoumsätze aus dem ZIP sind nur Archiv |
| Auftragsbestätigungen | außerhalb dieses Umzugs sichern |
| Positionszeilen zu Rechnungen/Belegen | Original-PDF, beim API-Abruf auch vorhandene Quellpositionen |
| DATEV-/GoBD-Stapel, ELSTER, Kontoauszüge | [Exporte ablegen](umzug-exporte.md#schritt-4-exporte-ablegen) |

Beim Jahres-Export kommen offene Beträge aus dem Zahlungsstand in Schritt 3 zur Prüfung.

Vor der Kündigung: [Checkliste](umzug.md#vor-der-kündigung).
