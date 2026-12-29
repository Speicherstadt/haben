---
title: "Zahlungskonto, GiroCode und Zahlungslink"
description: >-
  Welches Konto auf der Rechnung steht, Abtretung an einen Zahlungsempfänger, GiroCode, Zahlungslink wie PayPal.me und bereits bezahlte Rechnungen.
---

# Zahlungswege auf der Rechnung

So legst du fest, wohin dein Kunde zahlt und was dafür auf der [Rechnung](rechnungen.md) steht.

## Zahlungskonto

Auf der Rechnung steht als Zahlungskonto die Bankverbindung aus den [Firmendaten](einrichtung-firmendaten.md#firmendaten).

Für Zahlungen auf ein anderes eigenes Konto, etwa je Objekt, Auftraggeber oder für Rücklagen, legst du unter **Einstellungen › Firma › Weitere Zahlungskonten** beliebig viele an: Bezeichnung (nur für die Auswahl), IBAN, Kontoinhaber, Bank und BIC.

Das Konto aus den Firmendaten bleibt der **Standard**.

Sobald es ein weiteres gibt, steht in Rechnungen mit Überweisung und in Angeboten die Auswahl **Zahlungskonto**, am [Kontakt](kontakte-felder.md#bevorzugtes-zahlungskonto) unter **Weitere Angaben** das **Bevorzugte Zahlungskonto**.

Diese Auswahl gilt für eigene Konten. Bei einer Abtretung gelten die Angaben zum [abweichenden Zahlungsempfänger](#abweichender-zahlungsempfänger).

- **Vorgabe:** Ein neuer Entwurf nimmt das bevorzugte Zahlungskonto des Kunden.

    Ist am Beleg keins gewählt, gilt das Konto des [Markenprofils](beleggestaltung-marken.md#markenprofile), sonst der Standard; die Auswahl „Standard“ zeigt dieses Konto. Das gilt auch bei wiederkehrenden Rechnungen, Rechnungen aus Zeiteinträgen und Entwürfen aus der [REST-API](api.md).

    Rechnung aus einem Angebot, Kopie, Storno und Korrektur übernehmen das Konto des Originals, solange es das Konto noch gibt.
- **Auf dem Beleg:** IBAN, BIC, Bank und Kontoinhaber des Zahlungskontos stehen in Fußzeile, Zahlungsaufforderung, [GiroCode](#girocode), den Platzhaltern `{iban}` und `{bic}` und in der E-Rechnung.

    Mit dem Festschreiben kopiert Haben sie in den Beleg; spätere Änderungen am Zahlungskonto berühren ihn nicht, und Mahnungen nennen weiter das Konto der Rechnung.
- **Lastschrift:** Bei [Lastschrift](rechnungen-lastschrift.md) gibt es keine Auswahl; auf dem Beleg steht der Standard. Auf welches Konto das Geld kommt, wählst du beim Erzeugen der [Sammeldatei](rechnungen-lastschrift.md#sammeldatei-für-die-bank).
- **Löschen:** Ein Zahlungskonto lässt sich jederzeit löschen, nach einer Rückfrage. Festgeschriebene Belege behalten ihre Kopie; Entwürfe und Kontakte, die es gewählt haben, nehmen danach den Standard.
- **Bankabgleich:** Geht eine Zahlung auf das Konto, dessen IBAN auf der Rechnung steht, zählt das für diese Rechnung ([Vorschläge](bank-vorschlaege.md)).

## Abweichender Zahlungsempfänger

Für eine Rechnung per Überweisung kannst du im Zahlungsabschnitt **Abweichender Zahlungsempfänger** wählen. Ein abweichender Zahlungsempfänger setzt einen positiven Zahlbetrag voraus.

Trage Name, IBAN und den Abtretungsvermerk ein. Wenn der Kontoinhaber anders heißt, gib ihn zusätzlich an. Haben verwendet hier den Standard-Zahlungssatz.

Eine Ersatzrechnung übernimmt den Zahlungsempfänger. Bei einer normalen Kopie kannst du ihn neu wählen.

Beim Festschreiben speichert Haben die Angaben mit der Rechnung. Im Rechnungsdetail unter **Angaben** siehst du den Zahlungsempfänger, die IBAN und gegebenenfalls den Kontoinhaber.

PDF und E-Rechnung enthalten dieselbe Bankverbindung. Ein vorhandener [GiroCode](#girocode) verwendet sie ebenfalls. XRechnung (CII und UBL) und ZUGFeRD führen den Zahlungsempfänger im eigenen Feld.

Der Abtretungsvermerk erscheint im PDF und als Bemerkung im XML. Im Standardlayout entfallen die Bankdaten des Verkäufers in der Fußzeile. Im Bankabgleich wird das Verkäuferkonto bei diesen Rechnungen nicht als erwartetes Zahlungskonto gewertet.

Prüfe bei eigenem Briefpapier und freien Typst-Layouts vor dem Festschreiben in der Vorschau, ob der Beleg den Abtretungsvermerk und die richtigen Zahlungsdaten zeigt. Fest eingetragene Bankdaten auf dem Briefpapier solltest du für diese Rechnungen entfernen.

> [!IMPORTANT]
> Haben sperrt eigene Mahnungen für solche Rechnungen. Kläre offene Zahlungen mit dem Zahlungsempfänger.

## GiroCode

Neben der Zahlungsaufforderung druckt Haben einen GiroCode, also einen EPC-QR-Code nach dem Standard des European Payments Council. Der Kunde scannt ihn mit der Banking-App, und die Überweisung ist ausgefüllt:

- Kontoinhaber (oder Name des Zahlungsempfängers, wenn kein Kontoinhaber hinterlegt ist), IBAN des [Zahlungskontos](#zahlungskonto) und gegebenenfalls BIC,
- der Rechnungsbetrag,
- der Verwendungszweck „Rechnung 2026-001“.

Läuft dein Konto nicht auf den Firmennamen, z. B. auf dich als Person, trag unter **Einstellungen › Firma** den **Kontoinhaber** ein.

Die Bank deines Kunden vergleicht den Empfängernamen bei der Überweisung mit dem Inhaber des Kontos (Empfängerüberprüfung, seit Oktober 2025) und warnt sonst. Der Kontoinhaber steht auch in der Bankspalte der Fußzeile und in der E-Rechnung.

Der Code steht nur auf Rechnungen in Euro mit Zahlbetrag und einer IBAN zum gewählten Zahlungskonto oder zum abweichenden Zahlungsempfänger.

Stornorechnungen und Korrekturen bekommen keinen, Rechnungen per [Lastschrift](rechnungen-lastschrift.md) auch nicht. Mahnungen tragen den Code über den offenen Gesamtbetrag samt Gebühren und Zinsen. Im [Entwurfs-PDF](rechnungen-entwurf.md#entwurf-als-pdf) steht an seiner Stelle ein Platzhalter.

## Zahlungslink

Mit einem Zahlungslink zahlt der Kunde über einen Zahlungsdienst wie PayPal.me: Haben druckt neben den GiroCode einen zweiten QR-Code, im PDF lässt er sich auch anklicken.

Trag den Link unter **Einstellungen › Firma › Rechnungen und Angebote** ein, etwa `https://paypal.me/deinname/{betrag}{waehrung}`. Haben setzt ein:

| Platzhalter | Wert |
| --- | --- |
| `{betrag}` | Zahlbetrag mit Punkt, ohne Tausenderpunkt: `1234.50` |
| `{waehrung}` | `EUR` oder die [Fremdwährung](rechnungen-ausland.md#rechnungen-in-fremdwährung) der Rechnung |
| `{nummer}` | Rechnungsnummer |

- **Adresse:** Sie beginnt mit `https://`, Platzhalter stehen erst hinter dem Namen der Website.
- **Beschriftung:** steht unter dem Code, höchstens 40 Zeichen. Ohne eigene heißt er „Online bezahlen“, auf englischen Rechnungen immer „Pay online“.
- **Wo er steht:**
    - auf Rechnungen mit Zahlbetrag, aber nicht bei Lastschrift, „Bereits bezahlt“, Storno, Korrektur und [abweichendem Zahlungsempfänger](#abweichender-zahlungsempfänger),
    - auf Mahnungen über den offenen Gesamtbetrag bei jeder Zahlungsart.

    In Fremdwährung fehlt er, wenn der Link `{betrag}` ohne `{waehrung}` enthält. Entwurf und Vorschau zeigen einen Platzhalter.
- **Eigene Layouts** drucken ihn nur mit den Feldern `paymentLinkQr` oder `paymentLink` ([Feldvertrag](belegvorlagen-felder.md#felder)).
- **Ausschalten:** Unter [Logo und Blatt](beleggestaltung-logo.md#logo-und-blatt) nimmst du ihn vom Blatt; `{zahlungslink}` in der E-Mail bleibt.
- **Betrag:** wie beim GiroCode der volle Betrag ohne Abzug von Skonto.
- **In der E-Mail:** mit `{zahlungslink}` in der [Vorlage](rechnungen-platzhalter.md#platzhalter).

Die E-Rechnung nennt den Link nicht. Festgeschriebene Rechnungen behalten ihr PDF, wenn du den Link änderst.

Ob bezahlt wurde, erfährt Haben nicht über den Link: Ordne die Zahlung wie jede andere im [Bankabgleich](bank.md) zu.

## Bereits bezahlt

Wähle im Rechnungseditor unter **Zahlungsart** **Bereits bezahlt**. Trag unter **Bezahlt über** den Namen des Zahlungsdienstleisters (etwa eBay oder PayPal) oder `bar` ein und unter **Bezahlt am** das Zahlungsdatum. Es darf vor dem Rechnungsdatum liegen.

Das PDF nennt die erfolgte Zahlung und enthält weder Zahlungsfrist noch Bankverbindung oder GiroCode; die E-Rechnung weist den Betrag als bezahlt aus. **Der Vermerk bucht keinen Zahlungseingang.** Die Rechnung bleibt offen, bis du die Zahlung im [Bankabgleich](bank.md) oder [Kassenbuch](kasse.md) zuordnest.
