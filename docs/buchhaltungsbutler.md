---
title: "Umzug aus BuchhaltungsButler mit PDF-Belegen"
description: >-
  Belege und PDFs aus BuchhaltungsButler in Haben archivieren und die Buchungen ins Journal
  übernehmen: Exporte, Testlauf, Vorschau, § 13b, Grenzen und Abgleich je Geschäftsjahr.
---

# Umzug aus BuchhaltungsButler

Der Umzug aus BuchhaltungsButler läuft über **Einstellungen › Import › BuchhaltungsButler**. Haben liest die Exportdateien direkt ein – ein API-Zugang ist nicht nötig. Den Altbestand archiviert Haben unveränderlich. Auf Wunsch bucht es die Jahre auch [ins Journal](#ins-journal-buchen), mit Jahresergebnis und Umsatzsteuer. Was für jeden Umzug gilt (Stichtag, Exporte, Abgleich je Jahr, Checkliste vor der Kündigung), steht unter [Umzug nach Haben](umzug.md).

## Exporte

Lade die ZIP-Datei des DATEV-Exports so hoch, wie du sie heruntergeladen hast, auch wenn sie mehrere Geschäftsjahre umfasst. Haben braucht daraus:

- den **DATEV-Buchungsstapel** als `EXTF_Buchungsstapel.csv` (auch `EXTF_Buchungsstapel_2025.csv`),
- die **Belegdateien** als Ordner `Belege` oder als `Belege.zip`, unverändert samt `document.xml`,
- wenn vorhanden, den **BB Standardexport** als `BB_Buchungsstapel.csv`; ohne ihn gilt das Rechnungsdatum als Leistungsdatum und der Buchungstext als Bemerkung.

Du kannst die Dateien auch getrennt auswählen, oder `datenexport.zip` mit BB Standardexport und `Belege.zip` zusammen mit dem separaten EXTF-Buchungsstapel. Liegt der EXTF-Buchungsstapel in einer .zip, legt Haben ihn beim Import zusätzlich als eigene DATEV-Datei unter **Originaldateien** ab; die hochgeladene .zip bleibt unverändert erhalten.

In BuchhaltungsButler findest du den Export unter **Abschluss › Buchungssätze und Belege exportieren**. Wähle den Zeitraum und aktiviere **Belege anhängen**. Der [BuchhaltungsButler-Hilfeartikel zum Export](https://wissen.buchhaltungsbutler.de/hc/de/articles/11445407988637-Buchungss%C3%A4tze-und-Belegbilder-in-unterschiedlichen-Formaten-exportieren) beschreibt die Formate.

## Testlauf und Import

1. Wähle die Exportdateien aus.
2. Starte den **Testlauf**. Er schreibt nichts in die Datenbank.
3. Prüfe Jahr, Anzahl der Buchungen, Belege und PDFs sowie etwaige Hinweise.
4. Setze den Haken **Auch ins Journal buchen**, wenn du die Jahre in deinen Büchern haben willst ([so geht es weiter](#ins-journal-buchen)).
5. Bestätige **Diese Daten importieren** oder **Archivieren und buchen**.

Der Testlauf bricht ab, wenn beispielsweise:

- bei einem Export über mehrere Jahre das Jahr einer Buchung nicht feststeht (siehe unten),
- Belege doppelt vorliegen, etwa als Ordner `Belege` und als `Belege.zip`,
- Buchungsnummern fehlen oder doppelt sind,
- BB- und DATEV-Export bei Betrag, Datum, Konten oder Steuerschlüssel abweichen,
- ein PDF fehlt, kein PDF-Signaturheader hat oder zu keiner Buchung mit Beleg-URL gehört,
- die Kontenrichtung einer Buchung nicht eindeutig ist.

Erst ein fehlerfreier Testlauf lässt den Import zu.

### Mehrere Jahre in einem Export

Im Buchungsstapel steht das Belegdatum ohne Jahr. Haben nimmt es aus der Reihenfolge der Zeilen und zeigt im Testlauf die Zahlen je Geschäftsjahr. Das gilt nur, wenn die Jahreswechsel zum Zeitraum des Exports passen und in jedem Jahr mindestens eine Zeile mit **Datum Zuord. Steuerperiode** das Jahr bestätigt. Sonst bricht der Testlauf ab und nennt den Grund; exportiere dann je Geschäftsjahr einen eigenen Zeitraum.

## Ins Journal buchen

Mit dem Haken **Auch ins Journal buchen** zeigt Haben vor dem Schreiben Ergebnis, Bilanzsumme und Umsatzsteuer je Jahr. **Archivieren und buchen** legt danach die Belege ins Archiv und die Buchungen ins Journal; jede Buchung mit Beleg verlinkt ihr Original. Vorschau, Fälle nach § 13b und Grenzen sind dieselben wie bei jedem [DATEV-Buchungsstapel](datev-stapel-buchen.md). Bei BuchhaltungsButler gilt dazu:

- **Schon archiviert?** Buche die Jahre unter **Archiv › DATEV-Buchungen**, oder lade den Export noch einmal hoch, auch einen neu heruntergeladenen, und setze den Haken. Haben überspringt, was schon im Archiv oder im Journal steht. Ebenso, wenn das Buchen nach dem Archivieren scheitert: Die Belege bleiben im Archiv, gebucht ist dann nichts.
- **Ohne Belege:** Zum Buchen reicht auch `EXTF_Buchungsstapel.csv` allein. Lade den Export mit Belegen später genauso hoch, Haben bucht dabei nichts doppelt.
- **Saldenvorträge, Kostenstellen, Betrag 0:** Mit dem Haken bucht Haben einen Export mit solchen Buchungen nicht. Exportiere ohne sie, oder archiviere ohne Haken und buche danach unter **Archiv › DATEV-Buchungen**.
- **Mehr als 10.000 Buchungen:** Exportiere je Jahr und buche das älteste zuerst.

## Was Haben übernimmt

- alle Zeilen des DATEV-Buchungsstapels,
- je Buchung mit Beleg-URL einen historischen Archivbeleg,
- Rechnungsnummer, Rechnungsdatum, Gegenpartei, Betrag und Steuersatz,
- die zugehörigen Original-PDFs, auch mehrere Dateien einer Buchung,
- die unveränderten Originalexporte mit ihren SHA-256-Prüfsummen.

Die PDFs ordnet Haben über den Beleglink und `document.xml` den Buchungen zu, ohne `document.xml` über die Dateinamen im Export; fehlt eine genannte Datei, bricht der Testlauf mit ihrem Namen ab. Belege, die `document.xml` einer Buchung außerhalb des Stapels zuordnet, etwa aus dem anderen Jahr, lässt Haben mit einem Hinweis weg. Eine Datei kann an mehreren Buchungen hängen. Buchungen ohne Beleg stehen nur im DATEV-Buchungsstapel.

## Abgleich je Jahr

Für Jahre aus BuchhaltungsButler rechnet der Abgleich Einnahmen, Ausgaben und Umsatzsteuer aus dem DATEV-Buchungsstapel desselben Exports, wie bei einem Umzug nur über DATEV. Die Archivbelege zählen dort nur als vorhandene Belege und Dateien: Ob eine Buchung Einnahme, Ausgabe oder weder noch ist, ließe sich aus den Konten allein nur schätzen, etwa bei Anlagenverkäufen, Bestandskonten, Ertragsteuern oder Erstattungen. Aus demselben Grund gibt es für diese Jahre keine Umsatzsteuer je Monat und keine Aufstellung von Privatem und Geldtransit; die Belege erscheinen auch nicht in der Zeitraumabfrage für die Umsatzsteuer.

Bist du unter dem Jahr etwa von Lexware Office zu BuchhaltungsButler gewechselt, zählt der Abgleich für dieses Jahr beides; die Umsatzsteuer je Monat zeigt dann nur die Monate aus dem ersten Programm. Die letzte Rechnungsnummer eines Jahres nennt der Abgleich auch aus den BuchhaltungsButler-Belegen.

Die Summen aus dem Buchungsstapel sind eine [Näherung nach Kontenklassen](umzug.md#schritt-5-abgleich-je-jahr). Weitere Erträge und Aufwendungen außerhalb dieser Klassen, etwa Zinsen oder Kfz-Steuer (SKR03 Klasse 2, SKR04 Klasse 7), zählen dort nicht mit.

**Kontenrahmen, Rechtsform und Versteuerungsart kommen aus den Firmendaten in Haben.** Vorhandene Kontakte werden nur verknüpft, wenn der Name genau und ohne Mehrdeutigkeit übereinstimmt; neue Kontaktdatensätze entstehen aus den Belegdaten nicht.

Ein erneuter Import überspringt bereits vorhandene Belege und Originalexporte. Überschneidet sich der Zeitraum mit einem Stapel im Archiv, müssen dessen Buchungen dieselben sein; sonst lehnt schon der Testlauf ab. Kommen neue Jahre dazu, exportiere nur diese.

## Grenzen

- **Keine offenen Posten und Meldungen:** Der Import erzeugt keine offenen Posten und keine ELSTER-Meldungen.
- **Keine Zahlungshistorie:** Der Export liefert keine verlässlichen Einzelzahlungen. Der Status lautet deshalb „archiviert“; bezahlte oder offene Beträge werden nicht geschätzt.
- **Keine Rechnungspositionen:** Die Exporte enthalten Kopfdaten und Kontierungen, aber keine vollständigen Positionen wie Artikel, Menge und Einzelpreis.
- **Keine vollständigen Kontakte:** Den Stamm „Debitoren/Kreditoren“ (`EXTF_DebKred_Stamm_….csv`) übernimmst du bei Bedarf über den [CSV-Import der Kontakte](csv-import.md#kontakte-aus-datev).
- **Im Archiv keine Umsatzsteuer je Monat:** Die Summen des DATEV-Buchungsstapels gelten für das ganze Jahr, und ohne Einzelzahlungen lässt sich bei Ist-Versteuerung die Zahlungsperiode nicht rekonstruieren. Vergleiche historische Steuerwerte mit den Originalauswertungen und den ELSTER-Protokollen.

Ergänze je Geschäftsjahr noch den Datenexport für die Betriebsprüfung, ELSTER-Protokolle und Kontoauszüge unter [Exporte ablegen](umzug.md#schritt-4-exporte-ablegen) und vergleiche im Abgleich je Jahr Buchungen, Dateien und Summen mit BuchhaltungsButler.

## Dateigröße

Der BB-Import nimmt einzelne Exportdateien bis 500 MB an, andere Archivdateien bis 100 MB.
