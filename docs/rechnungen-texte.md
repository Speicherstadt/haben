---
title: "Textbausteine und Formatierung für Belege"
description: >-
  Kopf- und Fußtexte als Textbausteine speichern, als Standard je Belegart setzen und Texte fett, kursiv, unterstrichen oder als Liste schreiben.
---

# Textbausteine und Formatierung

Was hier steht, gilt für [Rechnungen](rechnungen.md), [Angebote](angebote.md) und zum Teil für [Mahnungen](rechnungen-mahnen.md#mahnen). Werte wie den Betrag setzt du mit [Platzhaltern](rechnungen-platzhalter.md) ein.

## Fett, kursiv, unterstrichen und Listen

Im Kopftext, im Text zu einer Position, in einer [Textzeile](rechnungen-gliederung.md#überschriften-textzeilen-zwischensummen-und-paketpreise) und im Fußtext, ebenso bei Artikeln, Textbausteinen und in Einleitung und Schluss einer Mahnung, gibt es einfache Auszeichnungen:

| Eingabe | Darstellung |
| --- | --- |
| `*Text*` oder `**Text**` | **Text** |
| `_Text_` | *Text* |
| `__Text__` | unterstrichen |
| `___Text___` | kursiv und unterstrichen |
| `` `Text` `` | Text wörtlich, ohne Auszeichnung und ohne die Backticks |
| `- Text` oder `* Text` am Zeilenanfang | Aufzählung mit • |
| `1. Text` am Zeilenanfang | nummerierte Liste |

- Markierst du Text, erscheinen darüber die Knöpfe **F**, **K** und **U**; oder <kbd>Strg</kbd>/<kbd>⌘</kbd>+<kbd>B</kbd>, <kbd>I</kbd>, <kbd>U</kbd>. Ein zweiter Klick nimmt die Auszeichnung zurück.
- Die Zeichen müssen den Text direkt umschließen. Mit `\` davor bleibt ein Zeichen wörtlich, etwa `\*` oder `\1. Rate`, wenn eine Zeile keine Liste werden soll.
- Listen haben eine Ebene; Haben zeigt die getippte Nummer.
- HTML, Links und sonstige Markdown- oder Typst-Befehle werden nicht ausgeführt.
- Die E-Rechnung enthält den Text ohne Auszeichnungszeichen. Die Zeichen zählen bei der Grenze von 2000 Zeichen mit.

## Textbausteine

Den Menüpunkt **Textbausteine** blendest du unter [Einstellungen › Bereiche](einrichtung-fragen.md#bereiche-ausblenden) ein oder aus. Unter **Textbausteine** (Bereich Verkauf) legst du Kopf- und Fußtexte an, etwa Pflichtangaben eines Kunden, eine Einleitung je Projekt oder einen Dank.

- Ein Baustein hat eine **Bezeichnung** (nur für die Auswahl), eine **Art** und den **Text**. Ein **Kopftext** steht als Einleitung über den Positionen, ein **Fußtext** als Hinweis unter den Summen.
- Optional ordnest du ihn einem **Kunden** zu. Bei Belegen an diesen Kunden steht er in der Auswahl oben unter „Für diesen Kunden“.
- **Textbaustein einfügen** in Rechnung, Angebot und wiederkehrender Rechnung fügt eine **Kopie** ein: Du kannst sie im Beleg anpassen, spätere Änderungen am Baustein ändern keinen Beleg.
- Die Liste durchsucht Bezeichnung und Text. **Archiviert** zeigt die abgelegten Bausteine. **Löschen** nimmt einen Baustein nach einer Rückfrage endgültig weg; Belege behalten ihren Text.

### Standard je Belegart

Unter **Standard für** machst du einen Baustein zum Standard einer Belegart. Er füllt neue Belege dieser Art vor, auch Entwürfe aus der [REST-API](api.md) und aus **Leistungen abrechnen**.

Rechnungen und Auftragsbestätigungen aus einem Angebot, einer Bestätigung oder Lieferscheinen nehmen den Standard ihrer Belegart. Ohne ihn bleibt bei der Rechnung der Kopftext des Angebots, bei der Auftragsbestätigung Kopf- und Fußtext des Angebots. In der Rechnung steht der Bezug auf das Angebot, die Bestätigung oder die Lieferscheine vor dem Fußtext. Rechnungen aus einer wiederkehrenden Rechnung und Abrechnungen eines Shops behalten ihre eigenen Texte. Bestehende Belege ändern sich nicht.

| Belegart | Kopftext | Fußtext |
| --- | --- | --- |
| Rechnung, Angebot | Kopftext des neuen Entwurfs | Fußtext des neuen Entwurfs |
| Mahnung, je Stufe (Zahlungserinnerung, 1. Mahnung, letzte Mahnung) | Einleitung der Stufe, mit Anrede | Schluss der Stufe |
| Auftragsbestätigung | Kopftext im Formular und aus einem Angebot | Fußtext im Formular und aus einem Angebot |
| Lieferschein | Kopftext des neuen Entwurfs | Fußtext des neuen Entwurfs |

- Je Belegart und Art gibt es einen Standard, bei der Mahnung je Stufe. Ein neuer Standard löst den bisherigen ab; ein archivierter Baustein ist keiner mehr.
- Mit mehreren [Markenprofilen](beleggestaltung-marken.md#markenprofile) wählst du unter **Markenprofil**, ob der Standard für alle Marken oder nur für ein Profil gilt.

    Der eines Profils geht vor. Lieferscheine und Auftragsbestätigungen nehmen das Profil ihrer Rechnung oder ihres Angebots, sonst das Standardprofil.
- Ein Standard gilt für alle Kunden; ein Baustein für einen bestimmten Kunden kann keiner sein.
- Die Auftragsbestätigung auf Abruf nimmt den Standard bei jedem Erzeugen.
