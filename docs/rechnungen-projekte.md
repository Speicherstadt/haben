---
title: "Projekte und Budget"
description: >-
  Projekte je Kunde mit Budget netto und Ende: Rest im Rechnungseditor, Rückfrage beim Festschreiben
  über das Budget hinaus, Verbrauch aus Rechnungen, Stornos und Korrekturen in Haben.
---

# Projekte und Budget

Hat ein Kunde einen Rahmen beauftragt, etwa 10.000 € netto für einen Relaunch bis Ende März, legst du ihn als Projekt an und siehst bei jeder Rechnung, wie viel davon übrig ist. Projekte sind nur für dich: Auf PDF und E-Rechnung stehen sie nicht, gebucht wird nichts.

- **Anlegen:** auf der Detailseite des Kunden in der Karte **Projekte** mit Name, **Budget netto** und **Ende**, beides optional ([Projekte am Kontakt](kontakte.md#projekte)).
- **Im Entwurf** wählst du unter **Projekt** eins der Projekte des Kunden; das Feld erscheint, sobald er eins hat. Darunter steht der Rest, und ein Hinweis, wenn die Rechnung ihn übersteigt, wenn sie zusammen mit anderen offenen Entwürfen nicht mehr hineinpasst oder wenn die Leistung nach dem Ende liegt. Als Leistungstag zählt **Leistung bis**, sonst **Leistung von**, sonst das Rechnungsdatum. Wechselst du den Kunden, fällt das Projekt weg.
- **Beim Festschreiben** fragt Haben nach, wenn die Rechnung den Rest übersteigt oder die Leistung nach dem Ende liegt. **Trotzdem festschreiben** schreibt fest, bei Abbruch bleibt der Entwurf. Wiederkehrende Rechnungen und die [REST-API](api.md) schreiben ohne Rückfrage fest.
- **Was zählt:** das Netto der festgeschriebenen Rechnungen, in Fremdwährung in Euro. Storno und Korrektur zählen zum Projekt der Rechnung, die sie korrigieren, und geben das Budget wieder frei. Abschlags- und Schlussrechnung zählen zusammen einmal, denn die Schlussrechnung rechnet nur den Rest ab. Offene Entwürfe stehen als **In Entwürfen** daneben, ohne das Budget zu mindern.
- **Nachträglich:** Auf der festgeschriebenen Rechnung steht das Projekt unter **Angaben**; **Ändern** ordnet sie einem anderen oder keinem Projekt zu, ohne die Rechnung selbst zu ändern. **Kopieren** und die Ersatzrechnung übernehmen das Projekt, solange es nicht archiviert ist.

Den Stand aller Projekte zeigt [Auswertungen › Projekte](auswertungen.md#projekte).

## Grenzen

- Ein Projekt je Rechnung, nicht je Position.
- Wiederkehrende Rechnungen, Angebote und die REST-API kennen keine Projekte.
- Die Rückfrage prüft nur Rechnungen, keine Korrekturen.
