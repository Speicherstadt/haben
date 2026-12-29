---
title: "Eigene Marke und Links des Betreibers"
description: >-
  Einer Instanz eine eigene Marke geben: Name, Zeichen, Farben und Rundungen, dazu eigene Links des Betreibers
  in der Oberfläche.
---

# Eigene Marke

Für eine gehostete Instanz kannst du den Produktnamen in Tab, Navigation, Zugangsseiten und installierter App ersetzen. Das [Zeichen der Firma](einrichtung-firmendaten.md#zeichen-in-der-navigation), die Betreiberangaben, die Version und „Quellcode (AGPL)“ bleiben erhalten.

Lege neben `compose.yml` das Verzeichnis `betreiber` an. Trage `HABEN_BETREIBER_DIR=/etc/haben/betreiber` in die `.env` ein und ergänze in `compose.override.yml` den Lesezugriff für die App.

```yaml
services:
  app:
    volumes:
      - ./betreiber:/etc/haben/betreiber:ro
```

Beispiel für `betreiber/betreiber.toml` mit bis zu 80 Zeichen im Feld `name` und einer festen Basisfarbe.

```toml
[brand]
name = "Studio Nord"

[appearance]
theme = "graphit"  # wald, ozean, pflaume oder graphit
mode = "system"    # light, dark oder system
theme_color = "#0a0a0c"       # Browserleiste der installierten App, nur mit betreiber.css
background_color = "#f4f5f2"  # Startfläche der installierten App, nur mit betreiber.css
```

| Datei | Verwendung |
| --- | --- |
| `betreiber.css` | [Farben und Rundungen](#farben-und-rundungen) für die ganze Instanz |
| `logo-on-dark.svg` | Schriftzug auf der dunklen Navigation, den dunklen Zugangsseiten und der Kopfzeile am Handy bis 860 px |
| `logo-on-light.svg` | Schriftzug auf hellen Zugangsseiten |
| `symbol.svg` | Quadratisches Symbol für Browser-Tab, installierte App, eingeklappte Navigation und Kopfzeile am Handy |
| `icon-512.png`, `icon-maskable-512.png` | Installierte App und Apple-Symbol, je 512 × 512 Pixel. Beim maskierbaren Symbol bleibt das Motiv in der Mitte. Ohne eigene PNG-Datei bleibt das Apple-Symbol von Haben |
| `font.woff2` | Schrift für Fließtext und Beträge. Wähle eine mit gleich breiten Tabellenziffern (`tnum`) |

Alle Felder und Dateien sind optional. Fehlt ein Schriftzug, erscheint der Produktname. Sobald du ein App-Symbol als SVG oder PNG hinterlegst, enthält das Manifest nur die eigenen Symbole. `theme_color` und `background_color` (Hex-Farbe `#RRGGBB`) setzen die Farben der installierten App im Manifest; sie brauchen `betreiber.css`, sonst startet die App nicht.

Lege jede Datei direkt ins Verzeichnis, höchstens 1 MiB je Datei. Die Dateien für die Darstellung sind öffentlich, auch vor der Anmeldung. Trage keine Geheimnisse in die TOML-Datei ein.

Starte mit `docker compose up -d`. Bei Fehlern in der TOML-Datei und unbekannten Feldern startet die App nicht. Sie prüft bei SVG das XML und den Namensraum, bei PNG den Dateikopf, die Größe in Pixeln und die Endmarke, bei WOFF2 den Dateikopf.

Nach Änderungen an den Dateien genügt `docker compose restart app`. Geänderte Dateien bekommen eine neue Adresse, unveränderte bleiben im Browser-Cache.

## Farben und Rundungen

Mit `theme` legst du die Basis für alle fest. Dann entfällt die Farbwahl unter „Darstellung“. Ohne diese Vorgabe können alle ihre Farbe wählen, anfangs ist es Wald. Mit `mode` unter `[appearance]` gibst du Hell (`light`), Dunkel (`dark`) oder System (`system`) bis zur ersten eigenen Wahl vor. „System“ folgt dem Gerät und ist der Standard. Eine gespeicherte Wahl hat Vorrang.

Lege `betreiber.css` neben `betreiber.toml` ab. Die Datei folgt im Seitenkopf auf die Stile von Haben. Eine Rundung unter `:root` gilt in beiden Modi. Setze Farben getrennt für helle und dunkle Flächen. Fehlende Werte kommen aus dem gewählten Theme. Die Navigation bleibt in beiden Modi dunkel. Die Browserleiste übernimmt ihre Farbe aus `--nav`.

```css
:root {
  --sheet-radius: 14px;
}
:root[data-mode="light"] {
  --accent: #0b6e99;
  --accent-fg: #ffffff;
}
:root[data-mode="dark"] {
  --accent: #5cc8f2;
  --accent-fg: #0c0d10;
}
```

Du verantwortest Inhalt und Lesbarkeit. Prüfe [Text nach WCAG 2.2](https://www.w3.org/TR/WCAG22/#contrast-minimum) mit mindestens 4,5 zu 1 gegen seinen Hintergrund, große Schrift mit 3 zu 1. Für [erkennbare Bedienelemente und Zustände](https://www.w3.org/TR/WCAG22/#non-text-contrast) sind mindestens 3 zu 1 zur Nachbarfarbe nötig.

Prüfe auch die Schrift auf dem Akzent beim Überfahren und die Navigation in beiden Modi. Gruppennamen verwenden `--nav-ink` mit 70 % Deckkraft auf `--nav`.

Haben prüft nur Größe und Lesbarkeit der Datei. Andere CSS-Regeln können mit jedem Update brechen. Fremde Adressen blockiert der Browser erst mit `HABEN_CSP=enforce`. In der Voreinstellung meldet er Verstöße nur.

Für diese Variablen gibt es Unterstützung. Umbenennungen stehen in den Versionshinweisen.

| Einsatz | Zusammengehörige Variablen |
| --- | --- |
| Text auf Flächen | `--ink`, `--ink-2`, `--muted` auf `--ground` und `--surface` |
| Linien und Tönung | `--line`, `--line-soft`, `--line-strong`, `--hover` |
| Rahmen von Feldern | `--control-border`, `--control-border-flaeche`, `--nav-control-border` |
| Akzent | `--accent-fg` auf `--accent` und `--accent-hover`, `--accent-ink` auf `--accent-soft` und `--accent-tint` |
| Links | `--link`, `--link-hover`. Für Links im Inhalt und Knöpfe im Stil eines Links `--link-decoration` als `text-decoration-line` (ab Werk `underline`, mit `none` ohne Strich) und `--link-decoration-color` als Farbe des Strichs (ab Werk die Farbe der Schrift). Navigation, übrige Knöpfe, Zeilen und Kacheln bleiben ohne Strich, Links in Hinweis-Bannern bleiben in ihrer Textfarbe unterstrichen |
| Navigation | `--brand`, `--nav-ink` und `--nav-ink-strong` auf `--nav` und `--nav-active` |
| Warnung | `--warn-ink`, `--warn-dot`, `--warn-soft` |
| Hinweis | `--info-ink`, `--info-line`, `--info-soft` |
| Fehler | `--danger-ink`, `--danger-soft` |
| Ausgelesene Werte | `--extracted-line`, `--extracted-soft` |
| Fundstellen im Beleg | `--finding`, `--finding-ink`, `--finding-soft` auf weißem Papier in beiden Modi |
| Blatt am Handy | `--sheet-radius` |
| Weitere Rundungen ab [#3280](https://github.com/Speicherstadt/haben/issues/3280) | `--card-radius` für Karten und Dialoge, `--control-radius` für Felder und Knöpfe, `--item-radius` für Einträge, `--small-radius` für Kästchen und kleine Zeichen |
| Höhe von Feldern und Knöpfen | `--control-h`, ab Werk 40 px, mit Touch 44 px. Ein eigener Wert gilt auch mit Touch |
| Seite | `--ground-image` als Bild über der Farbe des Grunds, etwa ein Verlauf. Wie in `background` mit Lage, Größe und `fixed` je Ebene, ohne Farbe. Seitenkopf und Aktionsleiste zeigen es mit, nahtlos nur mit `fixed`. Safari auf iPhone und iPad behandelt `fixed` wie `scroll` |
| Karten | `--card-shadow` als Schatten, `--card-border` als Rand der Karten und Kontokacheln, ab Werk `1px solid var(--line)`. Alles andere behält seine Linie, auch Dialoge, Vorschauen und die Kacheln der Layouts. Mit `none` zeigt eine gewählte Kontokachel nur ihre Fläche, eine Kachel der Übersicht beim Überfahren keinen Rand, und im dunklen Modus trennt ohne eigenen Schatten nur noch die Fläche der Karte sie vom Grund |
| Schwebende Flächen | `--surface-blur` als `backdrop-filter` für Menüs, Auswahllisten, Blätter am Handy, Dialoge, Formatleiste, Hilfe-Blasen und den Tooltip der Diagramme, sichtbar nur mit durchscheinender Fläche. Das Blatt einer Position bleibt ohne Glas, sonst verrutschen seine Menüs |
| Fokus | `--focus` für Fokusring und aktiven Reiter (auch den aktuellen Schritt des Umzugs), ab Werk der Akzent. In der Navigation bleibt der Ring in der Markenfarbe |

Für die Textauswahl gibt es keine Variable. Eine eigene Farbe setzt du mit `::selection` direkt in `betreiber.css`, ohne sie zeichnet der Browser die Auswahl. Eine Variable bräuchte ab Werk eine Regel für `::selection`, und sobald eine solche Regel greift, zeichnet WebKit die Auswahl nicht mehr selbst, auch mit `revert`. In Safari wäre sie dann unsichtbar.

## Links des Betreibers

Im [Betreiber-Verzeichnis](#eigene-marke) kannst du in `betreiber.toml` für jede Instanz Links vorgeben. Dafür brauchst du keine eigene Marke. Ergänze für jeden Link einen Abschnitt und starte die Instanz neu.

```toml
[[links]]
name = "Zurück zur Anwendung"
url = "https://app.example.de"
position = "before"
open = "same-tab"
mode = true

[[links]]
name = "Hilfe"
url = "https://hilfe.example.de"
```

- `position` setzt den Link vor die Navigation (`before`) oder dahinter (`after`, Vorgabe).
- `open` öffnet ihn im selben Tab (`same-tab`), in einem neuen Tab (`new-tab`, Vorgabe) oder im Rahmen neben der Navigation (`frame`).
- `mode = true` hängt den Modus an die Adresse, als `?modus=hell`, `?modus=dunkel` oder `?modus=system`: die Wahl im Browser, ohne Wahl deine Vorgabe unter `[appearance]`. Das geht nur mit `same-tab` und `new-tab`; Vorgabe ist `false`. Liest deine Anwendung den Parameter, zeigt sie denselben Modus wie Haben. Ohne `mode` gibt Haben nichts an fremde Adressen weiter.
- Haben nimmt denselben Parameter beim Aufruf an, auch auf der Anmeldeseite: `https://haben.example.de/?modus=dunkel` speichert „Dunkel“ als Wahl im Browser und entfernt den Parameter aus der Adresse. Leitet Haben zuerst weiter, etwa ohne Anmeldung zur Anmeldeseite, geht der Modus mit. Andere Werte als `hell`, `dunkel` und `system` ignoriert Haben. Lass den Rücklink am besten auf die Startseite zeigen.
- Für Name, Adresse und Rahmen gelten die Regeln für [eigene Seiten](eigene-seiten.md). Ein Link auf den Hostnamen von Haben mit anderem Port bleibt im Menü, ist aber gesperrt. Bei einem ungültigen Link bricht der Start ab. Die Meldung nennt die Datei, den Eintrag und den Grund. `links[2].url` meint die Adresse im zweiten Abschnitt `[[links]]`.

Alle Zugänge (Inhaber, Steuerberatung, Angebote und Rechnungen) sehen diese Links nach der Anmeldung. Trage nur Adressen ein, die alle kennen dürfen. Die Links bleiben beim Instanzwechsel auf der jeweiligen Instanz.
