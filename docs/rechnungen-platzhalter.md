---
title: "Platzhalter in Texten, E-Mails und Mahnungen"
description: >-
  Platzhalter wie {betrag}, {faellig} oder {anrede} in Kopf- und Fußtext, E-Mail-Vorlagen und Mahnungen einsetzen: alle Werte in einer Tabelle.
---

# Platzhalter

Platzhalter setzt du in [Textbausteine](rechnungen-texte.md), E-Mails und Mahnungen ein; Haben füllt sie mit den Werten des Belegs.

## Wo Platzhalter gelten

Haben setzt diese Platzhalter in Kopf- und Fußtext von Rechnung, Angebot und Auftragsbestätigung ein (bei Rechnung und Angebot in Vorschau, Entwurfs-PDF und beim Festschreiben, bei der Auftragsbestätigung beim Festschreiben und beim Abruf; im Entwurf bleiben sie stehen) und in den [E-Mail-Vorlagen](rechnungen-versenden.md#vorlagen).

In Einleitung und Schluss einer Mahnung gelten `{ansprechpartner}` und `{kundennummer}`. Nach dem Ersetzen muss die Einleitung noch Text enthalten. Lieferscheine haben keine Platzhalter.

## Platzhalter einsetzen

- **{ } Platzhalter** rechts über dem Feld öffnet die Platzhalter, die dieses Feld kennt, nach Gruppen.

    Im Beleg steht neben jedem sein Wert, etwa die Fälligkeit, ohne Wert „noch leer“. Ein Klick setzt ihn an die Stelle, an der du zuletzt im Feld warst.
- Tippst du `{`, erscheint dieselbe Liste an der Schreibmarke.

    Weitere Buchstaben filtern, `Enter` oder `Tab` setzt ein und schließt die Klammer, `Esc` lässt das Getippte stehen.
- Bei Textbausteinen sowie im Kopf- und Fußtext weist Haben unter dem Feld auf unbekannte Platzhalter hin. Du kannst den Text trotzdem speichern.

## Alle Platzhalter

| Platzhalter | Wert | gilt in |
| --- | --- | --- |
| `{art}` | Rechnung, Abschlagsrechnung, Schlussrechnung, Stornorechnung, Rechnungskorrektur, Gutschrift (eine [erhaltene](rechnungen-fremdsystem-kunden.md#erhaltene-gutschrift)), Angebot bzw. Auftragsbestätigung | Textbaustein, E-Mail (Rechnung, Mahnung, Ratenzahlung) |
| `{nummer}` | Nummer des Belegs, bei der Auftragsbestätigung auf Abruf die des Angebots; im Entwurf die voraussichtliche bzw. „ENTWURF“ | Textbaustein, E-Mail |
| `{datum}` | Rechnungs-, Angebots- bzw. Bestätigungsdatum (Auftragsbestätigung auf Abruf: Tag der Annahme), bei der [Übersicht offener Rechnungen](rechnungen-raten.md#offene-rechnungen-senden) der Tag des Versands | Textbaustein, E-Mail |
| `{betrag}` | Gesamtbetrag brutto; bei der Schlussrechnung nach Abzug der Abschläge, bei Mahnungen der offene Betrag mit Gebühren und Zinsen, bei der Übersicht die Summe je Währung, bei der Ratenzahlung die Summe der Raten; beim Angebot zählen laufende Positionen nicht, hat es nur solche, steht statt des Betrags „Laufende Leistungen, monatlich“ (je Intervall) | Textbaustein, E-Mail |
| `{faellig}` | Fälligkeit (nur Rechnung) | Textbaustein, E-Mail |
| `{gueltig}` | gültig bis (nur Angebot) | Textbaustein, E-Mail |
| `{angebotsnummer}`, `{angebotsdatum}` | Nummer und Datum des Angebots zur Auftragsbestätigung, ohne Angebot leer | E-Mail (Auftragsbestätigung) |
| `{kunde}`, `{firma}` | Name des Kunden, dein Firmenname | Textbaustein, E-Mail |
| `{marke}` | Marke aus dem [Markenprofil](beleggestaltung-marken.md#markenprofile) des Belegs, ohne Marke dein Firmenname | E-Mail |
| `{kundennummer}` | Kundennummer aus dem Beleg bzw. der Rechnung, [siehe unten](#kundennummer-und-ansprechpartner). | Textbaustein, Mahnung, E-Mail, **Einstellungen › Belegtexte › Zahlung per Überweisung** und **Schlusssatz der Auftragsbestätigung** |
| `{ansprechpartner}` | Name des am Beleg gewählten Ansprechpartners, [siehe unten](#kundennummer-und-ansprechpartner). | Textbaustein, Mahnung, E-Mail |
| `{anrede}` | Persönliche [Anrede](#anrede) der gewählten Person oder des Kontakts. | Textbaustein |
| `{leistungszeitraum}` | Leistungszeitraum oder Leistungsdatum | Textbaustein |
| `{iban}`, `{bic}` | IBAN und BIC des [Zahlungskontos](rechnungen-zahlungswege.md#zahlungskonto) der Rechnung | Textbaustein |
| `{zahlbar}` | „, zahlbar bis zum …“ samt Skontofristen bei Rechnungen mit positivem Betrag und Zahlungsart Überweisung; bei Lastschrift und „Bereits bezahlt“ leer | E-Mail |
| `{zahlungslink}` | [Zahlungslink](rechnungen-zahlungswege.md#zahlungslink) mit eingesetztem Betrag, [siehe unten](#zahlungslink). | E-Mail (Rechnung, Mahnung) |
| `{absender}` | Name der Person, die das Versandformular öffnet. Bei automatischem Versand, ohne Namen oder mit einer E-Mail-Adresse als Namen bleibt der Wert leer. | E-Mail |
| `{stufe}`, `{frist}` | Mahnstufe und neue Zahlungsfrist (nur Mahnungen) | E-Mail |
| `{anzahl}` | Anzahl der offenen Rechnungen (Übersicht offener Rechnungen) bzw. der Raten ([Ratenzahlung](rechnungen-raten.md#ratenzahlung)) | E-Mail |
| `{termin}` | Termin der ersten Rate (nur Ratenzahlung) | E-Mail |

Die Vorlage der Übersicht offener Rechnungen kennt nur `{datum}`, `{betrag}`, `{anzahl}`, `{kunde}`, `{firma}`, `{marke}` und `{absender}`.

## Kundennummer und Ansprechpartner

- **`{kundennummer}`:** Kundennummer aus dem Beleg, bei Mahnungen aus der Rechnung. Fehlt die Nummer im Beleg, bleibt der Wert leer.
- **`{ansprechpartner}`:** Name des am Beleg gewählten Ansprechpartners beim Kunden. Mahnungen übernehmen ihn aus der Rechnung. Ohne Auswahl bleibt der Wert leer.

## Anrede

`{anrede}` ist die persönliche Anrede der am Beleg gewählten Person, so wie du sie am [Ansprechpartner](kontakte-ansprechpartner.md#ansprechpartner) eingetragen hast, etwa „Sehr geehrte Frau Muster“. Ohne gewählte Person gilt die Anrede am [Kontakt](kontakte-felder.md#anrede).

Ist dort oder an der gewählten Person keine eingetragen, steht „Guten Tag“; Haben leitet sie nie aus dem Namen ab.

## Zahlungslink

`{zahlungslink}` ist immer der gerade in den Firmendaten eingetragene. Er bleibt leer, wo es [keinen gibt](rechnungen-zahlungswege.md#zahlungslink), und in der Rechnungsmail bei Lastschrift, „Bereits bezahlt“, Storno, Korrektur und Abtretung.

## Beispiel

„Bitte überweisen Sie {betrag} bis zum {faellig} auf das Konto {iban}.“

Mit `{anrede}, vielen Dank für Ihren Auftrag.` beginnt die Einleitung für Frau Muster mit „Sehr geehrte Frau Muster, vielen Dank für Ihren Auftrag.“

Wechselst du im Entwurf den Ansprechpartner, wechselt die Anrede mit. In wiederkehrenden Rechnungen gilt die Person aus der Vorlage, ohne sie die Anrede am Kontakt.

Kopien und die Rechnung aus einem Angebot übernehmen die Platzhalter, nicht die Werte. [Wiederkehrende Rechnungen](rechnungen-wiederkehrend.md#wiederkehrende-rechnungen) haben zusätzlich eigene.
