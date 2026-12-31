---
title: "Belegvorlagen: alle Felder des Feldvertrags"
description: >-
  Welche Daten Haben einem eigenen Layout für Belege und Mahnungen übergibt und welche Felder ein Layout
  nennen muss: Feldvertrag Version 1.
---

# Felder

Feldvertrag Version 1. Ein Feld mit „Immer da: nein“ kann fehlen; in Typst mit `d.at("feld", default: none)` lesen.

<!-- feldvertrag:anfang (bun scripts/feldvertrag/schreiben.ts) -->

### Beleg: Rechnung, Storno, Korrektur, Angebot, Auftragsbestätigung, Lieferschein

| Feld | Typ | Immer da | Pflicht im Layout | Bedeutung |
| --- | --- | --- | --- | --- |
| `docTitle` | `string` | ja |  | Titel des PDF-Dokuments, z. B. „Rechnung 2026-001“ |
| `author` | `string` | ja |  | Verfasser im PDF, der Firmenname |
| `authorAddition` | `string` | nein |  | Namenszusatz der Firma, z. B. „Inh. Max Mustermann“, klein unter author im Briefkopf; fehlt ohne |
| `title` | `string` | ja | ja | Überschrift auf dem Blatt, z. B. „Rechnung“ oder „Angebot“ |
| `reference` | `null \| string` | ja | ja | Bezugszeile unter der Überschrift, etwa auf die stornierte Rechnung |
| `senderLine` | `string` | ja | ja | Kleine Absenderzeile über dem Anschriftfeld |
| `sender` | `object` | ja |  | Absender mit den Angaben des Markenprofils, das der Beleg nutzt (Einstellungen › Beleggestaltung › Markenprofile) |
| `sender.name` | `string` | ja |  | Firmenname aus den Firmendaten, wie in author |
| `sender.brand` | `null \| string` | ja |  | Marke des Markenprofils, z. B. für einen Schriftzug im Briefkopf; null ohne |
| `sender.email` | `string` | ja |  | E-Mail-Adresse, die des Markenprofils oder aus den Firmendaten |
| `sender.phone` | `null \| string` | ja |  | Telefonnummer, die des Markenprofils oder aus den Firmendaten; null ohne |
| `sender.website` | `null \| string` | ja |  | Website des Markenprofils; null ohne |
| `recipient` | `string[]` | ja | ja | Anschrift des Empfängers, eine Zeile je Eintrag |
| `meta` | `object[]` | ja | ja | Angaben rechts neben der Anschrift: Nummer, Datum, Leistungsdatum, Kundennummer, Referenzen |
| `meta[].label` | `string` | ja |  | Bezeichnung, links |
| `meta[].value` | `string` | ja |  | Wert, rechts |
| `meta[].group` | `"kerndaten" \| "referenz"` | ja |  | „kerndaten“ bei den Kerndaten (Nummer, Datum, Leistungsdatum, Kundennummer, Bestellung des Kunden …), „referenz“ bei weiteren Referenzen (Vertrag, Projekt, unser Auftrag, Lieferschein, Wareneingang, Ausschreibung, Abrechnungsobjekt, Buchungsreferenz, Leitweg-ID …), die ein Layout gesondert setzen kann |
| `payment` | `null \| string` | ja | ja | Satz zur Zahlung, etwa Fälligkeit, Skonto oder Lastschrift |
| `qr` | `null \| string` | nein |  | GiroCode als SVG; null oder fehlt, wenn keiner gedruckt wird |
| `paymentLink` | `null \| string` | nein |  | Zahlungslink aus den Firmendaten mit eingesetztem Betrag, etwa für link(); null oder fehlt, wenn keiner gedruckt wird |
| `paymentLinkQr` | `null \| string` | nein |  | Zahlungslink als QR-Code (SVG); null oder fehlt wie paymentLink |
| `paymentLinkLabel` | `null \| string` | nein |  | Beschriftung zum Zahlungslink, z. B. „Bezahlen per PayPal“; null oder fehlt ohne Zahlungslink |
| `totalAmount` | `integer` | nein |  | Gesamtbetrag als Zahl in Cent der Währung des Belegs, wie totals.gross.value bzw. auf der Mahnung total.value: 123450 für 1.234,50 €; fehlt auf dem Lieferschein |
| `footer` | `string[][]` | ja | ja | Spalten der Fußzeile, je Spalte die Zeilen als Text; eine leere Zeile der eigenen Fußzeile ist ein leerer Text und bleibt als Abstand stehen |
| `footerFormatted` | `null \| object[][][]` | ja | ja | Eigene Fußzeile mit Auszeichnungen, je Spalte und Zeile; eine leere Zeile ist ein Abschnitt mit leerem Text; null bei der automatischen Fußzeile |
| `footerFormatted[][][].text` | `string` | ja |  | Text des Abschnitts |
| `footerFormatted[][][].bold` | `boolean` | ja |  | fett |
| `footerFormatted[][][].italic` | `boolean` | ja |  | kursiv |
| `footerFormatted[][][].underline` | `boolean` | ja |  | unterstrichen |
| `footerRows` | `object[][]` | nein |  | Eigene Fußzeile je Spalte und Zeile, wenn die Werte bündig stehen (Einstellung „Werte bündig“). footer und footerFormatted enthalten dieselben Zeilen als fortlaufenden Text |
| `footerRows[][].label` | `object[]` | nein |  | Beschriftung einer Zeile mit bündigem Wert. Fehlt bei einer Zeile über die ganze Spaltenbreite |
| `footerRows[][].label[].text` | `string` | ja |  | Text des Abschnitts |
| `footerRows[][].label[].bold` | `boolean` | ja |  | fett |
| `footerRows[][].label[].italic` | `boolean` | ja |  | kursiv |
| `footerRows[][].label[].underline` | `boolean` | ja |  | unterstrichen |
| `footerRows[][].runs` | `object[]` | ja |  | Rechter Wert, wenn label vorhanden ist, sonst Inhalt über die ganze Spaltenbreite |
| `footerRows[][].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `footerRows[][].runs[].bold` | `boolean` | ja |  | fett |
| `footerRows[][].runs[].italic` | `boolean` | ja |  | kursiv |
| `footerRows[][].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `legal` | `null \| string` | ja | ja | Pflichtangaben einer GmbH oder UG (§ 35a GmbHG) in einer Zeile, Angaben getrennt durch „ · “; null ohne und wenn sie über ihre Platzhalter schon in der eigenen Fußzeile (footer) stehen |
| `accent` | `string` | ja |  | Akzentfarbe #RRGGBB |
| `palette` | `object` | ja |  | Grautöne #RRGGBB, aus der Akzentfarbe abgeleitet |
| `palette.ink` | `string` | ja |  | Text |
| `palette.muted` | `string` | ja |  | Beschriftungen |
| `palette.rule` | `string` | ja |  | Linien |
| `look` | `object` | ja |  | Einstellungen der Gestaltung |
| `look.logoHeight` | `number` | ja |  | Größte Höhe des Logos in mm |
| `look.logoWidth` | `number` | ja |  | Größte Breite des Logos in mm |
| `look.logoLeft` | `boolean` | ja |  | Logo links; false bei „rechts“ und „mitte“, look.logoPosition nennt alle drei |
| `look.logoPosition` | `"links" \| "mitte" \| "rechts"` | ja |  | Stelle des Logos im Briefkopf |
| `look.foldMarks` | `boolean` | ja |  | Falz- und Lochmarken drucken |
| `look.backgroundPages` | `"erste" \| "alle"` | ja |  | Briefpapier nur auf der ersten oder auf allen Seiten |
| `look.marginLeft` | `number` | nein |  | Linker Rand des Inhalts in mm von der Blattkante, wenn neben dem Briefpapier eigene Ränder gelten; fehlt sonst (üblich sind 25) |
| `look.marginRight` | `number` | nein |  | Rechter Rand des Inhalts in mm von der Blattkante, wie look.marginLeft; fehlt sonst (üblich sind 20) |
| `look.legalPosition` | `"layout" \| "spalte" \| "zeile"` | nein |  | Stelle von legal im Fuß: „spalte“ als eigene Spalte neben footer, je Angabe eine Zeile; „zeile“ als Zeile unter den Spalten; „layout“, wie es das Layout vorsieht. Eingebaute Layouts bekommen die Stelle aufgelöst, außer mit Randspalte (Elegant, Atelier): Die setzt legal immer selbst und bekommt die Wahl, wie sie ist |
| `look.footerAlign` | `"oben" \| "unten"` | nein |  | Spalten von footer oben oder unten bündig, für alle gemeinsam; bei „unten“ stehen die letzten Zeilen auf einer Linie. Gilt auch für die Spalte aus legal; eine Randspalte, die die Spalten untereinander setzt, braucht es nicht |
| `look.options` | `object` | nein |  | Gewählte Optionen des Layouts, schon aufgelöst, etwa { fuss: „rechts“ }; bei einem eigenen die aus seiner Angabe `<haben-layout>`, leer ohne |
| `font` | `object` | ja |  | Gewählte Schrift; Familien, wie Typst sie nennt |
| `font.regular` | `string` | ja |  | Familie für normalen Text |
| `font.medium` | `string` | ja |  | Familie für mittelfett |
| `font.semibold` | `string` | ja |  | Familie für halbfett |
| `logo` | `string` | nein |  | Dateiname des Logos neben der Vorlage, z. B. logo.png; fehlt ohne Logo |
| `background` | `string` | nein |  | PNG/JPEG-Dateiname neben der Vorlage; PDF-Briefpapier wird nach Typst unterlegt |
| `draft` | `string` | nein | ja | Vermerk über jeder Seite, wenn es ein Entwurf ist, z. B. „ENTWURF“; fehlt sonst |
| `qrPlaceholder` | `null \| string` | nein |  | Entwurf: Text im Platzhalter an der Stelle des GiroCodes; null ohne GiroCode |
| `paymentLinkPlaceholder` | `null \| string` | nein |  | Entwurf: Text im Platzhalter an der Stelle des QR-Codes zum Zahlungslink; null ohne |
| `labels` | `object` | ja |  | Beschriftungen in der Sprache des Belegs |
| `labels.columns` | `object` | ja |  | Köpfe der Positionstabelle in der Sprache des Belegs |
| `labels.columns.pos` | `string` | ja |  | Kopf der Spalte Position |
| `labels.columns.itemNumber` | `string` | ja |  | Kopf der Spalte Artikelnummer |
| `labels.columns.description` | `string` | ja |  | Kopf der Spalte Bezeichnung |
| `labels.columns.quantity` | `string` | ja |  | Kopf der Spalte Menge |
| `labels.columns.unitPrice` | `string` | ja |  | Kopf der Spalte Einzelpreis |
| `labels.columns.vat` | `string` | ja |  | Kopf der Spalte Steuersatz |
| `labels.columns.net` | `string` | ja |  | Kopf der Spalte Betrag |
| `labels.page` | `string[]` | ja |  | Teile von „Seite x von y“, z. B. ["Seite", "von"] |
| `labels.notInTotal` | `string` | nein |  | Angebot: Hinweis unter dem Betrag optionaler und alternativer Positionen, z. B. „nicht in der Angebotssumme“; fehlt sonst |
| `deliveryAddress` | `null \| object` | nein |  | Lieferanschrift, wenn sie von der des Empfängers abweicht, sonst null oder fehlt; steht auch als Zeile in meta (Gruppe „referenz“) |
| `deliveryAddress.label` | `string` | ja |  | Beschriftung, z. B. „Lieferanschrift“ |
| `deliveryAddress.lines` | `string[]` | ja |  | Name und Anschrift, je Zeile ein Eintrag |
| `itemNumbers` | `boolean` | ja |  | Spalte Artikelnummer zeigen |
| `hideVatColumn` | `boolean` | nein |  | Spalte Steuersatz weglassen (ein einziger Satz, abgewählt); fehlt auf dem Lieferschein |
| `lines` | `object[]` | ja | ja | Positionen |
| `lines[].image` | `string` | nein |  | Angebot: Dateiname des Artikelbilds neben der Vorlage, z. B. position-1.png; PNG oder JPEG, je Seite höchstens 800 Pixel, auch im Hochformat. Fehlt ohne Bild und auf allen anderen Belegen |
| `lines[].heading` | `string` | nein |  | Überschrift über der Position, als eigene Zeile davor; gegliedert nummeriert mit der Nummer der Gruppe davor, z. B. „2. Website“; fehlt ohne |
| `lines[].pos` | `string` | ja |  | Positionsnummer, gegliedert nummeriert z. B. „2.1“ |
| `lines[].itemNumber` | `string` | ja |  | Artikelnummer; leer ohne |
| `lines[].description` | `string` | ja | ja | Bezeichnung |
| `lines[].detail` | `null \| string` | ja |  | Text zur Position ohne Auszeichnungszeichen; null ohne |
| `lines[].detailFormatted` | `null \| object[]` | ja |  | Text zur Position mit Auszeichnungen; null ohne |
| `lines[].detailFormatted[].text` | `string` | ja |  | Text des Abschnitts |
| `lines[].detailFormatted[].bold` | `boolean` | ja |  | fett |
| `lines[].detailFormatted[].italic` | `boolean` | ja |  | kursiv |
| `lines[].detailFormatted[].underline` | `boolean` | ja |  | unterstrichen |
| `lines[].detailBlocks` | `null \| object[]` | ja |  | Text zur Position in Absätzen und Listen; null ohne |
| `lines[].detailBlocks[].kind` | `"paragraph" \| "list"` | ja |  | „paragraph“ für einen Absatz, „list“ für eine Liste |
| `lines[].detailBlocks[].runs` | `object[]` | nein |  | Absatz: Text mit Auszeichnungen, Zeilenumbrüche und Leerzeilen wie eingegeben; fehlt bei einer Liste |
| `lines[].detailBlocks[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `lines[].detailBlocks[].runs[].bold` | `boolean` | ja |  | fett |
| `lines[].detailBlocks[].runs[].italic` | `boolean` | ja |  | kursiv |
| `lines[].detailBlocks[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `lines[].detailBlocks[].ordered` | `boolean` | nein |  | Liste: nummeriert; false bei einer Aufzählung; fehlt beim Absatz |
| `lines[].detailBlocks[].items` | `object[]` | nein |  | Liste: die Punkte; fehlt beim Absatz |
| `lines[].detailBlocks[].items[].marker` | `string` | ja |  | Zeichen vor dem Punkt, fertig gesetzt: „•“ oder die eingegebene Nummer mit Punkt, z. B. „10.“ |
| `lines[].detailBlocks[].items[].runs` | `object[]` | ja |  | Text des Punkts mit Auszeichnungen |
| `lines[].detailBlocks[].items[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `lines[].detailBlocks[].items[].runs[].bold` | `boolean` | ja |  | fett |
| `lines[].detailBlocks[].items[].runs[].italic` | `boolean` | ja |  | kursiv |
| `lines[].detailBlocks[].items[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `lines[].quantity` | `string` | ja | ja | Menge mit Einheit, z. B. „8 Std.“ |
| `lines[].unitPrice` | `string` | ja |  | Einzelpreis; leer auf dem Lieferschein und bei ausgeblendetem Preis |
| `lines[].rate` | `string` | ja | ja | Steuersatz, z. B. „19 %“; „–“ ohne Steuerausweis, leer auf dem Lieferschein |
| `lines[].net` | `string` | ja | ja | Betrag der Zeile, bei Bruttopreisen brutto; leer auf dem Lieferschein und bei ausgeblendetem Preis |
| `lines[].discount` | `null \| string` | nein |  | Rabatt der Position als Satz, z. B. „abzüglich 10 % Rabatt (95,00 €)“; null ohne und bei ausgeblendetem Preis |
| `lines[].tag` | `string` | nein |  | Angebot: Kennzeichen über der Bezeichnung mit dem Hinweis, etwa „Optional, nicht in der Angebotssumme“ oder „Alternative zu Pos. 1, nicht in der Angebotssumme“ |
| `lines[].kind` | `"optional" \| "alternative"` | nein |  | Angebot: Art der Position; fehlt bei einer regulären Position, die zur Summe zählt. Eine Alternative steht unter ihrer Hauptposition, `pos` trägt deren Nummer mit Buchstaben (1a) |
| `lines[].kindLabel` | `string` | nein |  | Angebot: kurze Kennzeile über der Bezeichnung, etwa „Optional“ oder „Alternative zu Pos. 1“, für Layouts, die labels.notInTotal am Betrag zeigen; fehlt wie kind bei einer regulären Position |
| `lines[].textAfter` | `string` | nein |  | Textzeile als eigene Zeile nach der Position, vor einer Zwischensumme, ohne Nummer, Menge und Preis; Text wie eingegeben, samt Auszeichnungszeichen, zum Setzen textAfterFormatted oder textAfterBlocks; fehlt ohne |
| `lines[].textAfterFormatted` | `object[]` | nein |  | Textzeile nach der Position mit Auszeichnungen; fehlt ohne |
| `lines[].textAfterFormatted[].text` | `string` | ja |  | Text des Abschnitts |
| `lines[].textAfterFormatted[].bold` | `boolean` | ja |  | fett |
| `lines[].textAfterFormatted[].italic` | `boolean` | ja |  | kursiv |
| `lines[].textAfterFormatted[].underline` | `boolean` | ja |  | unterstrichen |
| `lines[].textAfterBlocks` | `object[]` | nein |  | Textzeile nach der Position in Absätzen und Listen; fehlt ohne |
| `lines[].textAfterBlocks[].kind` | `"paragraph" \| "list"` | ja |  | „paragraph“ für einen Absatz, „list“ für eine Liste |
| `lines[].textAfterBlocks[].runs` | `object[]` | nein |  | Absatz: Text mit Auszeichnungen, Zeilenumbrüche und Leerzeilen wie eingegeben; fehlt bei einer Liste |
| `lines[].textAfterBlocks[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `lines[].textAfterBlocks[].runs[].bold` | `boolean` | ja |  | fett |
| `lines[].textAfterBlocks[].runs[].italic` | `boolean` | ja |  | kursiv |
| `lines[].textAfterBlocks[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `lines[].textAfterBlocks[].ordered` | `boolean` | nein |  | Liste: nummeriert; false bei einer Aufzählung; fehlt beim Absatz |
| `lines[].textAfterBlocks[].items` | `object[]` | nein |  | Liste: die Punkte; fehlt beim Absatz |
| `lines[].textAfterBlocks[].items[].marker` | `string` | ja |  | Zeichen vor dem Punkt, fertig gesetzt: „•“ oder die eingegebene Nummer mit Punkt, z. B. „10.“ |
| `lines[].textAfterBlocks[].items[].runs` | `object[]` | ja |  | Text des Punkts mit Auszeichnungen |
| `lines[].textAfterBlocks[].items[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `lines[].textAfterBlocks[].items[].runs[].bold` | `boolean` | ja |  | fett |
| `lines[].textAfterBlocks[].items[].runs[].italic` | `boolean` | ja |  | kursiv |
| `lines[].textAfterBlocks[].items[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `lines[].subtotal` | `object` | nein |  | Zwischensumme als eigene Zeile nach der Position: Summe der Beträge seit der vorigen, auch ausgeblendeter; fehlt ohne und auf dem Lieferschein |
| `lines[].subtotal.label` | `string` | ja |  | Bezeichnung, links |
| `lines[].subtotal.value` | `string` | ja |  | Wert, rechts |
| `totals` | `null \| object` | ja | ja | Summenblock; null auf dem Lieferschein und beim Angebot nur mit laufenden Positionen |
| `totals.rows` | `object[]` | ja |  | Zeilen über dem Gesamtbetrag: Rabatt, Summe netto, Umsatzsteuer je Satz, ggf. Kaution; leer, wenn nur der Gesamtbetrag bleibt (ohne Umsatzsteuer, bei Bruttopreisen ohne Rabatt) |
| `totals.rows[].label` | `string` | ja |  | Bezeichnung, links |
| `totals.rows[].value` | `string` | ja |  | Wert, rechts |
| `totals.gross` | `object` | ja |  | Gesamtbetrag |
| `totals.gross.label` | `string` | ja |  | Bezeichnung, links |
| `totals.gross.value` | `string` | ja |  | Wert, rechts |
| `totals.included` | `null \| object` | nein |  | Bruttopreise: enthaltenes Netto und Umsatzsteuer je Satz; null bei Nettopreisen |
| `totals.included.label` | `string` | ja |  | Überschrift, z. B. „darin enthalten“ |
| `totals.included.rows` | `object[]` | ja |  | Enthaltenes Netto und Umsatzsteuer je Satz, ggf. Kaution |
| `totals.included.rows[].label` | `string` | ja |  | Bezeichnung, links |
| `totals.included.rows[].value` | `string` | ja |  | Wert, rechts |
| `totals.euroTax` | `null \| object` | nein |  | Fremdwährung: Umsatzsteuer in Euro (§ 14 Abs. 4 Nr. 8 UStG); null in Euro |
| `totals.euroTax.label` | `string` | ja |  | Überschrift mit dem Kurs |
| `totals.euroTax.rows` | `object[]` | ja |  | Umsatzsteuer in Euro je Satz, bei mehreren Sätzen auch gesamt |
| `totals.euroTax.rows[].label` | `string` | ja |  | Bezeichnung, links |
| `totals.euroTax.rows[].value` | `string` | ja |  | Wert, rechts |
| `recurring` | `null \| object` | nein |  | Angebot: eigener Summenblock der laufenden Positionen, nicht Teil von totals; null oder fehlt ohne |
| `recurring.title` | `string` | ja |  | Überschrift mit dem Intervall, z. B. „Laufende Leistungen, monatlich“ |
| `recurring.rows` | `object[]` | ja |  | Netto und Umsatzsteuer je Satz, bei Bruttopreisen die enthaltenen Beträge; leer ohne Umsatzsteuer |
| `recurring.rows[].label` | `string` | ja |  | Bezeichnung, links |
| `recurring.rows[].value` | `string` | ja |  | Wert, rechts |
| `recurring.gross` | `object` | ja |  | Gesamtbetrag je Intervall |
| `recurring.gross.label` | `string` | ja |  | Bezeichnung, links |
| `recurring.gross.value` | `string` | ja |  | Wert, rechts |
| `recurring.term` | `null \| string` | ja |  | Mindestlaufzeit und Kündigungsfrist; null ohne |
| `taxNote` | `null \| string` | ja | ja | Feste Hinweise unter den Summen: ohne Steuerausweis (etwa Kleinunternehmer, Reverse Charge), zur Aufbewahrung privater Grundstücksleistungen und zum Anteil der Arbeits-, Maschinen- und Fahrtkosten (§ 35a EStG); null ohne |
| `intro` | `null \| string` | nein |  | Einleitung über den Positionen ohne Auszeichnungszeichen; null ohne, fehlt auf dem Lieferschein |
| `introFormatted` | `null \| object[]` | nein |  | Einleitung mit Auszeichnungen; null ohne, fehlt auf dem Lieferschein |
| `introFormatted[].text` | `string` | ja |  | Text des Abschnitts |
| `introFormatted[].bold` | `boolean` | ja |  | fett |
| `introFormatted[].italic` | `boolean` | ja |  | kursiv |
| `introFormatted[].underline` | `boolean` | ja |  | unterstrichen |
| `note` | `null \| string` | ja |  | Hinweis unter den Summen ohne Auszeichnungszeichen; null ohne |
| `noteFormatted` | `null \| object[]` | ja |  | Hinweis mit Auszeichnungen; null ohne |
| `noteFormatted[].text` | `string` | ja |  | Text des Abschnitts |
| `noteFormatted[].bold` | `boolean` | ja |  | fett |
| `noteFormatted[].italic` | `boolean` | ja |  | kursiv |
| `noteFormatted[].underline` | `boolean` | ja |  | unterstrichen |
| `introBlocks` | `null \| object[]` | nein |  | Einleitung in Absätzen und Listen; null ohne, fehlt auf dem Lieferschein |
| `introBlocks[].kind` | `"paragraph" \| "list"` | ja |  | „paragraph“ für einen Absatz, „list“ für eine Liste |
| `introBlocks[].runs` | `object[]` | nein |  | Absatz: Text mit Auszeichnungen, Zeilenumbrüche und Leerzeilen wie eingegeben; fehlt bei einer Liste |
| `introBlocks[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `introBlocks[].runs[].bold` | `boolean` | ja |  | fett |
| `introBlocks[].runs[].italic` | `boolean` | ja |  | kursiv |
| `introBlocks[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `introBlocks[].ordered` | `boolean` | nein |  | Liste: nummeriert; false bei einer Aufzählung; fehlt beim Absatz |
| `introBlocks[].items` | `object[]` | nein |  | Liste: die Punkte; fehlt beim Absatz |
| `introBlocks[].items[].marker` | `string` | ja |  | Zeichen vor dem Punkt, fertig gesetzt: „•“ oder die eingegebene Nummer mit Punkt, z. B. „10.“ |
| `introBlocks[].items[].runs` | `object[]` | ja |  | Text des Punkts mit Auszeichnungen |
| `introBlocks[].items[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `introBlocks[].items[].runs[].bold` | `boolean` | ja |  | fett |
| `introBlocks[].items[].runs[].italic` | `boolean` | ja |  | kursiv |
| `introBlocks[].items[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `noteBlocks` | `null \| object[]` | ja |  | Hinweis in Absätzen und Listen; null ohne |
| `noteBlocks[].kind` | `"paragraph" \| "list"` | ja |  | „paragraph“ für einen Absatz, „list“ für eine Liste |
| `noteBlocks[].runs` | `object[]` | nein |  | Absatz: Text mit Auszeichnungen, Zeilenumbrüche und Leerzeilen wie eingegeben; fehlt bei einer Liste |
| `noteBlocks[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `noteBlocks[].runs[].bold` | `boolean` | ja |  | fett |
| `noteBlocks[].runs[].italic` | `boolean` | ja |  | kursiv |
| `noteBlocks[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `noteBlocks[].ordered` | `boolean` | nein |  | Liste: nummeriert; false bei einer Aufzählung; fehlt beim Absatz |
| `noteBlocks[].items` | `object[]` | nein |  | Liste: die Punkte; fehlt beim Absatz |
| `noteBlocks[].items[].marker` | `string` | ja |  | Zeichen vor dem Punkt, fertig gesetzt: „•“ oder die eingegebene Nummer mit Punkt, z. B. „10.“ |
| `noteBlocks[].items[].runs` | `object[]` | ja |  | Text des Punkts mit Auszeichnungen |
| `noteBlocks[].items[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `noteBlocks[].items[].runs[].bold` | `boolean` | ja |  | fett |
| `noteBlocks[].items[].runs[].italic` | `boolean` | ja |  | kursiv |
| `noteBlocks[].items[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `plan` | `null \| object` | nein |  | Angebot und Auftragsbestätigung: Zahlungsplan; null ohne |
| `plan.title` | `string` | ja |  | Überschrift des Zahlungsplans |
| `plan.columns` | `object` | ja |  | Spaltenköpfe |
| `plan.columns.label` | `string` | ja |  | Kopf der Spalte Bezeichnung |
| `plan.columns.due` | `string` | ja |  | Kopf der Spalte Fälligkeit |
| `plan.columns.share` | `string` | ja |  | Kopf der Spalte Anteil |
| `plan.columns.amount` | `string` | ja |  | Kopf der Spalte Betrag |
| `plan.rows` | `object[]` | ja |  | Zeilen des Plans |
| `plan.rows[].label` | `string` | ja |  | Bezeichnung |
| `plan.rows[].due` | `string` | ja |  | Fälligkeit |
| `plan.rows[].share` | `string` | ja |  | Anteil |
| `plan.rows[].amount` | `string` | ja |  | Betrag |
| `noPrices` | `boolean` | nein |  | Lieferschein: Positionen ohne Preise |
| `signature` | `object` | nein |  | Lieferschein: Feld für die Unterschrift |
| `signature.text` | `string` | ja |  | Satz zur Empfangsbestätigung |
| `signature.label` | `string` | ja |  | Beschriftung unter der Unterschriftslinie |

### Mahnung

| Feld | Typ | Immer da | Pflicht im Layout | Bedeutung |
| --- | --- | --- | --- | --- |
| `docTitle` | `string` | ja |  | Titel des PDF-Dokuments, z. B. „Rechnung 2026-001“ |
| `author` | `string` | ja |  | Verfasser im PDF, der Firmenname |
| `authorAddition` | `string` | nein |  | Namenszusatz der Firma, z. B. „Inh. Max Mustermann“, klein unter author im Briefkopf; fehlt ohne |
| `title` | `string` | ja | ja | Überschrift auf dem Blatt, z. B. „Rechnung“ oder „Angebot“ |
| `reference` | `null \| string` | ja |  | Bezugszeile unter der Überschrift, etwa auf die stornierte Rechnung |
| `senderLine` | `string` | ja | ja | Kleine Absenderzeile über dem Anschriftfeld |
| `sender` | `object` | ja |  | Absender mit den Angaben des Markenprofils, das der Beleg nutzt (Einstellungen › Beleggestaltung › Markenprofile) |
| `sender.name` | `string` | ja |  | Firmenname aus den Firmendaten, wie in author |
| `sender.brand` | `null \| string` | ja |  | Marke des Markenprofils, z. B. für einen Schriftzug im Briefkopf; null ohne |
| `sender.email` | `string` | ja |  | E-Mail-Adresse, die des Markenprofils oder aus den Firmendaten |
| `sender.phone` | `null \| string` | ja |  | Telefonnummer, die des Markenprofils oder aus den Firmendaten; null ohne |
| `sender.website` | `null \| string` | ja |  | Website des Markenprofils; null ohne |
| `recipient` | `string[]` | ja | ja | Anschrift des Empfängers, eine Zeile je Eintrag |
| `meta` | `object[]` | ja | ja | Angaben rechts neben der Anschrift: Nummer, Datum, Leistungsdatum, Kundennummer, Referenzen |
| `meta[].label` | `string` | ja |  | Bezeichnung, links |
| `meta[].value` | `string` | ja |  | Wert, rechts |
| `meta[].group` | `"kerndaten" \| "referenz"` | ja |  | „kerndaten“ bei den Kerndaten (Nummer, Datum, Leistungsdatum, Kundennummer, Bestellung des Kunden …), „referenz“ bei weiteren Referenzen (Vertrag, Projekt, unser Auftrag, Lieferschein, Wareneingang, Ausschreibung, Abrechnungsobjekt, Buchungsreferenz, Leitweg-ID …), die ein Layout gesondert setzen kann |
| `payment` | `null \| string` | ja |  | Satz zur Zahlung, etwa Fälligkeit, Skonto oder Lastschrift |
| `qr` | `null \| string` | nein |  | GiroCode als SVG; null oder fehlt, wenn keiner gedruckt wird |
| `paymentLink` | `null \| string` | nein |  | Zahlungslink aus den Firmendaten mit eingesetztem Betrag, etwa für link(); null oder fehlt, wenn keiner gedruckt wird |
| `paymentLinkQr` | `null \| string` | nein |  | Zahlungslink als QR-Code (SVG); null oder fehlt wie paymentLink |
| `paymentLinkLabel` | `null \| string` | nein |  | Beschriftung zum Zahlungslink, z. B. „Bezahlen per PayPal“; null oder fehlt ohne Zahlungslink |
| `totalAmount` | `integer` | nein |  | Gesamtbetrag als Zahl in Cent der Währung des Belegs, wie totals.gross.value bzw. auf der Mahnung total.value: 123450 für 1.234,50 €; fehlt auf dem Lieferschein |
| `footer` | `string[][]` | ja | ja | Spalten der Fußzeile, je Spalte die Zeilen als Text; eine leere Zeile der eigenen Fußzeile ist ein leerer Text und bleibt als Abstand stehen |
| `footerFormatted` | `null \| object[][][]` | ja | ja | Eigene Fußzeile mit Auszeichnungen, je Spalte und Zeile; eine leere Zeile ist ein Abschnitt mit leerem Text; null bei der automatischen Fußzeile |
| `footerFormatted[][][].text` | `string` | ja |  | Text des Abschnitts |
| `footerFormatted[][][].bold` | `boolean` | ja |  | fett |
| `footerFormatted[][][].italic` | `boolean` | ja |  | kursiv |
| `footerFormatted[][][].underline` | `boolean` | ja |  | unterstrichen |
| `footerRows` | `object[][]` | nein |  | Eigene Fußzeile je Spalte und Zeile, wenn die Werte bündig stehen (Einstellung „Werte bündig“). footer und footerFormatted enthalten dieselben Zeilen als fortlaufenden Text |
| `footerRows[][].label` | `object[]` | nein |  | Beschriftung einer Zeile mit bündigem Wert. Fehlt bei einer Zeile über die ganze Spaltenbreite |
| `footerRows[][].label[].text` | `string` | ja |  | Text des Abschnitts |
| `footerRows[][].label[].bold` | `boolean` | ja |  | fett |
| `footerRows[][].label[].italic` | `boolean` | ja |  | kursiv |
| `footerRows[][].label[].underline` | `boolean` | ja |  | unterstrichen |
| `footerRows[][].runs` | `object[]` | ja |  | Rechter Wert, wenn label vorhanden ist, sonst Inhalt über die ganze Spaltenbreite |
| `footerRows[][].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `footerRows[][].runs[].bold` | `boolean` | ja |  | fett |
| `footerRows[][].runs[].italic` | `boolean` | ja |  | kursiv |
| `footerRows[][].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `legal` | `null \| string` | ja | ja | Pflichtangaben einer GmbH oder UG (§ 35a GmbHG) in einer Zeile, Angaben getrennt durch „ · “; null ohne und wenn sie über ihre Platzhalter schon in der eigenen Fußzeile (footer) stehen |
| `accent` | `string` | ja |  | Akzentfarbe #RRGGBB |
| `palette` | `object` | ja |  | Grautöne #RRGGBB, aus der Akzentfarbe abgeleitet |
| `palette.ink` | `string` | ja |  | Text |
| `palette.muted` | `string` | ja |  | Beschriftungen |
| `palette.rule` | `string` | ja |  | Linien |
| `look` | `object` | ja |  | Einstellungen der Gestaltung |
| `look.logoHeight` | `number` | ja |  | Größte Höhe des Logos in mm |
| `look.logoWidth` | `number` | ja |  | Größte Breite des Logos in mm |
| `look.logoLeft` | `boolean` | ja |  | Logo links; false bei „rechts“ und „mitte“, look.logoPosition nennt alle drei |
| `look.logoPosition` | `"links" \| "mitte" \| "rechts"` | ja |  | Stelle des Logos im Briefkopf |
| `look.foldMarks` | `boolean` | ja |  | Falz- und Lochmarken drucken |
| `look.backgroundPages` | `"erste" \| "alle"` | ja |  | Briefpapier nur auf der ersten oder auf allen Seiten |
| `look.marginLeft` | `number` | nein |  | Linker Rand des Inhalts in mm von der Blattkante, wenn neben dem Briefpapier eigene Ränder gelten; fehlt sonst (üblich sind 25) |
| `look.marginRight` | `number` | nein |  | Rechter Rand des Inhalts in mm von der Blattkante, wie look.marginLeft; fehlt sonst (üblich sind 20) |
| `look.legalPosition` | `"layout" \| "spalte" \| "zeile"` | nein |  | Stelle von legal im Fuß: „spalte“ als eigene Spalte neben footer, je Angabe eine Zeile; „zeile“ als Zeile unter den Spalten; „layout“, wie es das Layout vorsieht. Eingebaute Layouts bekommen die Stelle aufgelöst, außer mit Randspalte (Elegant, Atelier): Die setzt legal immer selbst und bekommt die Wahl, wie sie ist |
| `look.footerAlign` | `"oben" \| "unten"` | nein |  | Spalten von footer oben oder unten bündig, für alle gemeinsam; bei „unten“ stehen die letzten Zeilen auf einer Linie. Gilt auch für die Spalte aus legal; eine Randspalte, die die Spalten untereinander setzt, braucht es nicht |
| `look.options` | `object` | nein |  | Gewählte Optionen des Layouts, schon aufgelöst, etwa { fuss: „rechts“ }; bei einem eigenen die aus seiner Angabe `<haben-layout>`, leer ohne |
| `font` | `object` | ja |  | Gewählte Schrift; Familien, wie Typst sie nennt |
| `font.regular` | `string` | ja |  | Familie für normalen Text |
| `font.medium` | `string` | ja |  | Familie für mittelfett |
| `font.semibold` | `string` | ja |  | Familie für halbfett |
| `logo` | `string` | nein |  | Dateiname des Logos neben der Vorlage, z. B. logo.png; fehlt ohne Logo |
| `background` | `string` | nein |  | PNG/JPEG-Dateiname neben der Vorlage; PDF-Briefpapier wird nach Typst unterlegt |
| `draft` | `string` | nein | ja | Vermerk über jeder Seite, wenn es ein Entwurf ist, z. B. „ENTWURF“; fehlt sonst |
| `qrPlaceholder` | `null \| string` | nein |  | Entwurf: Text im Platzhalter an der Stelle des GiroCodes; null ohne GiroCode |
| `paymentLinkPlaceholder` | `null \| string` | nein |  | Entwurf: Text im Platzhalter an der Stelle des QR-Codes zum Zahlungslink; null ohne |
| `salutation` | `string` | ja |  | „Sehr geehrte Damen und Herren,“, wenn die Zeile darunter ohne Leerraum mit Text beginnt; sonst leer, jede Anrede steht dann in intro |
| `intro` | `string` | ja | ja | Einleitung ohne Auszeichnungszeichen |
| `introFormatted` | `object[]` | ja | ja | Einleitung mit Auszeichnungen |
| `introFormatted[].text` | `string` | ja |  | Text des Abschnitts |
| `introFormatted[].bold` | `boolean` | ja |  | fett |
| `introFormatted[].italic` | `boolean` | ja |  | kursiv |
| `introFormatted[].underline` | `boolean` | ja |  | unterstrichen |
| `introBlocks` | `object[]` | ja | ja | Einleitung in Absätzen und Listen |
| `introBlocks[].kind` | `"paragraph" \| "list"` | ja |  | „paragraph“ für einen Absatz, „list“ für eine Liste |
| `introBlocks[].runs` | `object[]` | nein |  | Absatz: Text mit Auszeichnungen, Zeilenumbrüche und Leerzeilen wie eingegeben; fehlt bei einer Liste |
| `introBlocks[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `introBlocks[].runs[].bold` | `boolean` | ja |  | fett |
| `introBlocks[].runs[].italic` | `boolean` | ja |  | kursiv |
| `introBlocks[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `introBlocks[].ordered` | `boolean` | nein |  | Liste: nummeriert; false bei einer Aufzählung; fehlt beim Absatz |
| `introBlocks[].items` | `object[]` | nein |  | Liste: die Punkte; fehlt beim Absatz |
| `introBlocks[].items[].marker` | `string` | ja |  | Zeichen vor dem Punkt, fertig gesetzt: „•“ oder die eingegebene Nummer mit Punkt, z. B. „10.“ |
| `introBlocks[].items[].runs` | `object[]` | ja |  | Text des Punkts mit Auszeichnungen |
| `introBlocks[].items[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `introBlocks[].items[].runs[].bold` | `boolean` | ja |  | fett |
| `introBlocks[].items[].runs[].italic` | `boolean` | ja |  | kursiv |
| `introBlocks[].items[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `invoices` | `object[]` | ja | ja | Gemahnte Rechnungen; bei einer Ratenzahlung je fehlender Rate eine Zeile, die Rate steht hinter der Rechnungsnummer |
| `invoices[].number` | `string` | ja |  | Rechnungsnummer |
| `invoices[].date` | `string` | ja |  | Rechnungsdatum |
| `invoices[].due` | `string` | ja |  | Fällig seit |
| `invoices[].open` | `string` | ja |  | Offener Betrag |
| `invoiceLabels` | `object` | nein |  | Tabellenkopf über invoices[].number und invoices[].date; bei einer erhaltenen Gutschrift nennt er diese |
| `invoiceLabels.number` | `string` | ja |  | Rechnung oder Gutschrift |
| `invoiceLabels.date` | `string` | ja |  | Rechnungsdatum oder Gutschriftdatum |
| `rows` | `object[]` | ja | ja | Forderung: offener Betrag, Gebühren, Pauschale, Zinsen |
| `rows[].label` | `string` | ja |  | Bezeichnung, links |
| `rows[].value` | `string` | ja |  | Wert, rechts |
| `total` | `object` | ja | ja | Zu zahlen |
| `total.label` | `string` | ja |  | Bezeichnung, links |
| `total.value` | `string` | ja |  | Wert, rechts |
| `paymentDetails` | `object` | nein |  | Zahlungsanweisung als einzelne Felder |
| `paymentDetails.amount` | `string` | ja |  | Zahlbetrag einschließlich angesetzter Kosten, wie total.value |
| `paymentDetails.dueDate` | `string` | ja |  | Neue Zahlungsfrist der Mahnung |
| `paymentDetails.reference` | `string` | ja |  | Verwendungszweck, wie im GiroCode |
| `paymentDetails.accountHolder` | `string` | ja |  | Kontoinhaber, ersatzweise Firmenname |
| `paymentDetails.bank` | `string` | ja |  | Name der Bank, leer ohne Angabe |
| `paymentDetails.iban` | `string` | ja |  | IBAN in Vierergruppen, leer ohne Angabe |
| `paymentDetails.bic` | `string` | ja |  | BIC, leer ohne Angabe |
| `paymentHistory` | `object[]` | nein |  | Zugeordnete Bank- und Barzahlungen nach Datum, ohne Gegenzeilen; keine Verrechnungen oder Ausbuchungen |
| `paymentHistory[].date` | `string` | ja |  | Buchungsdatum der Bankzahlung bzw. Datum der Bareinnahme |
| `paymentHistory[].amount` | `string` | ja |  | Zugeordneter Zahlbetrag; Erstattung negativ |
| `paymentHistory[].effect` | `null \| string` | ja |  | Wirkung auf die Forderung: Zahlung negativ, Erstattung positiv; null bei Aufhebung |
| `paymentHistory[].method` | `string` | ja |  | Zahlungsweg: Bank oder Bar |
| `paymentHistory[].note` | `string` | ja |  | Bank: Name der Gegenpartei; Bar: Buchungstext |
| `paymentHistory[].reversed` | `boolean` | ja |  | Bankzuordnung aufgehoben bzw. Bareinnahme storniert |
| `claimDetails` | `object` | nein |  | Forderungsbestandteile aus der bestehenden Berechnung; keine neue Berechnung im Layout |
| `claimDetails.originalAmount` | `null \| string` | ja |  | Bruttobetrag der gemahnten Rechnung; null, wenn der Aufrufer ihn nicht liefert |
| `claimDetails.openAmount` | `string` | ja |  | Aktueller offener Betrag nach Zahlungen, Korrekturen und sonstigem Ausgleich, bei einer Ratenzahlung nur die fehlenden Raten |
| `claimDetails.fee` | `null \| string` | ja |  | Angesetzte Mahngebühr nach Anrechnung auf die Pauschale; null ohne |
| `claimDetails.flatFee` | `null \| string` | ja |  | Angesetzte Verzugspauschale; null ohne |
| `claimDetails.interest` | `null \| string` | ja |  | Berechnete Verzugszinsen; null ohne |
| `claimDetails.interestRate` | `null \| string` | ja |  | Jährlicher Zinssatz mit Prozentzeichen; null ohne Zinsen |
| `claimDetails.interestDays` | `string` | ja |  | Anzahl der Zinstage, bei einer Ratenzahlung die der ersten fehlenden Rate |
| `claimDetails.invoiceDueDate` | `string` | ja |  | Fälligkeit der Rechnung, bei einer Ratenzahlung der ersten fehlenden Rate |
| `claimDetails.calculatedOn` | `string` | ja |  | Datum der Mahnung und Zinsberechnung |
| `closing` | `string` | ja | ja | Schlusstext ohne Auszeichnungszeichen |
| `closingFormatted` | `object[]` | ja | ja | Schlusstext mit Auszeichnungen |
| `closingFormatted[].text` | `string` | ja |  | Text des Abschnitts |
| `closingFormatted[].bold` | `boolean` | ja |  | fett |
| `closingFormatted[].italic` | `boolean` | ja |  | kursiv |
| `closingFormatted[].underline` | `boolean` | ja |  | unterstrichen |
| `closingBlocks` | `object[]` | ja | ja | Schlusstext in Absätzen und Listen |
| `closingBlocks[].kind` | `"paragraph" \| "list"` | ja |  | „paragraph“ für einen Absatz, „list“ für eine Liste |
| `closingBlocks[].runs` | `object[]` | nein |  | Absatz: Text mit Auszeichnungen, Zeilenumbrüche und Leerzeilen wie eingegeben; fehlt bei einer Liste |
| `closingBlocks[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `closingBlocks[].runs[].bold` | `boolean` | ja |  | fett |
| `closingBlocks[].runs[].italic` | `boolean` | ja |  | kursiv |
| `closingBlocks[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `closingBlocks[].ordered` | `boolean` | nein |  | Liste: nummeriert; false bei einer Aufzählung; fehlt beim Absatz |
| `closingBlocks[].items` | `object[]` | nein |  | Liste: die Punkte; fehlt beim Absatz |
| `closingBlocks[].items[].marker` | `string` | ja |  | Zeichen vor dem Punkt, fertig gesetzt: „•“ oder die eingegebene Nummer mit Punkt, z. B. „10.“ |
| `closingBlocks[].items[].runs` | `object[]` | ja |  | Text des Punkts mit Auszeichnungen |
| `closingBlocks[].items[].runs[].text` | `string` | ja |  | Text des Abschnitts |
| `closingBlocks[].items[].runs[].bold` | `boolean` | ja |  | fett |
| `closingBlocks[].items[].runs[].italic` | `boolean` | ja |  | kursiv |
| `closingBlocks[].items[].runs[].underline` | `boolean` | ja |  | unterstrichen |
| `greeting` | `string` | ja |  | Gruß und Firmenname, mit Zeilenumbruch |

### Einstellungen der Gestaltung

Diese Einstellungen unter Einstellungen › Beleggestaltung kommen nur über ihr Feld aufs Blatt.

- Nennt das zugeordnete Layout keines der Felder, deaktiviert Haben die Einstellung, sobald sie auf keinen Beleg mehr wirkt, und sagt im Hinweis daneben, welches Layout welches Feld nicht verwendet.
- Wirkt sie noch auf andere Belegarten, bleibt sie an, und der Hinweis nennt die Belegarten, auf die sie nicht wirkt.
- Gesucht wird wie bei den Pflichtfeldern der letzte Teil des Namens im Quelltext (`look.foldMarks` → `foldMarks`); auch ein Kommentar oder eine Variable dieses Namens zählt als verwendet.
- Akzentfarbe und Logo bleiben immer an, denn Entgeltabrechnung und Steuerbescheinigung setzt Haben stets mit dem eingebauten Layout.
- „Mitte“ bei der Stelle des Logos folgt der Regel aus den ersten beiden Punkten: Liest ein Layout nur `look.logoLeft`, steht das Logo dort rechts, und Haben graut „Mitte“ aus, sobald kein Beleg es mehr mittig setzt. Nennt das Layout seine Stellen selbst (`<haben-layout>`), gelten diese.
- Kundennummer und Fußzeile stehen in Pflichtfeldern (`meta`, `footer`) und fehlen deshalb hier.

| Einstellung | Feld | Belegarten |
| --- | --- | --- |
| Akzentfarbe | `accent` oder `palette` | alle |
| Schrift | `font` | alle |
| Logo | `logo` | alle |
| Größe des Logos | `look.logoHeight` oder `look.logoWidth` | alle |
| Stelle des Logos | `look.logoLeft` oder `look.logoPosition` | alle |
| Stelle des Logos „Mitte“ | `look.logoPosition` | alle |
| Falz- und Lochmarken | `look.foldMarks` | alle |
| GiroCode | `qr` | Rechnung, Storno und Korrektur; Mahnung |
| Zahlungslink | `paymentLink` oder `paymentLinkQr` | Rechnung, Storno und Korrektur; Mahnung |
| Artikelnummer | `itemNumbers` | Rechnung, Storno und Korrektur; Angebot; Auftragsbestätigung; Lieferschein |
| Spalte USt je Position | `hideVatColumn` | Rechnung, Storno und Korrektur; Angebot; Auftragsbestätigung |
| Briefpapier | `background` | alle |
| Seiten mit Briefpapier | `look.backgroundPages` | alle |
| Rand links und rechts | `look.marginLeft` oder `look.marginRight` | alle |
| Registerangaben | `look.legalPosition` | alle |
| Spalten ausrichten | `look.footerAlign` | alle |
| Werte bündig | `footerRows` | alle |

<!-- feldvertrag:ende -->
