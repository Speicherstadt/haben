---
title: "Formulare, Auswahllisten und Datum per Tastatur"
description: >-
  Wie du Formulare, Trefferlisten, Tags, Platzhalter, Auswahllisten und den Kalender in Haben vollständig mit
  der Tastatur bedienst.
---

# Formulare mit der Tastatur

## Formulare

- **Fehlende Angaben:** Der Knopf eines Formulars bleibt bedienbar, auch wenn noch etwas fehlt. Ein Druck darauf schreibt unter jedes betroffene Feld, was fehlt, und setzt den Fokus ins erste davon; der Screenreader liest Feldname und Fehler.

    Eine Blase des Browsers erscheint dabei nie. Gesperrt ist ein Knopf nur, während er arbeitet, wenn es nichts zu tun gibt oder wenn der Grund direkt darüber steht, etwa ein fehlendes ELSTER-Zertifikat.
- **Nach einer Auswahl** liest der Screenreader zum Beispiel den Hinweis zum geringwertigen Wirtschaftsgut oder zu einem Sondergebiet in der Kundenanschrift vor. Fehlt bei der gewählten Umsatzsteuer-Behandlung eine Bestätigung, hörst du das am Feld „Umsatzsteuer“.

    Der Fokus bleibt, wo er ist. Die Erklärung zur degressiven Abschreibung hörst du am Feld für den Abschreibungssatz. Hinweise, die beim Tippen im selben Feld mitlaufen, hörst du mit dem Feld.
- **Fehler beim Verlassen eines Felds**, etwa beim Datum oder beim Privatanteil, stehen als Text am Feld. Der Screenreader liest sie beim Zurückkehren ins Feld oder wenn das Formular beim Absenden den Fokus dorthin setzt.
- **Dateien hochladen:** Statt Drag-and-drop öffnen **Dateien auswählen** und **Foto aufnehmen** den Dateidialog des Systems.

## Listen, Positionen und Textfelder

- **Positionen verschieben** (Rechnung, Angebot, wiederkehrende Rechnung, Lieferschein ohne Auftragsbestätigung): `Enter` oder `Leertaste` am Griff vorn an der Position öffnet **Nach oben** und **Nach unten**; am Griff einer Überschrift heißen sie **Gruppe nach oben** und **Gruppe nach unten** und verschieben ihre ganze Gruppe.

    Der Fokus bleibt am Griff, der Screenreader nennt die neue Stelle.
- **Breite der Vorschau** neben dem Formular (Beleg, Rechnung, Angebot, wiederkehrende Rechnung, Mahnung, Lieferschein): Am Griff dazwischen verschieben `Pfeil links` und `Pfeil rechts` die Grenze, `Pos1` und `Ende` gehen bis zur kleinsten und größten Breite, `Enter` stellt die Breite ab Werk wieder her.

    Der Screenreader liest den Anteil in Prozent.
- **Kunde, Lieferant, Artikel und Ort suchen:** Beim Tippen erscheint eine Trefferliste, beim Ort die Orte zur deutschen PLZ. `Pfeil runter` und `Pfeil hoch` bewegen den aktiven Treffer und laufen an den Enden um; unter dem letzten erreichen sie Aktionen wie „Neuen Kunden anlegen“, die `Enter` auslöst.

    `Enter` übernimmt einen Treffer, bei Kunden, Lieferanten und Ort auch `Tab`, nie eine Aktion; `Esc` schließt die Liste, in einem Dialog nur die Liste.

    Ist keine Liste zu sehen, schickt `Enter` das Formular ab, `Esc` schließt einen Dialog. `Alt+Pfeil runter` öffnet sie, ohne den Treffer zu wechseln. `Pos1`, `Ende` und `Bild auf`/`Bild ab` bleiben im Feld. Den gewählten Kontakt bearbeitet der Stift im Feld.
- **Tags am Kontakt:** Tippen filtert die Liste, sie bleibt nach jeder Wahl offen. `Enter` schaltet den aktiven Treffer an oder aus; passt kein Tag, legt `Enter` den getippten an.

    Die `Rücktaste` im leeren Feld nimmt den letzten Tag ab. Das × an einem Tag liegt nicht in der `Tab`-Reihenfolge, die Rücktaste ersetzt es. `Esc` schließt die Liste. Was gewählt oder abgenommen wurde, sagt der Screenreader an.
- **Tags und eigene Layouts umbenennen** (Einstellungen): `Enter` speichert den neuen Namen, `Esc` bricht ab.
- **Platzhalter in Textfeldern** (Kopf- und Fußtext von Rechnung und Angebot, Zahlungssatz, Zahlungslink, Textbausteine, E-Mail-Vorlagen, Fußzeile, Zusatzfelder der Ablage, Vertragsnummer, Beschreibung der Dauerbeleg-Positionen und Notiz eines Dauerbelegs): `{` öffnet die Liste der Platzhalter an der Schreibmarke.

    Weitere Buchstaben filtern, die Pfeile wählen, `Enter` oder `Tab` setzt ein, `Esc` schließt die Liste und lässt den Text stehen. **{ } Platzhalter** über dem Feld erreichst du mit `Umschalt+Tab`.

    Im Menü öffnet `Pfeil rechts` eine Gruppe, `Pfeil links` und `Esc` gehen zurück. Haben ersetzt das Kontextmenü des Browsers nicht, Rechtschreibvorschläge und Einfügen bleiben dort.
