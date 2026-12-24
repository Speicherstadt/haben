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

Mit dem Haken **Auch ins Journal buchen** zeigt Haben, bevor etwas geschrieben wird:

- je Geschäftsjahr das **Ergebnis** und die Bilanzsumme (Aktiva und Passiva),
- je Kalenderjahr die **Umsatzsteuer**: Umsätze, § 13b, Vorsteuer und Zahllast,
- Hinweise, etwa auf fehlende Anfangsbestände.

Vergleiche das Ergebnis mit dem Jahresabschluss oder der EÜR, die Bilanzsumme mit der Bilanz und die Umsatzsteuer mit der Umsatzsteuererklärung. Danach legt **Archivieren und buchen** die Belege ins Archiv und die Buchungen ins [Journal](buchhaltung.md#die-seite-buchungen); jede Buchung mit Beleg verlinkt ihr Original.

**Rechnungen, für die du die Steuer schuldest ([§ 13b](umsatzsteuer.md#-13b-als-leistungsempfänger)):** Für jede wählst du den Fall:

- **EU-Dienstleistung** (Kz 46/47): Der Anbieter sitzt in einem anderen EU-Land, etwa bei Software oder Werbung.
- **Drittland** (Kz 84/85): Der Anbieter sitzt außerhalb der EU, oder er liefert aus dem EU-Ausland Ware und baut sie hier ein.
- **Bau und andere Fälle** (Kz 84/85): Der Anbieter sitzt in Deutschland, etwa bei Bauleistungen oder Gebäudereinigung.

Haben schlägt den Fall aus dem Steuerschlüssel oder dem Konto vor. Der Vorschlag kann falsch sein, etwa bei einem irischen Anbieter unter 511: Vergleiche ihn über die Buchungsnummer mit der Rechnung. Bis du etwas anderes wählst, steht dort „Vorschlag, bitte prüfen“. Ohne Vorschlag musst du wählen. Nach einer Änderung rechnest du mit **Zahlen berechnen** neu.

**Endgültig:** Die Buchungen werden festgeschrieben, samt deiner Auswahl bei § 13b. Weicht ein neuer Export davon ab, etwa mit anderer Auswahl, lehnt Haben ihn ab; einen Fehler korrigierst du mit einer [manuellen Buchung](buchhaltung.md#manuelle-und-freie-buchungen).

**Bank:** Rufe Umsätze erst ab dem Tag nach dem letzten gebuchten ab ([Stichtag](umzug.md#stichtag)). Ältere stehen schon im Journal, und jede Zuordnung im Bankabgleich buchte sie noch einmal.

**Schon archiviert?** Lade den Export noch einmal hoch, auch einen neu heruntergeladenen, und setze den Haken. Haben überspringt, was schon im Archiv oder im Journal steht. Ebenso, wenn das Buchen nach dem Archivieren scheitert: Die Belege bleiben im Archiv, gebucht ist dann nichts.

**Ohne Belege:** Zum Buchen reicht auch `EXTF_Buchungsstapel.csv` allein. Den Buchungen fehlt dann das Original; lade den Export mit Belegen später genauso hoch, Haben bucht dabei nichts doppelt.

Haben bucht nichts und nennt den Grund, wenn

- bei **Ist-Versteuerung** Umsätze über Debitorenkonten laufen: Der Export sagt nicht, welche Zahlung zu welchem Umsatz gehört, und in der Voranmeldung fehlte der Umsatz,
- eine Buchung in einen gemeldeten Monat, ein abgeschlossenes Jahr oder ein Jahr davor fällt; ältere Jahre änderten über den Vortrag die abgeschlossene Bilanz,
- du Kleinunternehmer bist, der Export aber Umsatz- oder Vorsteuer bucht; das gilt auch für § 13b, dessen Steuer du ohne Vorsteuerabzug schuldest,
- er Umsatzsteuer für die Zeit vom 01.07. bis 31.12.2020 bucht, in der 16 und 5 % galten: Archiviere dieses Jahr nur,
- er Saldenvorträge enthält (Konten 9000 bis 9009): Exportiere ohne sie. Anfangsbestände bucht in GmbH und UG die [Eröffnungsbuchung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug), Folgejahre trägt Haben selbst vor,
- seine Belegdaten über mehr als 20 Jahre reichen, meist wegen eines Tippfehlers im Jahr,
- ein Steuerschlüssel nicht eindeutig ist oder ein Grundstücksgeschäft meint (521 und 522, Kz 73/74),
- eine Buchung sich [nicht übernehmen lässt](belegimport.md#datev-buchungsstapel-buchen), etwa mit Generalumkehr, Kostenstelle, fremder Währung, Betrag 0 oder einem Personenkonto mit mehr als fünf Stellen,
- im Einzelunternehmen oder in der GbR ein Erfolgskonto [keine Zeile in der EÜR](belegimport.md#zahlungen-journal-und-eür) hat,
- die Kasse nach dem Buchen im Minus stünde,
- der Export mehr als 10.000 Buchungen hat: Exportiere je Jahr und buche das älteste zuerst.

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
