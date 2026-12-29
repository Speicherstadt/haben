---
title: "Fußzeile auf Rechnungen anpassen"
description: >-
  Eigene Spalten mit Platzhaltern in der Fußzeile, bündige Werte, Pflichtangaben auf der Rechnung und die
  Angaben einer GmbH oder UG.
---

# Fußzeile

Änderungen gelten für das, was ab dann erzeugt wird, auch für Mahnung, Auftragsbestätigung und Lieferschein zu älteren Belegen; schon festgeschriebene PDFs bleiben unverändert.

Unter **Einstellungen › Beleggestaltung › Fußzeile** schaltest du von der automatischen Fußzeile auf eigene Spalten um. Ab Werk setzt Haben sie aus den Firmendaten zusammen: Kontakt, Bank, Steuernummern und WEEE-Reg.-Nr., bei GmbH und UG dazu die Registerangaben.

Die Anschrift darin, auch in den Platzhaltern eigener Spalten, ist die [abweichende Postanschrift](einrichtung-firmendaten.md#abweichende-postanschrift), wenn eine eingetragen ist.

Schaltest du die eigene Fußzeile aus, bleiben deine Spalten gespeichert und sind beim Einschalten wieder da. Unten in der Karte siehst du, wie die Fußzeile auf der Rechnung steht, auch ohne eigene Spalten.

- Du wählst zwei bis vier Spalten mit je höchstens sechs Zeilen und schreibst freien Text mit Platzhaltern: `{firma}`, `{namenszusatz}`, `{adresszusatz}`, `{strasse}`, `{plz}`, `{ort}`, `{email}`, `{telefon}`, `{bank}`, `{kontoinhaber}`, `{iban}`, `{bic}`, `{steuernummer}`, `{ustid}`, `{weee}`, dazu aus dem [Markenprofil](beleggestaltung-marken.md#markenprofile) `{marke}` und `{website}`.

    `{email}`, `{telefon}` und die Bankangaben nennen die des Markenprofils, wenn es eigene hat.

    Jede Spalte hat dafür **{ } Platzhalter** mit dem Wert aus den Firmendaten, oder du tippst `{` wie in den [Belegtexten](rechnungen-platzhalter.md#platzhalter).
- Text lässt sich auszeichnen wie in den Belegtexten, nur ohne Listen: markieren und **F**, **K** oder **U** wählen, oder die Zeichen tippen (`*fett*`, `_kursiv_`, `__unterstrichen__`).

    Das gilt für deinen Text, auch um Platzhalter herum; Zeichen aus den Firmendaten bleiben wörtlich. Text in Backticks bleibt wörtlich wie in den [Belegtexten](rechnungen-texte.md#fett-kursiv-unterstrichen-und-listen).
- Fehlt der Wert zu einem Platzhalter, entfällt die ganze Zeile: Ohne Telefonnummer erscheint keine Zeile „Telefon“.
- Hat deine Firma einen Namenszusatz und keine Spalte nennt ihn, weder mit `{namenszusatz}` noch von Hand, weist die Karte darauf hin.
- `{weee}` setzt die WEEE-Reg.-Nr. aus den [Firmendaten](einrichtung-firmendaten.md#firmendaten) ein. Steht der Platzhalter nirgends, hängt Haben „WEEE-Reg.-Nr. …“ ans Ende der letzten Spalte, wenn die Firma eine Nummer hat, wie bei der Steuernummer.

    In der automatischen Fußzeile steht sie in der Spalte der Steuernummern.
- Eine leere Zeile bleibt als Abstand stehen, auch am Anfang einer Spalte, und zählt zu den sechs Zeilen. Leere Zeilen am Ende einer Spalte entfallen.
- Steuernummer oder USt-IdNr. muss auf der Rechnung stehen (§ 14 Abs. 4 Nr. 2 UStG). Haben speichert die Fußzeile nur, wenn `{steuernummer}` oder `{ustid}` vorkommt.
- Hat deine Firma die genannte Nummer nicht, setzt Haben die vorhandene ans Ende der letzten Spalte. Bei Reverse Charge und innergemeinschaftlicher Lieferung steht die USt-IdNr. immer auf der Rechnung (§ 14a UStG).
- Die Spalten sind gleich breit, solange jede Zeile hineinpasst. Braucht eine mehr Platz, etwa für die IBAN, geben die anderen ihn ab; schmaler als 25 mm wird keine.
- Reicht die Breite des Blatts nicht für alles, brechen Zeilen um, sehr lange Wörter wie E-Mail-Adressen auch im Wort; der untere Rand wächst mit. In der Randspalte von Elegant und Atelier wird die Zeile stattdessen kleiner gesetzt.
- Dein Text wird nicht übersetzt: Auf englischen Belegen steht er so, wie du ihn schreibst.

Mit **Werte bündig** beginnen die Werte einer Spalte an derselben Stelle. Trenne dafür Beschriftung und Wert mit einem senkrechten Strich; Leerzeichen davor und danach sind egal. Lange Werte brechen unter ihrem Anfang um.

```text
Tel.: | {telefon}
E-Mail: | {email}
IBAN | {iban}
```

- Je Zeile trennt der erste Strich; als Text schreibst du ihn `\|` oder in Backticks wie in den [Belegtexten](rechnungen-texte.md#fett-kursiv-unterstrichen-und-listen).
- In der Randspalte von Elegant und Atelier steht die Beschriftung über dem Wert, gesetzt wie die Angaben zum Beleg darüber. Reicht dort der Platz nicht, stehen Beschriftung und Wert in einer Zeile.
- Eigene Typst-Vorlagen bekommen die Zeilen in `footerRows` ([Feldvertrag](belegvorlagen-felder.md#felder)).

**Spalten ausrichten** stellt die Spalten **oben** (ab Werk) oder **unten** bündig, auch die der automatischen Fußzeile und die Registerangaben als Spalte. In der Randspalte von Elegant und Atelier stehen die Spalten untereinander, dort wirkt die Einstellung nicht.

### Pflichtangaben einer GmbH oder UG

Die Angaben nach [§ 35a GmbHG](rechnungen-festschreiben.md#pflichtangaben-einer-gmbh-oder-ug) setzt Haben selbst in den Fuß, oder du setzt sie mit Platzhaltern in deine Spalten:

- `{rechtsform}`, `{sitz}`, `{registergericht}`, `{registernummer}`, `{geschaeftsfuehrung}` und `{aufsichtsratsvorsitz}`.

    Steht einer drin, müssen alle drinstehen, sonst lässt sich die Fußzeile nicht speichern; die Meldung nennt die fehlenden. `{rechtsform}` bleibt leer, wenn der Firmenname sie schon nennt, `{aufsichtsratsvorsitz}` ohne Vorsitzenden des Aufsichtsrats; ihre Zeilen entfallen.
- **Registerangaben** wählt, wo Haben sie selbst setzt: **Wie im Layout** (Klar in der Fassung „Klassisch“ als Zeile darunter, die übrigen als Spalte), **Als Spalte** oder **Als Zeile darunter**, auch in Klassisch; in der Randspalte von Elegant und Atelier stehen sie immer unter den übrigen Angaben.

    Die Einstellung steht nur da, wenn die Firma Registerangaben hat, also nicht beim Einzelunternehmen. Stehen die Platzhalter in deiner Fußzeile, gilt deren Stelle, und die Einstellung ist aus.
- Als Spalte zählen sie zu den höchstens vier Spalten, mit eigener Fußzeile bleiben also drei; als Zeile nicht.
- Wird die Rechtsform später zur GmbH, setzt Haben die Angaben selbst, solange nicht alle Platzhalter in der Fußzeile stehen.
