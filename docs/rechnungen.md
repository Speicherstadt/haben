---
title: "E-Rechnung schreiben: ZUGFeRD und XRechnung"
description: >-
  Ausgangsrechnungen als E-Rechnung schreiben: ZUGFeRD (PDF/A-3, EN 16931) oder XRechnung 3.0 in CII oder UBL, festgeschrieben und versiegelt.
---

# Rechnungen und E-Rechnung

Haben schreibt Ausgangsrechnungen als E-Rechnung. Eine Rechnung ist zuerst ein Entwurf, den du beliebig ändern kannst; mit dem [Festschreiben](rechnungen-festschreiben.md) bekommt sie ihre Nummer und ist danach unveränderlich.

<img src="screenshot-rechnung.png" alt="Rechnungseditor mit Kunde, Leistungszeitraum, Positionen und Live-Vorschau der Rechnung rechts daneben" width="900">

## Voraussetzungen

Bevor du die erste Rechnung festschreibst, brauchst du:

- **Firmendaten** unter Einstellungen: Firmenname, Anschrift, E-Mail-Adresse, IBAN und Steuernummer oder USt-IdNr. Fehlt etwas, zeigt der Editor oben „Vor dem Festschreiben: …“ mit einem Link „Firmendaten ergänzen“. Siehe [Firmendaten](einrichtung-firmendaten.md#firmendaten).
- **Einen Kontakt** für den Kunden (siehe [Kontakte](kontakte.md)).
- Für XRechnung zusätzlich eine **Telefonnummer** in den Firmendaten und beim Kunden eine **E-Mail-Adresse** oder **Leitweg-ID**; die Leitweg-ID steht im Kontakt unter **Weitere Angaben**.

Um eine Rechnung anzulegen, schalte **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung-fragen.md#bereiche-ausblenden) ein.

## So gehst du vor

1. Unter **Rechnungen** auf **Neue Rechnung** klicken.
2. [**Kunde** wählen](#kunde) und [Datum und Leistungszeitraum](#datum-und-leistungszeitraum) eintragen.
3. [Positionen](#positionen) erfassen.
4. Bei Bedarf [Texte](#kopf--und-fußtext) und die [weiteren Angaben](#weitere-angaben) ergänzen.
5. **Speichern** oder direkt [**Festschreiben**](rechnungen-festschreiben.md).

> [!WARNING]
> Eine festgeschriebene Rechnung kannst du nicht mehr ändern oder löschen, nur noch [stornieren oder korrigieren](rechnungen-korrigieren.md). Prüfe vorher die [Vorschau](rechnungen-entwurf.md#vorschau).

Die Überschrift im Editor nennt die voraussichtliche Nummer; vergeben wird sie erst beim Festschreiben. Einen Entwurf, den du nicht mehr brauchst, entfernst du im Menü **⋯** mit **Entwurf löschen**, am Laptop rechts neben **Festschreiben**, am Handy in der Leiste unten.

### Kunde

Suche nach Name, Kundennummer oder Ort. Fehlt er, legst du ihn unten in der Liste mit **Neuen Kunden anlegen** an, ohne den Entwurf zu verlassen.

Format, Zahlungsziel und Skonto kommen vom Kontakt, soweit dort eingetragen; hat er eine Leitweg-ID und kein Standardformat, stellt Haben auf XRechnung 3.0 (CII) um. Mit mehreren [Markenprofilen](beleggestaltung-marken.md#markenprofile) steht darunter **Markenprofil**, vorbelegt mit dem Profil des Kunden.

### Datum und Leistungszeitraum

Bei einem neuen Rechnungsentwurf setzt Haben das **Rechnungsdatum** beim Festschreiben auf den aktuellen Tag und berechnet die Fälligkeit anhand des Zahlungsziels. Wenn du das Datum im Entwurf änderst, bleibt deine Eingabe erhalten. Bereits vorhandene Entwürfe behalten beim Update ihr gespeichertes Rechnungsdatum. **Leistung von** und **Leistung bis** sind optional. Sind beide leer, gilt das Rechnungsdatum als Leistungsdatum. Bei einer Zahlung vor der Leistung zählt der eingetragene Tag, siehe [Vorauszahlung](rechnungen-abschlaege.md#vorauszahlung-auf-normale-rechnungen).

### Positionen

**Position hinzufügen** übernimmt Einheit und Steuersatz der letzten Zeile. Rechts über den Positionen wählst du **Netto** oder **Brutto** (siehe [Netto- oder Bruttopreise](rechnungen-gliederung.md#nettopreise-oder-bruttopreise)); Vorgabe ist netto.

Unter den Positionen fügen **Überschrift**, **Textzeile**, **Zwischensumme** und **Gesamtrabatt** die [Gliederung](rechnungen-gliederung.md#überschriften-textzeilen-zwischensummen-und-paketpreise) und den [Gesamtrabatt](rechnungen-gliederung.md#rabatte) an. Darunter stehen die Summen wie auf dem Blatt: Summe netto, Umsatzsteuer je Satz und Gesamtbetrag.

### Kopf- und Fußtext

Optional **Kopftext hinzufügen** über den Positionen und **Fußtext hinzufügen** unter den Summen (je bis 2000 Zeichen). Ein [Standard-Text](rechnungen-texte.md#standard-je-belegart) steht schon da; **Textbaustein einfügen** übernimmt einen gespeicherten Text.

## Weitere Angaben

Was eine Vorgabe hat, steht unter den Positionen eingeklappt; die Überschrift nennt, was gesetzt ist, etwa „Überweisung, 14 Tage, fällig 28.12.2026“. Ein Fehler an einem Feld darin, auch einer vom Server, klappt den Abschnitt auf und setzt den Fokus dorthin.

### Zahlung

**Zahlungsziel in Tagen** (ganze Tage von 0 bis 120, [vom Kunden](rechnungen-zahlung.md#zahlungsziel-vom-kunden) oder aus den Firmendaten) mit der [Fälligkeit](rechnungen-zahlung.md#fälligkeit), Zahlungsart, [Zahlungskonto](rechnungen-zahlungswege.md#zahlungskonto) und [Skonto](rechnungen-zahlung.md#skonto).

Bei ungültigem Zahlungsziel bleibt die Fälligkeit auch in der Blattvorschau leer, bis du den Wert korrigierst.

### Steuer und Währung

Die [Umsatzsteuer](rechnungen-umsatzsteuer.md), im Normalfall „Regulär“, die **Währung** ([Fremdwährung](rechnungen-ausland.md#rechnungen-in-fremdwährung)), der [Aufbewahrungshinweis](rechnungen-steuerhinweise.md#aufbewahrungshinweis-bei-grundstücksleistungen) für private Grundstücksleistungen und die Kosten nach [§ 35a EStG](rechnungen-steuerhinweise.md#arbeits--maschinen--und-fahrtkosten--35a-estg).

### Bestellung und Lieferung

[Referenznummern](rechnungen-angaben.md#referenznummern) wie Bestellung, Vertrag oder Projekt und eine abweichende [Lieferanschrift](rechnungen-angaben.md#lieferanschrift).

### Rechnungsart, E-Rechnung und Sprache

**Rechnungsart** ([Abschlags- und Schlussrechnung](rechnungen-abschlaege.md#abschlags--und-schlussrechnung)), **E-Rechnungsformat** ([Format wählen](#format-wählen)), [Anhänge in die E-Rechnung](rechnungen-versenden.md#anhänge-in-der-e-rechnung) und **Sprache** ([Rechnungen auf Englisch](rechnungen-ausland.md#rechnungen-auf-englisch)).

## Format wählen

| Auswahl im Editor | Was entsteht |
| --- | --- |
| ZUGFeRD · EN 16931 (PDF mit XML) | PDF/A-3 mit eingebettetem XML (CII, Profil EN 16931). Das XML steht zusätzlich einzeln zum Download bereit. |
| XRechnung 3.0 (CII) | XRechnung als CII-XML; das PDF ist eine Sichtkopie. |
| XRechnung 3.0 (UBL) | XRechnung als UBL-XML; das PDF ist eine Sichtkopie. |

Haben schlägt das Format so vor: Standardformat des Kontakts, sonst XRechnung (CII) bei vorhandener Leitweg-ID, sonst das Standardformat aus den Einstellungen. Als Rat: ZUGFeRD passt für die meisten Kunden, XRechnung nur, wenn der Kunde sie verlangt; im Zweifel CII.

Haben prüft seine E-Rechnungen mit dem offiziellen KoSIT-Validator.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-receipt-text-outline: **[Positionen und Kaution](rechnungen-positionen.md)**

    Felder, Rechnen, Kostenstellen, Kaution.

- :material-book-edit-outline: **[Gliedern und Rabatte](rechnungen-gliederung.md)**

    Zwischensummen, Pakete, Netto oder Brutto.

- :material-shield-check-outline: **[Festschreiben](rechnungen-festschreiben.md)**

    Was fehlt, was Haben nachfragt, Pflichtangaben.

- :material-account-cash-outline: **[Abschläge und Vorauszahlung](rechnungen-abschlaege.md)**

    Schlussrechnung und Umsatzsteuer.

- :material-file-document-edit-outline: **[Versenden und Anhänge](rechnungen-versenden.md)**

    E-Mail, später senden, Vorlagen.

- :material-rocket-launch-outline: **[Wiederkehrende Rechnungen](rechnungen-wiederkehrend.md)**

    Abos, Wartung, Hosting.

- :material-chart-box-outline: **[Liste und Status](rechnungen-liste.md)**

    Offen, überfällig, ZIP, Teilen.

- :material-bank-outline: **[Zahlung und Mahnung](rechnungen-zahlung.md)**

    Fälligkeit, Skonto, Lastschrift, Mahnen.

- :material-bug-outline: **[Stornieren und korrigieren](rechnungen-korrigieren.md)**

    Fehler auf einer Rechnung, Forderungsausfall.

- :material-file-certificate-outline: **[Umsatzsteuer und Buchung](rechnungen-umsatzsteuer.md)**

    Reverse Charge, EU, Kleinunternehmer.

- :material-api: **[Aus anderen Programmen](rechnungen-fremdsystem.md)**

    Fremde Rechnungen übernehmen.

</div>

Außerdem: [Entwurf und Vorschau](rechnungen-entwurf.md), [Referenznummern und Lieferanschrift](rechnungen-angaben.md), [Fremdwährung und Englisch](rechnungen-ausland.md), [Entwürfe gemeinsam freigeben](rechnungen-freigeben.md), [Gutschrift an Lieferanten](rechnungen-gutschrift.md), [Artikel und Einheiten](rechnungen-artikel.md), [Textbausteine](rechnungen-texte.md), [Platzhalter](rechnungen-platzhalter.md), [Grenzen](rechnungen-grenzen.md).
