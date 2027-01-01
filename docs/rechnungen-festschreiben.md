---
title: "Rechnung festschreiben: Prüfung und Pflichtangaben"
description: >-
  Was Haben vor dem Festschreiben prüft, welche Angaben ZUGFeRD und XRechnung brauchen und was mit Nummer, PDF, Buchung und Siegel passiert.
---

# Festschreiben

Mit dem Festschreiben bekommt die [Rechnung](rechnungen.md) ihre Nummer, PDF und XML werden erzeugt und sie wird gebucht.

> [!WARNING]
> Eine festgeschriebene Rechnung kannst du nicht mehr ändern oder löschen. Fehler korrigierst du nur über [Storno oder Korrektur](rechnungen-korrigieren.md). Prüfe vorher die [Vorschau](rechnungen-entwurf.md#vorschau).

## Festschreiben

**Festschreiben** im Editor öffnet einen Dialog, der Nummer, Kunde und Betrag nennt; erst **Festschreiben** dort führt es aus. Liegt das Rechnungsdatum vor dem der letzten Rechnung im Nummernkreis, weist er darauf hin.

Festgeschrieben wird der Stand, den der Editor zeigt.

Hat ihn inzwischen etwas anderes geändert, etwa ein zweiter Tab, die REST-API oder der Abruf eines Wechselkurses, bleibt der Entwurf; lade die Seite neu und prüfe ihn. Das gilt auch für Angebot und Lieferschein.

## Was vor dem Festschreiben geprüft wird

Der Editor listet auf, was noch fehlt:

- **Firmendaten:** Name, Anschrift, E-Mail-Adresse, IBAN, Steuernummer oder USt-IdNr. Ein [Angebot](angebote-versenden.md#angebot-ohne-eigene-ust-idnr) geht auch ohne die Nummern.
- **Kunde und Positionen:** Kunde gewählt, mindestens eine Position.
- **Artikel:** Angaben zu den [Pflichtfeldern der Artikel](rechnungen-artikel.md#pflichtfelder), etwa die Seriennummer.
- **Umsatzsteuer** passt (siehe [Umsatzsteuer](rechnungen-steuerbehandlungen.md#behandlungen-im-einzelnen)), auch zum Kleinunternehmerstatus.

### Gesamtbetrag

Eine Rechnung braucht einen positiven Gesamtbetrag, eine Rechnungskorrektur einen negativen. Eine Rechnung nur aus Positionen zu 0,00 € lässt sich deshalb nicht festschreiben.

### GmbH und UG

Fehlen [Pflichtangaben](#pflichtangaben-einer-gmbh-oder-ug), zeigt der Editor einen Hinweis; festschreiben geht trotzdem.

## Zeichen, die Haben nicht drucken kann

Chinesische Zeichen und die meisten Emojis kann Haben nicht in ein PDF setzen. Steht eines auf dem Beleg, nennt Haben beim Festschreiben und beim [Entwurf als PDF](rechnungen-entwurf.md#entwurf-als-pdf) das Zeichen, den Text und meist die Stelle, etwa „Position 2“ oder „Anschrift des Empfängers“, und der Entwurf bleibt. Ändere es dort. Die Vorschau meldet nichts.

Auch Angebot, Auftragsbestätigung, Lieferschein und Mahnung entstehen erst, wenn du das Zeichen geändert hast.

Buchstaben mit Akzent, Kyrillisch und Griechisch gehen. Brauchst du andere, lade eine [eigene Schrift](belegvorlagen-hochladen.md#eigene-schriften) dafür hoch und nimm ein eigenes Layout, das sie verwendet.

## Wann Haben nachfragt

Bei Abbruch bleibt der Entwurf.

### Rechnungsdatum

Bei einem [auffälligen Datum](belege-pruefen.md#datum-prüfen) fragt Haben nach und schreibt den Tag aus. Stimmt er, bestätige mit **Festschreiben**. Bei der [gemeinsamen Freigabe](rechnungen-freigeben.md) stehen die betroffenen Entwürfe in der Rückfrage.

### Kleinunternehmer

Als Kleinunternehmer fragt Haben nach, wenn die Rechnung die [Umsatzgrenze](einrichtung-kleinunternehmer.md#kleinunternehmer) überschreiten könnte; ein [Verkauf aus dem Anlagevermögen](auswertungen-gesamtumsatz.md#gesamtumsatz-nach--19-ustg) zählt dabei nicht mit.

Eine wiederkehrende Rechnung mit **Sofort festschreiben** wartet dann als Entwurf auf deine Bestätigung.

### Positionen zu 0 %

Ergeben die Positionen zu 0 % auf „Regulär“ (ohne [Kaution](rechnungen-positionen.md#kaution)) zusammen nicht 0,00 €, fragt Haben nach: Sie zählen als [Umsatz zum Nullsatz](rechnungen-umsatzsteuer.md#umsatzsteuer-auf-der-rechnung) (Photovoltaik, Kz 87).

Eine wiederkehrende Rechnung mit **Sofort festschreiben** wartet als Entwurf und wird nicht versendet; diese schreibst du jedes Mal von Hand fest. Ein Storno und die Korrektur einer übernommenen Rechnung fragen nicht.

### Privatkunden in der EU

Führt die Rechnung deine Umsätze an [Privatkunden in anderen EU-Ländern](rechnungen-eu-privatkunden.md) über 10.000 € im Jahr, fragt Haben nach, denn dann gilt die Umsatzsteuer im Land des Kunden.

Danach fragt es bei jeder weiteren, außer bei „EU: Dienstleistung ohne Reverse Charge“. Eine wiederkehrende Rechnung mit **Sofort festschreiben** wartet als Entwurf auf deine Bestätigung.

## Pflichtangaben je Format

| Angabe | ZUGFeRD | XRechnung |
| --- | --- | --- |
| Name und vollständige Anschrift des Rechnungsstellers | Pflicht | Pflicht |
| E-Mail-Adresse des Rechnungsstellers | Pflicht | Pflicht |
| Steuernummer oder USt-IdNr. | Pflicht | Pflicht |
| Telefonnummer des Rechnungsstellers | – | Pflicht |
| IBAN (bei Rechnungen mit positivem Betrag) | Pflicht | Pflicht |
| Name des Kunden | Pflicht | Pflicht |
| Vollständige Anschrift des Kunden | Pflicht, außer bei einer Kleinbetragsrechnung | Pflicht |
| E-Mail-Adresse oder Leitweg-ID des Kunden | – | Pflicht |
| Bezug zur ursprünglichen Rechnung (Storno, Korrektur) | Pflicht | Pflicht |

### Kleinbetragsrechnung

Bis 250,00 € brutto genügt eine Rechnung ohne Anschrift des Kunden ([§ 33 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html)), auch als Kleinunternehmer ([§ 34a Satz 2 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html)).

Fehlen am Kontakt Straße, PLZ oder Ort, schreibt Haben eine solche Rechnung trotzdem fest, und der Editor sagt das unter dem Kunden.

Auf PDF und E-Rechnung steht nur, was am Kontakt steht. Das gilt auch für Storno und Korrektur mit einem Betrag bis 250 €.

Ausgenommen sind:

- [Reverse Charge](rechnungen-steuerbehandlungen.md#behandlungen-im-einzelnen) (EU-Dienstleistung oder Bauleistung, § 13b UStG) und innergemeinschaftliche Lieferung (§ 6a UStG), nach [§ 33 Satz 3 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html);
- in Haben außerdem Rechnungen in einer anderen Währung als Euro und eine Schlussrechnung, deren Gesamtbetrag nach Abzug der Abschläge nicht der der Leistung ist.

## Was beim Festschreiben passiert

Gelingt ein Schritt nicht, bleibt der Entwurf ohne Nummer, und im Nummernkreis entsteht keine Lücke.

1. **Nummer:** fortlaufend je Jahr des Rechnungsdatums, ab Werk `JJJJ-NNN`, also `2026-034` ([Nummernformat](einrichtung-nummern.md#nummernformat)).
2. **Anschriften eingefroren:** Absender aus den Firmendaten (bzw. der [abweichenden Postanschrift](einrichtung-firmendaten.md#abweichende-postanschrift)) und Kunde aus dem Kontakt werden mit der Rechnung gespeichert; spätere Änderungen am Kontakt ändern sie nicht.
3. **PDF und XML:** PDF/A-3 aus dem Layout der Belegart ([Eigene Belegvorlagen](belegvorlagen.md)) und die E-Rechnung im gewählten Format. Beide werden nie neu erzeugt.
4. **Buchung:** Haben legt den Buchungssatz an ([Buchungen](rechnungen-buchungen.md#buchungen)), [mit Ausnahmen](#ohne-buchung).
5. **Gesperrt und versiegelt:** Rechnung, Positionen und [Anhänge](rechnungen-versenden.md#zusätzliche-anhänge) lassen sich nicht mehr ändern oder löschen; das Siegel schließt die Anhänge ein ([Manipulationserkennung](buchhaltung-siegel.md)).

### Ohne Buchung

Ohne Buchung bleiben bei GmbH und UG Anzahlungsanforderungen vor der Leistung und einige Folgebelege, in jeder Rechtsform eine Schlussrechnung, deren Rest die Abschläge ganz decken ([Abschlags- und Schlussrechnung](rechnungen-abschlaege.md#abschlags--und-schlussrechnung)).

## Pflichtangaben einer GmbH oder UG

Auf allen Geschäftsbriefen einer GmbH oder UG an einen bestimmten Empfänger müssen stehen ([§ 35a Abs. 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__35a.html)):

- Rechtsform und Sitz der Gesellschaft,
- Registergericht und Registernummer,
- alle Geschäftsführer und gegebenenfalls der Vorsitzende des Aufsichtsrats, mit Familiennamen und mindestens einem ausgeschriebenen Vornamen.

Angaben zum Kapital sind nicht Pflicht; wer welche macht, muss Stammkapital und ausstehende Einlagen nennen (§ 35a Abs. 1 Satz 2 GmbHG). Haben macht keine.

Haben nimmt die Angaben aus den [Firmendaten](einrichtung-firmendaten.md#firmendaten) und setzt sie in den Fuß aller Belege (Rechnung, Storno, Korrektur, Angebot, Auftragsbestätigung, Lieferschein, Mahnung, Steuerbescheinigung), in die E-Rechnung und unter E-Mails.

Wie sie im Fuß stehen, steht unter [Pflichtangaben in der Fußzeile](beleggestaltung-fusszeile.md#pflichtangaben-einer-gmbh-oder-ug). Die Rechtsform steht nur davor, wenn der Firmenname sie nicht schon nennt (§ 4, § 5a Abs. 1 GmbHG).

Die WEEE-Reg.-Nr. aus den Firmendaten steht in jeder Rechtsform im Fuß und in der E-Rechnung, nicht unter E-Mails.

### Hinweis, keine Sperre

Fehlt etwas, zeigen Firmendaten und Editor einen Hinweis; festschreiben bleibt möglich, etwa für eine Gesellschaft in Gründung ohne Registernummer.

Die Rechnung bleibt umsatzsteuerlich gültig, denn § 14 Abs. 4 UStG verlangt die Angaben nicht; fehlende Angaben kann das Registergericht mit Zwangsgeld durchsetzen ([§ 79 Abs. 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__79.html)).

### Ältere Belege

Festgeschriebene Belege bleiben, wie sie sind. Die Auftragsbestätigung auf Abruf entsteht dagegen bei jedem Abruf neu, eine Mahnung beim Erstellen und ein Lieferschein zur Rechnung beim Festschreiben.

Sie tragen Namen, Anschrift und Pflichtangaben aus den aktuellen Firmendaten und dem aktuellen Kontakt, auch zu einer älteren Rechnung. Bankverbindung, Steuernummer und Kundennummer bleiben wie auf der Rechnung.
