---
title: "Barrierefreiheit und Tastaturbedienung"
description: >-
  Haben ist vollständig per Tastatur bedienbar und wird in der CI automatisch gegen WCAG 2.2 AA geprüft.
  Tastenkürzel, Darstellung und Hinweise für Screenreader.
---

# Barrierefreiheit und Tastatur

Haben lässt sich vollständig mit der Tastatur bedienen und erfüllt nach den automatischen Prüfungen die Kriterien der WCAG 2.2 auf Stufe AA. Jede Änderung wird in der CI mit [axe-core](https://github.com/dequelabs/axe-core) und eigenen Tastaturtests geprüft ([Wie das geprüft wird](#wie-das-geprüft-wird)).

> [!NOTE]
> Automatische Prüfungen finden etwa ein Drittel bis die Hälfte aller Barrieren. Mit Screenreadern (NVDA, VoiceOver, Orca) ist Haben noch nicht systematisch getestet. Wenn dir etwas auffällt, freuen wir uns über ein [Issue](https://github.com/Speicherstadt/haben/issues).

Wie Formulare, Auswahllisten, Suchfelder und der Kalender mit der Tastatur gehen, steht unter [Formulare mit der Tastatur](barrierefreiheit-felder.md).

## Mit der Tastatur bedienen

| Taste | Wirkung |
| --- | --- |
| `Tab` / `Umschalt+Tab` | Zum nächsten bzw. vorigen Bedienelement. Das Element mit dem Fokus hat immer einen sichtbaren Rahmen. |
| `Enter` | Link öffnen, Knopf auslösen, Formular absenden |
| `Leertaste` | Knopf auslösen, Haken setzen, Abschnitt oder Gruppen-Flyout öffnen |
| `Strg+K` / `⌘+K`, `/` | [Schnellsuche](suche.md) öffnen (`/` nur außerhalb von Eingabefeldern, am Handy auch über die Lupe neben **Menü**); darin `Pfeil hoch`/`runter`, `Home`/`End` und `Enter` zum Öffnen |
| `Strg+B` / `⌘+B` | Seitenleiste am Desktop ein- und ausklappen (nicht in Eingabefeldern) |
| `?` | Übersicht der Tastenkürzel öffnen. Sie zeigt nur, was auf der aktuellen Seite wirkt: zuerst die Kürzel der Seite, zuletzt unter **Global** die, die überall gelten (nur außerhalb von Eingabefeldern; ohne Tastatur über **Tastenkürzel anzeigen** in der [Schnellsuche](suche.md#aktionen)) |
| `Pfeil hoch`/`runter`, `Pfeil rechts`/`links` | In der eingeklappten Seitenleiste von Symbol zu Symbol, Marke und Schnellsuche eingeschlossen; `Pfeil rechts` öffnet das Flyout einer Gruppe, darin von Link zu Link, `Pfeil links` schließt es wieder. `Pfeil hoch`/`runter` gehen auch in der offenen Liste **Firma wechseln** von Firma zu Firma |
| `Esc` | Schließt ein Gruppen-Flyout der eingeklappten Seitenleiste, die Liste **Firma wechseln**, das Menü auf dem Handy, die Befehlspalette oder die Übersicht der Tastenkürzel und gibt den Fokus an den Auslöser zurück; blendet den Namen eines Symbols der eingeklappten Leiste aus |

- **Zum Inhalt springen:** Der erste `Tab` auf jeder Seite zeigt den Link **Zum Inhalt springen**. Mit `Enter` überspringst du die Navigation.
- **Nach einem Seitenwechsel** steht der Fokus am Anfang des Inhalts, nicht mehr in der Navigation. Der nächste `Tab` führt zum ersten Element der neuen Seite.

    Filter und Suche ändern nur die Liste, der Fokus bleibt, wo er ist. Nach den Aktionen **Beleg hochladen** und **Umsätze importieren** der [Schnellsuche](suche.md#aktionen) steht er auf dem Knopf für die Dateiauswahl.
- **Links in einen neuen Tab** (Anleitungen, PDFs, Protokolle): Der Screenreader liest „(öffnet in neuem Tab)“ mit dem Namen des Links.
- **Anmelden:** Nach **Passwort verwenden** steht der Fokus im Feld **E-Mail**.
- **Knopfzeilen:** `Tab` geht die Knöpfe in der Folge durch, in der sie zu sehen sind. Eine Hauptaktion wie **Speichern** steht zuletzt, ein Gefahrknopf wie **Löschen** zuerst und fragt nach, bevor er Gespeichertes löscht.

    Ausnahme ist die Rückfrage am Handy: **Abbrechen** steht unter der Aktion, hat beim Öffnen den Fokus, und `Tab` geht von dort nach oben zur Aktion.

- Unter **Darstellung** unten in der Navigation wechseln `Pfeil links` und `Pfeil rechts` zwischen Farbe und Modus. Gibt der Betreiber die Farbe fest vor, bleibt nur die Spalte für den Modus.

    Die Pfeile hoch und runter zeigen den Eintrag zur Probe. `Enter` übernimmt ihn, `Esc` stellt die gespeicherte Wahl wieder her. Am Handy öffnet sich ein Blatt mit Optionsfeldern.
- **Diagramm unter Auswertungen:** Mit `Tab` springst du von Monat zu Monat und siehst die Werte. Dieselben Zahlen stehen unter **Als Tabelle**.

Tastenkürzel einzelner Seiten und der Textfelder, wie sie auch die Übersicht mit `?` zeigt:

| Seite | Kürzel |
| --- | --- |
| [Bankabgleich](bank-zuordnen.md) | `Enter` ordnet zu, `J` nächster, `K` voriger Umsatz, `Enter` auf der Zeile des gewählten Umsatzes bestätigt seinen Vorschlag (den beim Öffnen vorausgewählten wählst du damit erst aus), `Leertaste` markiert einen Umsatz mit bestätigbarem Vorschlag zum gemeinsamen Bestätigen |
| [Beleg prüfen](belege-pruefen.md#belege-nacheinander-prüfen) | `J`/`→` nächster, `K`/`←` voriger Beleg, `Strg+Enter` / `⌘+Enter` bucht, `Esc` zurück zur Liste |
| [Seitenansicht eines Belegs](belege-pruefen.md#vorschau-und-ansicht) mit dem Fokus in den Seiten | `Strg++` / `⌘++` heranzoomen, `Strg+-` / `⌘+-` herauszoomen, `Strg+0` / `⌘+0` auf Breite einpassen; auf einem Wort `←` voriges, `→` nächstes Wort, `↑` und `↓` zur Zeile darüber und darunter, `Enter` übernimmt es in das gewählte Feld |
| [Belegtexte](rechnungen-texte.md#fett-kursiv-unterstrichen-und-listen) und andere Textfelder mit den Knöpfen **F**, **K**, **U** | `Strg+B` / `⌘+B` fett, `Strg+I` / `⌘+I` kursiv, `Strg+U` / `⌘+U` unterstrichen |

Die Kürzel der Seiten wirken nicht, solange der Fokus in einem Eingabefeld steht; nur `Strg+Enter` bucht einen Beleg auch aus einem Eingabefeld.

Steht der Fokus in einem Bereich, der seitlich rollt (ein herangezoomter Beleg, eine breite Tabelle), rollen `←` und `→` den Bereich, statt den Beleg zu wechseln.

Auf einem Wort der Seitenansicht gehen sie von Wort zu Wort und wechseln auch am ersten und letzten nicht den Beleg.

Haben zeigt die Kürzel so, wie sie auf deiner Tastatur stehen: am Mac, iPhone und iPad mit `⌘`, sonst mit `Strg`.

## Darstellung

- **Kontraste:** Text, Links und Knöpfe erreichen in allen vier Farben, hell und dunkel, mindestens 4,5:1, Fokusrahmen und Bedienelemente mindestens 3:1. Auf dem weißen Beleg behalten Fundstellen und Suchtreffer die Farben des hellen Modus.
- **Vergrößern:** Die Seiten passen sich der Breite an. Auch bei 390 px Breite (Handy oder stark vergrößert) gibt es keine waagrechte Bildlaufleiste.

    Breite Tabellen scrollen dann in ihrer Karte; ist eine Tabelle breiter als der Platz, erreichst du sie mit `Tab` und scrollst mit den Pfeiltasten.
- **Tippflächen** sind mindestens 24 × 24 px groß, Knöpfe und Eingabefelder auf Touch-Geräten 44 px hoch.
- **Weniger Bewegung:** Ist im System „Bewegung reduzieren“ eingestellt, verzichtet Haben auf Übergänge.
- **Sprache:** Die Seiten sind als Deutsch ausgezeichnet (`lang="de"`), damit Vorlese- und Übersetzungsprogramme richtig betonen.

## PDFs

In Rechnungen, Angeboten, Mahnungen und den übrigen PDFs, die Haben selbst setzt, findet ein Screenreader den Titel als Überschrift, erkennt Tabellen und liest den Firmennamen als Alternativtext zum Logo und die Bezeichnung zum Artikelbild.

Briefpapier, Falzmarken und den großen Entwurfsstempel überspringt er. Bei Entwürfen von Rechnungen und Mahnungen nennt der Dokumenttitel den Entwurfsstatus. Bei einem [eigenen Layout](belegvorlagen.md) bestimmt die Vorlage die Dokumentstruktur und den Titel (`set document(title: d.docTitle)`). Das Übermittlungsprotokoll von ELSTER erzeugt ERiC.

Hat ein PDF aus Haben einen Dokumenttitel, bittet es das PDF-Programm, ihn statt des Dateinamens im Fenster zu zeigen.

Die PDFs der eingebauten Layouts erfüllen die automatisch prüfbaren Regeln von PDF/UA-1 ([veraPDF](https://verapdf.org/)), sind aber nicht als PDF/UA gekennzeichnet, weil eigene Layouts das nicht sicher erfüllen. Lesereihenfolge und Sinn der Alternativtexte hat noch kein Mensch geprüft.

## Wie das geprüft wird

Die CI prüft:

- mit [axe-core](https://github.com/dequelabs/axe-core) gegen WCAG 2.0 bis 2.2 (A und AA), am Desktop und am Handy (320 px), bei jeder Änderung die Kernseiten, jede Nacht alle Seiten; die Farbkontraste in jeder Farbe hell und dunkel
- Anmelden nur mit der Tastatur, den Sprunglink, den Fokus nach einem Seitenwechsel und einen sichtbaren Fokusrahmen von mindestens 2 px
- Handy-Menü und Schnellsuche: `Esc` schließt sie und gibt den Fokus an den Auslöser zurück

Wie die Tests laufen, steht unter [Entwicklung](entwicklung-e2e.md#ende-zu-ende-tests-mit-playwright).

Für neue Oberflächen gelten die Regeln aus [`DESIGN.md`](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#barrierefreiheit) (Felder, Auswahllisten, Fokusring, Reihenfolge der Knöpfe), dazu:

- Dialoge sind `<dialog>` mit `showModal()`: Der Fokus geht hinein, `Esc` schließt, beim Schließen kehrt er auf den Auslöser zurück.
- Wer `outline: none` setzt, zeigt den Fokus anders; was beim Scrollen stehen bleibt, verdeckt kein Element mit Fokus (WCAG 2.4.11).
- Verschwindet das Element mit dem Fokus, bekommt das nächste sinnvolle Element den Fokus.
