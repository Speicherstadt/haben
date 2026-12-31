---
title: "Eigene Belegvorlagen: Layouts in Typst"
description: >-
  Eigene Layouts für Rechnung, Angebot, Lieferschein und Mahnung in Typst: wie Haben sie ausführt, warum alte
  nicht brechen und wo die Felder stehen.
---

# Eigene Belegvorlagen

Haben setzt Belege mit Typst aus einer Vorlage. Neben den eingebauten Layouts kannst du eigene hochladen und zuordnen.

Die Vorlage bekommt die Daten des Belegs fertig formatiert, sie rechnet nichts (nur `totalAmount` ist zusätzlich eine Zahl in Cent); das PDF/A-3 und die eingebettete E-Rechnung erzeugt Haben selbst.

## Mit einem KI-Agenten

Die Anleitung für Agenten gibt es als Skill, der ohne das Repository von Haben auskommt: alle Felder, Schriften, Pflichtangaben und Prüfungen stehen darin.

Haben bietet ihn unter **Einstellungen › Beleggestaltung › Layouts** als „Anleitung für KI-Agenten“ zum Herunterladen an, dazu jedes [eingebaute Layout](beleggestaltung-layouts.md#layouts) als Grundlage, Beispieldaten und den Feldvertrag als JSON Schema. Im Repository liegt er unter `.agents/skills/belegvorlage/SKILL.md`.

Für lange Wörter in Positionszellen setzt du den Umbruch in der eigenen Vorlage. In einem heruntergeladenen eingebauten Layout kannst du etwa `zellentext(l.description)` für die Bezeichnung verwenden. Der Helfer misst die verfügbare Zellbreite.

Die Anschrift in `recipient` hat höchstens sechs Zeilen, mit einem c/o sieben, und lange Namen brechen zusätzlich um.

Die eingebauten Layouts rücken sie dann im Anschriftfeld nach oben. Ein eigenes Layout muss das selbst tun, sonst kann das Land aus dem Fenster des Umschlags rutschen.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-file-document-edit-outline: **[Hochladen und zuordnen](belegvorlagen-hochladen.md)**

    Prüfungen, Pakete, eigene Schriften.

- :material-code-tags: **[Felder](belegvorlagen-felder.md)**

    Der Feldvertrag für die Vorlage.

</div>

## Sicherheit

Ein Layout ist Code, den Haben auf dem Server ausführt; hochladen kann nur, wer Inhaber ist.

Gesetzt wird in einem eigenen Prozess ohne Zugriff auf Datenbank und Schlüssel, ohne Netz, in einem eigenen, sonst leeren Ordner und nach 5 Sekunden oder ab 1 GB belegtem Arbeitsspeicher hart beendet. Typst liest keine Datei außerhalb dieses Ordners.

## Abwärtskompatibilität

Ein eigenes Layout soll mit jeder neuen Version von Haben weiter funktionieren. Jedes Layout gehört zu einer Version des Feldvertrags (heute Version 1). Neue Felder kommen nur dazu; ein Feld fällt nicht weg, wird nicht umbenannt und wechselt nicht den Typ.

Was ein neues Feld enthält, zeigt ein eigenes Layout erst, wenn du es dort einbaust: Eine [Textzeile](rechnungen-gliederung.md#überschriften-textzeilen-zwischensummen-und-paketpreise) etwa fehlt ohne `textAfterBlocks` im PDF, in der E-Rechnung steht sie trotzdem.

Listen dürfen leer sein: Ohne Umsatzsteuer, Rabatt und Kaution steht in `totals.rows` keine Zeile, bei laufenden Leistungen ohne Umsatzsteuer keine in `recurring.rows`. Bis Haben 0.20 stand dort „Summe netto“. Setzt ein älteres Layout mindestens eine Zeile voraus, etwa mit `d.totals.rows.first()`, lässt es sich für solche Belege nicht mehr setzen. Ob deines betroffen ist, zeigt **Ersetzen** mit derselben Datei: Haben prüft sie dabei neu.

Lässt sich ein Bruch nicht vermeiden, gibt es eine neue Version, und Layouts der alten bekommen ihre Daten weiter im alten Format.
