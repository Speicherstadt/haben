---
title: "Eigene Layouts hochladen, Pakete und Schriften"
description: >-
  Layouts hochladen und zuordnen: was Haben dabei prüft, wie du Typst-Pakete freigibst und eigene Schriften
  mit passender Lizenz verwendest.
---

# Hochladen und zuordnen

> **Keine Gewähr.** Für eigene Layouts übernimmt Haben keine Gewähr. Die Prüfung beim Hochladen findet nur Offensichtliches. Wer ein Layout hochlädt, ist selbst dafür verantwortlich, dass es alle Angaben richtig zeigt und die Belege den gesetzlichen Anforderungen genügen.

Unter **Einstellungen › Beleggestaltung › Layouts**:

- **Hochladen:** Name, Art (Belege oder Mahnung) und die `.typ`-Datei, bis 256 KB. Haben prüft dann:
    - ob der Quelltext jedes Pflichtfeld nennt (Spalte „Pflicht im Layout“ in den [Feldern](belegvorlagen-felder.md#felder)), etwa `taxNote` für den Hinweis bei Reverse Charge,
    - ob jedes Beispiel seiner Art (darunter Entwurf, 40 Positionen, Fremdwährung, Kleinunternehmer, Storno, Lieferschein) ein PDF in höchstens 5 Sekunden und mit höchstens 1 GB Arbeitsspeicher ergibt,
    - ob das PDF die Pflichtangaben zeigt: Absender mit Anschrift, Empfänger, Bezeichnung, Nummer und Daten, Positionen, Summen mit Umsatzsteuer und Steuersatz, Hinweis ohne Steuerausweis, Skonto, auf Rechnungen Steuernummer oder USt-IdNr., bei Storno den Bezug auf die Rechnung, bei GmbH und UG die Angaben nach § 35a GmbHG, im Entwurf auf jeder Seite „ENTWURF“,
    - ob die Angabe des Layouts über [Optionen und Stellen des Logos](#optionen-und-stellen-des-logos) stimmt, falls es eine hat.

    Fehlt etwas oder stimmt es nicht, wird nichts gespeichert, und die Meldung nennt den Grund. Der Betreiber kann Anzahl und Speicher eigener Layouts begrenzen ([Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen)).

- **Zuordnen:** wie unter [Layouts](beleggestaltung-layouts.md#layouts). Storno und Korrektur folgen der Rechnung, Mahnungen brauchen ein Layout der Art Mahnung. Das gilt für alles, was ab dann erzeugt wird, auch für Entwürfe und die Vorschau; festgeschriebene Belege behalten ihr PDF.
- **Einstellungen, die das Layout nicht verwendet:** Unter Logo und Blatt, Briefpapier, Akzentfarbe und Fußzeile ist eine Einstellung aus, wenn kein zugeordnetes Layout ihr Feld nennt, etwa der GiroCode ohne `qr`; der Hinweis darunter nennt Layout und Feld ([Einstellungen der Gestaltung](belegvorlagen-felder.md#einstellungen-der-gestaltung)).
- **Ersetzen, umbenennen, löschen:** Ersetzen prüft wie das Hochladen. Nach dem Löschen gilt dort, wo das Layout zugeordnet war, das eingebaute Layout Klar; machte das die [Pflichtangaben einer GmbH](beleggestaltung-fusszeile.md#pflichtangaben-einer-gmbh-oder-ug) zur fünften Spalte, lehnt Haben das Löschen ab.
- **Fehler beim Erzeugen:** Lässt sich ein zugeordnetes Layout nicht setzen, etwa nach einem Update von Typst, meldet Haben das mit dem Namen des Layouts und fällt nicht still auf ein eingebautes zurück; wähle dann ein anderes Layout. Fehlt nur ein [Zeichen](rechnungen-festschreiben.md#zeichen-die-haben-nicht-drucken-kann), nennt Haben dieses statt des Layouts; ändere dann den Text, oder das Layout, wenn es das Zeichen selbst druckt.

## Optionen und Stellen des Logos

Ein eigenes Layout kann Optionen anbieten und sagen, an welchen Stellen es das Logo setzt, mit genau einer solchen Angabe:

```typst
#metadata((
  logo: ("links", "rechts"),
  optionen: (
    (id: "fuss", name: "Fuß", werte: ((id: "unten", name: "Unten"), (id: "seite", name: "Seitlich"))),
  ),
)) <haben-layout>
```

- **`logo`:** Die Stellen, die fehlen, sind neben der Vorschau ausgegraut, in den Einstellungen erst, wenn sie auf keinem Beleg mehr gehen; ein Hinweis nennt das Layout. Ist eine davon noch gespeichert, steht das Logo an der ersten Stelle der Liste.
- **`optionen`:** Höchstens drei mit je höchstens drei Werten; keine zwei Optionen und keine zwei Werte einer Option haben dieselbe ID. Du wählst sie wie bei den [eingebauten](beleggestaltung-layouts.md#layouts); das Layout liest die Wahl aus `look.options`. Ist ein gewählter Wert gesperrt oder fehlt er nach dem Ersetzen, gilt der erste wählbare.
- **`wenn`** an einem Wert bindet ihn an eine frühere Option, etwa `wenn: (fuss: ("unten",))`. **`logo`** an einem Wert ersetzt die Stellen des Layouts, solange der Wert gilt.
- Haben prüft nur die Form der Angabe, nicht, ob sich das Layout daran hält.
- Ohne die Angabe hat das Layout keine Optionen, und das Logo richtet sich nach den [Feldern im Quelltext](belegvorlagen-felder.md#einstellungen-der-gestaltung).

## Pakete

Ein Layout darf Typst-Pakete aus `@preview` mit fester Version importieren, nur nach deiner Freigabe:

- Beim Hochladen lädt Haben die Pakete samt Abhängigkeiten aus Typst Universe (`packages.typst.org`), nennt sie mit Version und fragt nach. Gespeichert wird erst nach der Bestätigung, beim Layout und im Backup.
- Gesetzt wird immer ohne Netz; das Festschreiben hängt nie an einem fremden Server.
- Ändert sich der Quelltext, fragt Haben erneut.
- Fehlen die Pakete, etwa nach einer Wiederherstellung der Datenbank ohne das Volume, zeigt die Liste das an. **Pakete neu laden** holt sie; bis dahin lässt sich mit dem Layout nichts erzeugen.
- Haben begrenzt Größe und Zahl der Pakete (höchstens 20 je Layout, zusammen 50 MB entpackt) und nimmt nur Archive an, die genau das verlangte Paket enthalten. Ein Paketname, der erst beim Setzen zusammengesetzt wird, ist nie freigegeben.

## Eigene Schriften

Neben den eingebauten Schriften kann ein eigenes Layout eigene verwenden, etwa die Hausschrift. Unter **Einstellungen › Beleggestaltung › Layouts › Eigene Schriften**:

- **Hochladen:** je Schnitt eine OTF- oder TTF-Datei bis 5 MB, höchstens 20 Dateien und zusammen 50 MB; alle Schnitte einer Familie gehen auf einmal. WOFF und Schriftsammlungen (`.ttc`) gehen nicht.

    Die Liste zeigt die Familie so, wie Typst sie findet; im Layout nennst du genau diese, etwa `#set text(font: "Hausschrift")`. Sie gilt für alle eigenen Layouts.
- **Lizenz:** Haben bettet die Schrift in jedes PDF ein, das sie verwendet (PDF/A verlangt das). Beim Hochladen bestätigst du, dass die Lizenz das erlaubt; die Verantwortung liegt bei dir.

    Freie Schriften (SIL Open Font License) erlauben es, gekaufte brauchen oft eine eigene Lizenz für Server oder Dokumente. Verbietet die Datei selbst das Einbetten ([OpenType-Spezifikation](https://learn.microsoft.com/typography/opentype/spec/os2#fstype)), lehnt Haben sie ab.
- **Fehlende Schriften:** Nennt ein Layout eine Familie, die es nicht gibt, setzt Typst eine Ersatzschrift; Haben zeigt das nach dem Hochladen des Layouts und über der Vorschau an. Ein Layout lässt sich also vor seiner Schrift hochladen.
- **Löschen:** einzeln oder mit **Alle … Schriften löschen**. Vorher nennt Haben die eigenen Layouts, die eine Familie dann nicht mehr fänden. Festgeschriebene Belege behalten ihr PDF.

Die Schriften gehen mit [Einstellungen exportieren](einrichtung-echtbetrieb.md) in die neue Instanz.
