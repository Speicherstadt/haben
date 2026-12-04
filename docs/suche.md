---
title: "Suchen in Haben: Schnellsuche mit Strg+K"
description: >-
  Die Schnellsuche findet Seiten, Kontakte, Rechnungen, Belege, Bankumsätze, Buchungen und weitere
  Bereiche von jeder Seite aus, auch nach Betrag und Datum.
---

# Suchen

Die Schnellsuche findet von jeder Seite aus Seiten, Einstellungen und Einträge von Kontakten, Rechnungen und Belegen über Bankumsätze und Buchungen bis zu Meldungen und dem Umzugsarchiv. Formulare wie **Neue Rechnung** öffnet sie über [Aktionen](#aktionen).

## Öffnen

- **Tastatur:** `Strg+K` (am Mac `⌘+K`) oder `/` außerhalb von Eingabefeldern. Ist gerade ein anderer Dialog offen, öffnet sie nicht.
- **Desktop:** der Knopf **Suche** in der Navigation unter dem Firmennamen.
- **Handy:** die Lupe links neben **Menü**. Die Suche füllt dann den Bildschirm, **Abbrechen** schließt sie.

Mit `Pfeil hoch` und `runter` wählst du einen Treffer, `Enter` öffnet ihn, `Esc` schließt die Suche (weitere Kürzel unter [Barrierefreiheit und Tastatur](barrierefreiheit.md)).

## Was sie findet

Seiten erscheinen sofort, Daten ab zwei Zeichen. Je Bereich stehen bis zu fünf Treffer, eine genau passende Nummer zuerst; Gruppen aus mehreren Bereichen, etwa „Kasse und Pauschalen“, zeigen entsprechend mehr. Bei Kontakten, Rechnungen, Angeboten, Belegen und Bankumsätzen öffnet **Alle anzeigen** die Liste mit demselben Suchbegriff, bei Bankumsätzen über [alle Konten](bank.md#umsatzliste). Den Zustand zeigt ein Treffer so wie seine Seite. Umlaute findet die Suche auch ohne Akzent oder Punkte („Muller“ findet „Müller“).

| Gruppe | Gesucht wird in | Der Treffer zeigt |
| --- | --- | --- |
| Seiten | Name der Seite und ihrer Gruppe, auch die Bereiche der Einstellungen (mit Untertext und Fachwörtern wie ERiC, DATEV, MCP oder Handelsregister) und [eigene Seiten](eigene-seiten.md), ohne [ausgeblendete Bereiche](einrichtung.md#bereiche-ausblenden) | Gruppe in der Navigation mit ihrem Satz („Ausgaben: Was du ausgibst, belegst und überweist“); bei Einstellungen und eigenen Seiten nur die Gruppe, bei der Übersicht nichts |
| Kontakte, ohne archivierte | Name, Kunden- und Lieferantennummer, E-Mail, Ort, USt-IdNr., DATEV-Debitor und -Kreditor, Ende der IBAN ab vier Ziffern, Name und E-Mail der Ansprechpartner | Rolle, Kunden- und Lieferantennummer, Ort |
| Rechnungen | Nummer, Kunde, Bestellnummer, eigene Auftragsnummer, Betrag, Datum; Positionen (Bezeichnung, Beschreibung, Artikelnummer), Einleitung, Hinweis, Lieferscheinnummer, Text im Original-PDF einer [übernommenen Rechnung](lexoffice.md#schritt-3-offene-posten-übernehmen) | Kunde, Datum, Betrag und Status mit Auskunft, etwa „seit 16 Tagen“ |
| Angebote | Nummer, Kunde, Betrag, Datum; Positionen, Einleitung, Hinweis | Kunde, Datum, Betrag und Status |
| [Lieferscheine](angebote.md#lieferscheine) | Nummer, Kunde, Nummer der Auftragsbestätigung, Datum; nur festgeschriebene | Kunde, Datum und Auftragsbestätigung |
| Belege | Lieferant, Rechnungsnummer, Dateiname, Betrag, Datum; Notiz, Beschreibung der Positionen aus [E-Rechnung](belege.md#e-rechnungen) oder [KI-Auslesung](belege.md#ki-auslesung), Text im PDF | Rechnungsnummer, Datum, Betrag und Status |
| Bankumsätze | Gegenseite, Verwendungszweck, Ende der IBAN ab vier Ziffern, Betrag (mit und ohne Vorzeichen), Datum | Datum, Konto, gekürzte IBAN, Betrag und Status, ohne „Vorschlag“ |
| Buchungen und Konten | Buchungstext, Datum, Kontonummer und -name (SKR03/SKR04 und eigene Konten), Betrag | Datum, Konten, Betrag und „storniert“ → Herkunft bzw. Kontenblatt |
| Wiederkehrende Vorgänge | Name, Kunde bei wiederkehrenden Rechnungen, Lieferant bei Dauerbelegen | Kunde/Lieferant, Intervall, nächster Termin und Status |
| Artikel, Textbausteine, Zeiteinträge | Nummer und Bezeichnung der Artikel, Name und Text der Textbausteine, beide ohne archivierte; Text, Projekt, Kunde und Datum der Zeiteinträge | Preis/Einheit, Art bzw. Kunde, Datum und Dauer |
| Anlagen und Darlehen | Name, bei Anlagen auch Anlagekonto und Notiz | Anlagekonto und Anschaffung bzw. Geber und Restschuld |
| Kasse und Pauschalen | Nummer, Text/Anlass, Art, Datum, Betrag | Nummer/Art, Datum, Betrag und „storniert“ |
| Mitarbeiter | Name und Personalnummer (nie Steuer-ID, SV-Nummer, IBAN oder Geburtsdatum) | Personalnummer und Art |
| Finanzamt und Meldungen | Zeitraum bei Voranmeldungen und ZM („03/2026“, „Q1 2026“), Bezeichnung im Postfach | je Zeitraum ein Treffer mit dem Status der Voranmeldung bzw. dem Ergebnis der letzten erfolgreichen Übermittlung der ZM, sonst des letzten Versuchs; im Postfach das Datum |
| Archiv aus dem Umzug (abschaltbar unter Einstellungen › Bereiche › Schnellsuche) | Nummer, Kontakt, Bemerkung, Betrag, Datum; Text in den PDFs | Kontakt, Datum, Betrag und „Archiv“ |

**Beträge** vergleicht die Suche mit dem Bruttobetrag bzw. dem gezahlten Betrag; ein Nettobetrag und der offene Rest einer teilweise bezahlten Rechnung finden nichts. Bei Buchungen zählt die Zeile mit dem Bruttobetrag, bei § 13b und innergemeinschaftlichem Erwerb die mit dem gezahlten Betrag, nicht die Netto- oder Steuerzeile. Mit Cent trifft sie genau: `1.234,56`, `1234,56`, `19.99` und `89,90 €`. Ein ganzer Euro wie `1190`, `1.190` oder `1190 €` findet alle Beträge dieses Euros, von 1.190,00 bis 1.190,99 €. Einen Betrag liest die Suche wie die Betragsfelder; `12€50` sucht deshalb nach Text. Bei Bankumsätzen, Kasse, Archivbelegen und Buchungen zählen beide Vorzeichen. In den Listen der Rechnungen, Angebote und Belege gilt dasselbe.

**Daten** wie `14.11.2026` oder `2026-11-14` treffen das Datum in jeder Gruppe, die oben „Datum“ nennt.

**Positionen und Texte** (nach dem Semikolon in der Tabelle) durchsucht Haben ab drei Zeichen, nicht bei einem Datum oder einem Betrag mit Cent, € oder EUR; eine Zahl wie `1190` sucht auch in Artikelnummern. In Positionen, Texten und Notiz passt auch ein Teil eines Worts: „Objekt Nord“ findet „Objekt Nordflügel“. Passt nur eine solche Stelle, zeigt der Treffer in der Schnellsuche sie, etwa „Position: Wartung Objekt Nord“. Die Zeichen für [fett, kursiv und unterstrichen](rechnungen.md#fett-kursiv-unterstrichen-und-listen) zählen mit: In „Objekt \*Nord\*“ findet „Objekt Nord“ nichts, „Nord“ schon. Die Listen der Rechnungen, Angebote und Belege suchen dort genauso.

**Text im PDF** eines Belegs liest Haben beim Hochladen aus, die übrigen Belege und danach die PDFs des Umzugsarchivs stündlich nach und nach, höchstens 50 Seiten und 1 MB Text je Datei. Dort zählen Wortanfänge: Jedes eingegebene Wort muss am Anfang eines Worts im PDF stehen, in beliebiger Reihenfolge. „Lindenhof Hausmeister“ findet „Hausmeisterdienst Lindenhof“, „meisterdienst“ nicht. Satzzeichen trennen Wörter: „RE-2026-0815“ findet sich ganz, als „2026-0815“ oder als „0815“. Passt nur der Text im PDF, zeigt der Treffer in der Schnellsuche die Stelle, etwa „PDF: … Hausmeisterdienst Lindenhof GmbH“. Ein Scan ohne Textebene und ein Foto werden darüber nicht gefunden, nur über ihre Felder, bei Belegen auch über das, was die KI-Auslesung daraus liest. Die Listen der Belege, der Rechnungen und im Umzugsarchiv suchen im Text der PDFs genauso.

## Aktionen

Ab zwei Zeichen stehen unter den Seiten bis zu drei Aktionen, etwa **Neue Rechnung**, **Beleg hochladen** oder **Umsätze importieren**. Du findest sie über das, was du anlegen willst, und Wörter wie „neu“, „anlegen“, „erstellen“, „erfassen“, „hochladen“ oder „importieren“, zum Beispiel mit „kontakt anlegen“.

Eine Aktion öffnet nur das Formular, gespeichert oder gesendet wird nichts:

- **Neue Rechnung**, **Neue wiederkehrende Rechnung**, **Neues Angebot**, **Neuer Kontakt**, **Neuer Dauerbeleg**, **Buchung erfassen**, **Anlage übernehmen** und **Mitarbeiter anlegen** öffnen ihre Seite zum Anlegen.
- **Neuer Artikel**, **Neuer Textbaustein** und **Neuer Zeiteintrag** öffnen das Formular über ihrer Liste.
- **Beleg hochladen** und **Umsätze importieren** setzen den Fokus auf **Dateien auswählen** bzw. **Datei importieren**. Die Datei wählst du dann selbst, mit `Enter` oder einem Klick.

**Tastenkürzel anzeigen** (etwa mit „tast“ oder „kürzel“) öffnet kein Formular, sondern wie `?` die [Übersicht der Tastenkürzel](barrierefreiheit.md#mit-der-tastatur-bedienen). Am Handy ohne Tastatur ist das der Weg dorthin.

Aktionen für [ausgeblendete Bereiche](einrichtung.md#bereiche-ausblenden) fehlen; ohne „Rechnungen schreiben“ auch **Neue Rechnung**. Ist die Seite schon offen, fallen bei Belegen, Bankumsätzen und Zeiteinträgen die gesetzten Filter weg; ein Formular, das du gerade ausfüllst, bleibt stehen.

## Zuletzt angesehen

Ohne Eingabe zeigt die Suche die zuletzt geöffneten Kontakte, Rechnungen, Angebote und Belege, bis zu acht, und darunter die Seiten. Gemerkt werden sie nur in deinem Browser, getrennt je Instanz und Rolle; Haben prüft beim Anzeigen erneut, ob du sie sehen darfst.

## Steuerberatung

Der [Zugang für die Steuerberatung](steuerberatung.md) findet nur, was er auch sonst lesen darf: die Seiten seiner Navigation, festgeschriebene Rechnungen, alle Belege (auch ungebuchte), Buchungen und Sachkonten. Kontakte, Angebote, Lieferscheine, Rechnungsentwürfe, Bankumsätze, Mitarbeiter und das Umzugsarchiv erscheinen nicht, auch nicht unter „Zuletzt angesehen“, und von den Aktionen bekommt er nur **Tastenkürzel anzeigen**.
