---
title: "Lexware Office: Umzug über die Public API"
description: >-
  Schritt 1 und 2 im Tarif XL: API-Schlüssel eintragen, was Haben abruft und was die Public API von Lexware
  Office nicht liefert.
---

# Schritt 1 und 2 über die Public API

> [!WARNING]
> Der Abruf über die API ist gegen die öffentliche Dokumentation von Lexware Office gebaut und mit nachgestellten Antworten getestet; ein Lauf gegen ein echtes Konto steht noch aus. Rechne beim ersten echten Abruf mit Fehlern und kündige erst, wenn der Abgleich für jedes Jahr aufgeht.

Füge den API-Schlüssel ein und klicke **Prüfen und speichern**; klappt das, steht der Firmenname aus Lexware Office da. Nach dem Umzug löschst du ihn mit **Schlüssel entfernen** und widerrufst ihn in Lexware Office. **Alles abrufen** holt dann:

1. **Kontakte** mit Rolle (ohne Rolle als Kunde), Kunden- und Lieferantennummer, Rechnungsadresse, Lieferadressen und USt-IdNr., dazu [Kontaktwege, Ansprechpartner, Leitweg-ID und Notiz](lexoffice.md#kontakte). Archivierte Kontakte kommen archiviert an. Einen gleichnamigen Kontakt verknüpft Haben, ohne Lieferadressen dazuzunehmen.
2. **Artikel** in den Artikelkatalog, archivierte archiviert. Einen Artikel mit gleicher Artikelnummer (ohne Nummer: gleicher Bezeichnung) verknüpft Haben, statt ihn zu ändern. Artikel mit unbekannter [Einheit](csv-import-artikel.md#artikel) oder anderem Steuersatz als 19, 7 und 0 % stehen bei den offenen Punkten.
3. **Belegliste:** Ausgangsrechnungen, Gutschriften und Abschlagsrechnungen aus dem Rechnungsmodul sowie Einnahme- und Ausgabebelege samt Gutschriften aus der Buchhaltung, archiviert und nicht archiviert. Bei mehr als 10.000 Belegen, der Grenze der API je Abfrage, fragt Haben nach Anlagedatum in Teilen ab.
4. **Belege und Dateien:** Details, Zahlungen, Original-PDF, bei [XRechnungen das XML](lexoffice.md#xml-von-xrechnungen) und bei Buchhaltungsbelegen alle Anhänge, dazu die Namen der Kategorien.
5. **[Angebote, Auftragsbestätigungen und Lieferscheine](lexoffice.md#angebote-auftragsbestätigungen-und-lieferscheine)** samt PDF ins Archiv.
6. **[Serienvorlagen](lexoffice.md#serienvorlagen)** als pausierte wiederkehrende Rechnungen.

Bei Schlussrechnungen rechnet Haben die verrechneten Abschläge je Steuersatz heraus; die Abschlagsrechnungen sind eigene Belege und zählen nicht doppelt. Bei ungeprüften Belegen ohne Belegdatum nimmt Haben das Anlagedatum.

## Was die API nicht liefert

- **Keine Buchungen** (Kontierung, Umbuchungen, Salden): nur im DATEV-Export.
- **Keine Bankumsätze:** Kontoauszüge holst du bei der Bank.
- **Keine [Buchungen ohne Beleg](lexoffice-sicherung.md#buchungen-ohne-beleg):** nur über das Skript.
- **Keine übermittelten Voranmeldungen** und keine ELSTER-Protokolle.
- **Kein Anlagenverzeichnis:** Anlagen trägst du unter **Anlagen › Anlage übernehmen** ein ([Anlagen und AfA](anlagen-uebernehmen.md#übernahme-aus-einer-anderen-buchhaltung)).