- **Steuersatz am Beleg:** Tippen zeigt die passenden Sätze und den getippten als letzte Zeile. Die Pfeile bewegen, `Enter` und `Tab` übernehmen, `Esc` stellt den vorigen Satz wieder her; Mehrdeutiges übernimmt das Feld beim Verlassen nicht.

## Auswahllisten

- **Auswahl** (etwa Umsatzsteuer im Rechnungseditor, Schrift der Beleggestaltung):
    - Geschlossen: `Enter`, `Leertaste` oder die Pfeile öffnen die Liste beim gewählten Eintrag, `Pos1` und `Ende` beim ersten und letzten, ein Buchstabe beim nächsten passenden nach dem gewählten; mehrere Buchstaben schnell nacheinander suchen weiter, derselbe Buchstabe wiederholt geht zum nächsten.
    - Offen: Die Pfeile bewegen und laufen an den Enden um; `Pos1` und `Ende` springen zum ersten und letzten Eintrag, `Bild auf` und `Bild ab` um zehn, ohne Umlauf.

        Ausgegraute Einträge lassen sich ansteuern, damit der Grund vorgelesen wird, aber nicht wählen.
    - Schließen: `Enter`, `Leertaste` und `Alt`+`Pfeil hoch` übernehmen, `Tab` übernimmt und geht weiter, `Esc` schließt ohne Änderung.
    - Am Handy öffnet die Liste als Blatt von unten, mit denselben Tasten.
    - Bei der Schrift in der Vorschau zeigt das Blatt den aktiven Eintrag zur Probe; `Enter` und `Leertaste` übernehmen dort, ohne die Liste zu schließen, `Esc` nimmt die Probe zurück.

## Kasse und Datum

- **Kasse zählen:** `Enter` in einem Feld für die Anzahl geht ins nächste Feld und speichert nicht. Eine gespeicherte Zählung lässt sich nicht ändern.
- **Datum:** Tippe das Datum als `TT.MM.JJJJ` (auch „3.11.2026“, „03112026“ oder kurz „3.11.26“; ein kurzes Jahr schreibt Haben aus, wenn du das Feld verlässt oder `Enter` drückst). Ein mitkopierter Punkt oder ein Komma dahinter stört nicht.

    `Tab` führt bei einem ausgefüllten optionalen Feld zuerst zu **Datum leeren**, dann zu **Kalender öffnen**; `Enter` öffnet den Kalender im erkennbaren Monat der Eingabe, sonst auf dem gewählten Tag oder heute.

    Liegt der Starttag außerhalb des erlaubten Zeitraums, öffnet der Kalender am nächstgelegenen erlaubten Tag. `Alt`+`Pfeil runter` öffnet ihn direkt aus dem Feld.
    - Im Kalender: Die Pfeile wandern um einen Tag bzw. eine Woche, `Pos1` und `Ende` zum Anfang und Ende der Woche, `Bild auf` und `Bild ab` um einen Monat, mit `Umschalt` um ein Jahr.

        `Enter` oder `Leertaste` wählen, `Esc` schließt ohne Änderung, der Fokus geht zurück ins Feld.
    - Der Monat über den Tagen ist ein Knopf („Juni 2026, Monat und Jahr wählen“): `Enter` zeigt die zwölf Monate mit dem Jahr zwischen zwei Pfeilen, der Fokus steht auf dem gezeigten Monat.

        Ein Monat führt zurück zu den Tagen, mit demselben Tag, am Monatsende mit dem letzten, beides innerhalb der erlaubten Tage.
    - Das Jahr über den Monaten ist ebenso ein Knopf („2026, Jahr wählen“): `Enter` zeigt zwölf Jahre, die Pfeile daneben blättern um zwölf, der Fokus steht auf dem gezeigten Jahr. Ein Jahr führt zurück zu den Monaten.
    - `Esc` führt in Monaten und Jahren ohne Wechsel eine Stufe zurück zum Knopf, der sie geöffnet hat; der Kalender bleibt offen.
    - Ist ein getippter Text beim Verlassen kein Datum oder liegt der Tag außerhalb des Erlaubten, bleibt er stehen; das Feld ist als ungültig markiert, die Meldung steht darunter und wird mit dem Feld vorgelesen.

        Gibt es einen Tag nicht, nennt sie den Grund, etwa „Den 31.04.2026 gibt es nicht, der April hat 30 Tage.“ Bis das Datum stimmt, speichert das Formular nicht und setzt den Fokus in dieses Feld.
    - Am Handy öffnet der Kalender als Blatt von unten, mit denselben Tasten.
