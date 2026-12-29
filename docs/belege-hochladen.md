---
title: "Belege hochladen: Datei, Foto, Teilen, REST-API"
description: >-
  So kommen Belege in Haben: ziehen, auswählen, fotografieren, aus dem Teilen-Menü oder per REST-API, mit den
  erlaubten Formaten und Größen.
---

# Belege hochladen

| Weg | Wie |
| --- | --- |
| Ziehen und Ablegen | Dateien auf die Fläche „Belege hierher ziehen“ ziehen. |
| Dateiauswahl | **Dateien auswählen**, auch mehrere auf einmal (bis 50 je Vorgang). |
| Kamera | Auf dem Handy **Foto aufnehmen**; öffnet direkt die Rückkamera. |
| Teilen-Menü | Als App installiert (PWA), steht Haben im Teilen-Menü des Telefons (bis 20 Dateien). |
| E-Mail | Anhänge aus einem eigenen Postfach, siehe [Belege per E-Mail](belege-email.md). |
| REST-API | Eigene Werkzeuge, Dokumentenarchive und Skripte, siehe [Belege aus der REST-API](#belege-aus-der-rest-api). |

Teilst du über das Teilen-Menü genau eine Datei, öffnet Haben danach gleich den Beleg, sonst die Liste.

## Formate und doppelte Dateien

Erlaubt sind PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML bis 20 MB je Datei. Endet ein Dateiname auf nichts davon, hängt Haben die Endung des erkannten Formats an (`Scan.dat` wird `Scan.dat.pdf`). HEIC-Fotos werden abgelegt, aber weder in der Vorschau angezeigt noch von der KI gelesen.

- **Meldung je Datei:** „abgelegt“, „liegt schon in Haben, nicht doppelt abgelegt“ oder der Grund der Ablehnung.
- **Nie doppelt:** Dieselbe Datei legt Haben nie zweimal ab, auf welchem Weg sie auch kommt; du landest beim vorhandenen Beleg.
- **Ausnahme:** Nur den Vertrag eines [Dauerbelegs](belege-dauerbelege.md) kannst du zusätzlich als eigenen Beleg hochladen.

## Was nach dem Hochladen passiert

- **E-Rechnung:** Haben liest eine [E-Rechnung](belege-e-rechnung.md#e-rechnungen) selbst aus.
- **GiroCode:** Auf anderen PDFs und Fotos sucht Haben nach einem [GiroCode](belege-e-rechnung.md#girocode-auf-dem-beleg).
- **KI:** Ist die [KI](belege-ki.md) eingerichtet, liest sie diese Belege außer HEIC-Fotos zusätzlich im Hintergrund.
- **Anzeige:** Der Beleg zeigt dann „Wartet auf Auslesung“, danach „Wird ausgelesen“. Fehlende Angaben ergänzt du von Hand.
- **Eigene Rechnung:** Anhand der E-Rechnung, des PDF-Texts oder der KI-Auslesung erkennt Haben [eigene Ausgangsrechnungen und erhaltene Gutschriften](#eigene-ausgangsrechnung-erkennen).

## Eigene Ausgangsrechnung erkennen

Lädst du eine Rechnung hoch, die du selbst ausgestellt hast, etwa das PDF aus einem Shop, ist das keine Ausgabe.

- **Vergleich:** Haben vergleicht E-Rechnung, Text im PDF und KI-Auslesung mit deinen [Firmendaten](einrichtung-firmendaten.md#firmendaten) (USt-IdNr., Steuernummer, IBAN, Name und PLZ) und mit deinen festgeschriebenen Rechnungen.
- **Hinweis:** Spricht genug dafür, steht am Beleg „Das ist eine eigene Ausgangsrechnung, keine Ausgabe“ oder „vermutlich …“ mit den Gründen, und Haben schlägt keine Kategorie vor. Gebucht oder gelöscht wird nichts.

Laufende Rechnungen aus einem anderen Programm übernimmst du unter [Rechnungen aus einem Fremdsystem](rechnungen-fremdsystem.md#rechnungen-aus-einem-fremdsystem). Ein offener Beleg mit derselben Datei ist danach **Abgelegt** und verweist auf die Rechnung.

### Erhaltene Gutschrift

Hat dein Kunde die Rechnung als **Gutschrift** ausgestellt (Gutschriftverfahren), ist sie für dich keine Ausgabe, sondern deine Ausgangsrechnung.

- **Erkennung:** am Wort „Gutschrift“ im Titel und an deiner Steuernummer oder USt-IdNr. als Angaben des Leistenden, eine E-Rechnung am Typ 389.
- **Hinweis:** „Das ist eine Gutschrift deines Kunden an dich, keine Ausgabe“ (oder „vermutlich …“) mit **Als Gutschrift übernehmen**.
- **Danach:** Die Datei geht ohne zweiten Upload nach **Rechnungen › Zu übernehmen**, der Beleg ist **Abgelegt**.

Wie du sie prüfst und buchst, steht unter [Erhaltene Gutschrift](rechnungen-fremdsystem-kunden.md#erhaltene-gutschrift).

## Beleg duplizieren

Kaufst du beim selben Lieferanten immer wieder Ähnliches, aber nicht in festen Abständen, nimmst du einen früheren Beleg als Vorlage: auf seiner Seite im Menü **⋯** **Beleg duplizieren** und die Datei des neuen Belegs wählen. Haben legt damit einen Beleg „Zu prüfen“ an und öffnet ihn.

- **Übernommen:** Lieferant, Positionen mit Kategorie und eigenem Konto, Angaben zur Anlage, Bezahlung, Privatanteil.
    - § 13b oder Erwerb, Währung und die Beträge je Steuersatz.
    - Bei einer [Abrechnung über einen Zeitraum](belege-abrechnung.md) auch der Merker mit ihren Kostenpositionen.
    - Ein abweichender [Vorsteueranteil](belege-buchen.md#anteiliger-vorsteuerabzug); bei mehreren Betrieben nur ein abweichender Anteil je Steuersatz eines älteren Belegs (sperrt das Buchen).
- **Prüfen:** Hast du die Firmendaten seitdem geändert, etwa nach dem Ende der Kleinunternehmerregelung, prüfe den neuen Beleg.
- **Rest und Überschuss:** Decken die Positionen einen Steuersatz nicht ganz, wird der Rest eine Position ohne Kategorie. Ergeben sie mehr als der Steuersatz, dupliziert Haben nicht. Korrigiere dann zuerst den Beleg.
- **Neu:** Das Belegdatum ist heute; Rechnungsnummer, Fälligkeit, Leistungszeitraum und Notiz sind leer.
- **Nicht ausgelesen** wird die neue Datei, auch keine E-Rechnung. Die lädst du besser normal hoch; Kategorie und Bezahlung kommen dann aus den [Vorschlägen](belege-ki.md#vorschläge-aus-früheren-belegen).

## Belege aus der REST-API

Liegen deine Belege schon in einem anderen System, liefert es sie mit einem API-Token über die REST-API. Das geht etwa aus einem Dokumentenarchiv wie [Paperless-ngx](api-archiv.md#paperless-ngx) oder mit einem Werkzeug wie [Abgeholt](https://github.com/Speicherstadt/abgeholt), das sie aus Kundenportalen holt.

- **Ergebnis:** Sie landen als „Zu prüfen“ in der Liste, ausgelesen wie beim Hochladen; gebucht wird nichts.
- **Einrichtung und Beispiele:** [REST-API › Belege](api-belege.md#belege).
- **Ändern und buchen:** Das kann ein Token mit eigenen Rechten bei ungebuchten Belegen, mit denselben Prüfungen wie hier ([Belege ändern und buchen](api-buchen.md)).
- **Dateien laden:** Ein Token mit dem Recht `belege:dateien` kann die Dateien aller Belege [herunterladen](api-belege.md#datei-herunterladen).
