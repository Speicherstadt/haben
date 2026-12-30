---
title: "Firmendaten und persönliche Angaben"
description: >-
  Die Angaben für Rechnungen und ELSTER: Name, Anschrift, Steuernummer, Bank, Register, Postanschrift, Zeichen
  und persönliche Angaben.
---

# Firmendaten

Unter **Einstellungen › Firma** hinterlegst du die Angaben, die auf Rechnungen und in der Voranmeldung stehen. Fehlt etwas für ELSTER, nennt das Formular oben die Felder; ein Klick auf eins springt hinein.

Jedes Feld, das ELSTER braucht, trägt „Nötig für ELSTER“, solange es leer ist, auch Einkunftsart und Art des Betriebs für die Jahreserklärung. Die Seiten der Jahreserklärung und die E-Bilanz nennen fehlende Felder in einem Hinweis „In den Firmendaten fehlen …“. Sein Link führt direkt ins erste leere Feld.

Seltenes steht eingeklappt, mit dem Gesetzten in der Überschrift. Die Felder gehen auch zugeklappt mit, wenn du speicherst.

- **[Abweichende Postanschrift](#abweichende-postanschrift):** „c/o Musterbüro GmbH · Hafenweg 3 · 20457 Hamburg“
- **Handelsregister** (e.K.) bzw. **Handelsregister und Geschäftsführung** (GmbH und UG): etwa „HRB 12345 HB“
- **[Privatanteile](einrichtung-vorgaben.md#privatanteile)** (Einzelunternehmen und GbR): „Telefon 20 % · Internet 50 %“
- **[Mahnwesen](einrichtung-vorgaben.md#mahnwesen):** „Basiszinssatz 2,27 % · Gebühren 0 / 5,00 / 10,00 €“

## Unternehmen

- **Name:** Absender auf Rechnungen, Datenlieferant in der Voranmeldung. Pflicht für beides. Steht auch oben in der Navigation, damit du bei [mehreren Instanzen](installation-instanzen.md) siehst, in welcher Firma du gerade bist.
- **Art des Betriebs:** z. B. „Softwareentwicklung“; für die Anlage EÜR (dort höchstens 25 Zeichen), bei GmbH und UG als Gegenstand des Unternehmens für die Gewerbesteuererklärung, siehe [Jahreserklärungen](jahreserklaerung.md).
- **Namenszusatz:** Optional, etwa „Inh. Max Mustermann“ zu einem Fantasienamen. Steht als eigene Zeile unter dem Namen im Fuß der Belege und dort, wo Klar (Kerndaten auf Karte oder als Kacheln, ohne Logo) und Atelier den Namen groß in den Briefkopf setzen; in der E-Rechnung hinter dem Namen (BT-27: „Lindenwerk Design, Inh. Max Mustermann“). 

    Die kleine Absenderzeile über der Anschrift, die Grußformel der Mahnung, `{firma}` in Belegtexten, E-Mails, ELSTER, Lohn, Bescheinigungen, das Bankkonto und die Navigation nehmen nur den Namen. In einer [eigenen Fußzeile](beleggestaltung-fusszeile.md#fußzeile) setzt ihn `{namenszusatz}`; steht der Fuß auf dem Briefpapier, gehört er dorthin. Festgeschriebene Belege behalten ihren Stand.
- **E-Mail:** Absender auf Rechnungen. Pflicht zum Festschreiben einer Rechnung.
- **Telefon:** Auf der Rechnung; für XRechnung Pflicht; mit dem [Antrag auf Anpassung der Vorauszahlungen](finanzamt.md#vorauszahlungen-herabsetzen) an das Finanzamt für Rückfragen.
- **Gründungsdatum:** Datum der tatsächlichen Aufnahme deiner unternehmerischen Tätigkeit, siehe [Kleinunternehmer](einrichtung-kleinunternehmer.md#kleinunternehmer), [Voranmeldungszeitraum](umsatzsteuer-zeitraum.md#voranmeldungszeitraum) und [Sondervorauszahlung](umsatzsteuer-dauerfrist.md#dauerfristverlängerung).

    War eine GmbH oder UG als Vorgesellschaft schon ab der Beurkundung nach außen tätig, der Tag der Beurkundung: Ab dann ist die Vorgesellschaft steuerpflichtig (H 1.1 KStH, Beginn der Steuerpflicht). Der [Gründungstag](gmbh.md#stammkapital-und-eröffnungsbilanz) aus den Fragen zur Einrichtung wird hier eingetragen.
- **WEEE-Reg.-Nr.:** Optional, für alle Rechtsformen: die Registrierungsnummer bei der Stiftung ear ([§ 6 ElektroG](https://www.gesetze-im-internet.de/elektrog_2015/__6.html), z. B. `DE 12345678`), nötig, wenn du Elektrogeräte in Verkehr bringst.

    Steht im Fuß der Belege und in der E-Rechnung, siehe [Fußzeile](beleggestaltung-fusszeile.md#fußzeile). Festgeschriebene Rechnungen behalten ihren Stand; leer = nichts davon.

## Anschrift

- **Straße und Hausnummer, PLZ, Ort:** Anschrift für ELSTER, Lohn und Bescheinigungen, auf den Belegen nur, wenn keine [abweichende Postanschrift](#abweichende-postanschrift) eingetragen ist. Pflicht; die PLZ hat fünf Ziffern.

    Ein „c/o …“ gehört in die abweichende Postanschrift, nicht hierher: Sonst steht er bei ELSTER in der Straße, oder Haben findet die Hausnummer nicht („In der Anschrift fehlt die Hausnummer“).
- **Bundesland:** Das Land des Finanzamts. Nötig, um die Steuernummer ins ELSTER-Format umzurechnen. Pflicht für ELSTER. Bestimmt außerdem die Feiertage für die Fälligkeit von Rechnungen und Voranmeldungen. Gilt die Steuernummer nur in einem Land, setzt Haben es und sperrt das Feld.

## Steuern

- **Steuernummer:** Wie auf dem Bescheid (z. B. `201/123/12340`) oder 13-stellig wie in ELSTER.

    Haben setzt beim Tippen die Trennzeichen des Landes und schreibt eine 13-stellige Nummer so, wie sie auf dem Bescheid steht. Pflicht für ELSTER; für Rechnungen reicht Steuernummer oder USt-IdNr.
- **USt-IdNr.:** Auf Rechnungen und im E-Rechnungs-XML. Haben schreibt sie wie das BZSt, `DE` und neun Ziffern ohne Leerzeichen, und setzt `DE` vor neun Ziffern.

    Die letzte Ziffer ist eine Prüfziffer ([Konstruktionsregeln der UID](https://www.bmf.gv.at/dam/jcr:d6794f8f-d321-43df-9840-1a841f9bf5dc/BMF_UID_Konstruktionsregeln_Stand_November%202020.pdf), DE); stimmt sie nicht, steht der Fehler unter dem Feld, sobald du es verlässt, und Speichern geht erst danach. Eine gespeicherte Nummer, die nicht passt, hält das Speichern anderer Felder nicht auf; das gilt auch für die Steuernummer.
- **Finanzamt:** Name des Finanzamts, steht auf der [Lohnsteuerbescheinigung](lohn-bescheinigung.md#lohnsteuerbescheinigung). Haben trägt ihn aus der Steuernummer ein, im Wortlaut der Finanzamtsliste von ELSTER, und sperrt das Feld; von Hand nur, solange Haben die Steuernummer keinem Finanzamt zuordnen kann.

    Das Empfänger-Finanzamt der Voranmeldung leitet Haben aus der Steuernummer ab.
- **Versteuerung:** Ist oder Soll, siehe [Versteuerung](einrichtung-versteuerung.md#versteuerung-ist-oder-soll).
- **Kleinunternehmer nach § 19 UStG:** Haken setzen, wenn du die Kleinunternehmerregelung nutzt, siehe [Kleinunternehmer](einrichtung-kleinunternehmer.md#kleinunternehmer).
- **Teilnahme am One-Stop-Shop seit:** Nur bei Verkäufen an Privatkunden in anderen EU-Ländern, siehe [Rechnung mit der Steuer des Kundenlands](rechnungen-eu-privatkunden.md#rechnung-mit-der-steuer-des-kundenlands).
- **Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG):** Haken nur, wenn alle Umsätze den Vorsteuerabzug ausschließen, siehe [Steuerfreie Umsätze](einrichtung-kleinunternehmer.md#steuerfreie-umsätze-nach--4-ustg).
- **Kontenrahmen:** SKR03 oder SKR04, siehe [Kontenrahmen](einrichtung-versteuerung.md#kontenrahmen-skr03-oder-skr04).
- **Einkunftsart:** Im Einzelunternehmen und in der GbR: selbständige Arbeit oder Gewerbebetrieb; bei e.K. Gewerbebetrieb. Für die Anlage EÜR und die Gewerbesteuer, siehe [Jahreserklärungen](jahreserklaerung.md).
- **Erste Voranmeldung aus Haben, Erste Jahreserklärung aus Haben:** Freiwillig, nach einem Umzug: ab wann du selbst abgibst, siehe [Beginn der Fristen](fristen.md#beginn-nach-einem-umzug).

Haben prüft die Steuernummer wie ELSTER ([Prüfung der Steuer- und Steueridentifikationsnummer](https://download.elster.de/download/schnittstellen/Pruefung_der_Steuer_und_Steueridentifikatsnummer.pdf)): die Länge je Bundesland, ob es das Finanzamt gibt, und die Prüfziffer, die letzte Ziffer. Stimmt etwas nicht, steht der Fehler unter dem Feld, sobald du es verlässt, und Speichern geht erst danach.

Passt eine Nummer wie auf dem Bescheid nur zu einem Finanzamt in einem anderen als dem gewählten Bundesland, nennt der Fehler es; bei einer 13-stelligen stellt Haben das Bundesland um. Passt sie in mehreren Ländern, etwa die Testnummer `198/815/08152` in Bayern, Sachsen-Anhalt und Thüringen, wählst du das Bundesland selbst.

## Rechtsform und Register

- **Rechtsform:** Einzelunternehmen, e.K., GbR (mit EÜR), GmbH oder UG (haftungsbeschränkt), siehe [Rechtsform](einrichtung-rechtsform.md#rechtsform-einzelunternehmen-ek-gbr-gmbh-oder-ug).
- **Sitz bzw. Handelsniederlassung, Registergericht, Registernummer:** Bei e.K. siehe [eingetragene Kaufleute](einrichtung-rechtsform.md#eingetragene-kaufleute-ek). Bei GmbH und UG im Abschnitt **Handelsregister und Geschäftsführung**: wie im Registerauszug, etwa „Amtsgericht Bremen“ und „HRB 12345 HB“.

    Sie gehören in den Jahresabschluss (§ 264 Abs. 1a HGB), stehen auf der [Bilanz zur Hinterlegung](gmbh-abschluss-hinterlegung.md#hinterlegung-beim-unternehmensregister-gmbh-und-ug) und auf jedem Geschäftsbrief (siehe [Pflichtangaben einer GmbH oder UG](rechnungen-festschreiben.md#pflichtangaben-einer-gmbh-oder-ug)). Sitz laut Gesellschaftsvertrag; leer = Ort der Anschrift.
- **Geschäftsführer:** Nur GmbH und UG: alle Geschäftsführer, einer je Zeile, mit Familiennamen und mindestens einem ausgeschriebenen Vornamen, etwa „Erika Mustermann“ (§ 35a Abs. 1 GmbHG). Stehen im Fuß von Rechnung, Angebot, Mahnung und Lieferschein und unter E-Mails an Kunden.
- **Vorsitz des Aufsichtsrats:** Nur, wenn die Gesellschaft einen Aufsichtsrat mit Vorsitz gebildet hat; sonst leer lassen.
- **Beginn des Wirtschaftsjahres:** Nur GmbH und UG: erster Monat des Wirtschaftsjahres, Vorgabe Januar; nur vor der ersten Buchung wählbar, siehe [Wirtschaftsjahr](einrichtung-rechtsform.md#wirtschaftsjahr).
Fehlt einer GmbH oder UG eine Pflichtangabe nach § 35a GmbHG, etwa Registergericht, Registernummer oder Geschäftsführer, zeigt das Formular im Abschnitt **Handelsregister und Geschäftsführung** „Für Rechnungen und Geschäftsbriefe fehlt noch (§ 35a GmbHG): …“, etwa „Geschäftsführer fehlt“ oder bei „E. Mustermann“ den fehlenden ausgeschriebenen Vornamen.

## Bankverbindung

- **Bank, IBAN, BIC:** Zahlungsangaben auf der Rechnung.

    Die IBAN ist Pflicht zum Festschreiben; deutsche IBANen stehen beim Tippen gleich in Vierergruppen, das Feld nimmt nach dem Ländercode nur Ziffern und höchstens die zweiundzwanzig Zeichen einer deutschen IBAN an, und Haben prüft Form und Prüfziffer (ISO 13616) beim Speichern. Weitere Konten für einzelne Rechnungen oder Kunden: [Zahlungskonto](rechnungen-zahlungswege.md#zahlungskonto).
- **Kontoinhaber:** Nur nötig, wenn das Konto nicht auf den Firmennamen läuft. Steht im GiroCode, in der Fußzeile und in der E-Rechnung (BT-85); leer = Firmenname. Höchstens 70 Zeichen, siehe [GiroCode](rechnungen-zahlungswege.md#girocode).
- **Gläubiger-ID:** Nur für [SEPA-Lastschriften](kontakte-bankdaten.md#sepa-lastschriftmandate) nötig. Die Bundesbank vergibt sie auf Antrag; 18 Stellen wie `DE98ZZZ09999999999`.

## Rechnungen und Angebote

- **Standard-Zahlungsziel in Tagen:** Vorgabe für neue Rechnungen (0 bis 120 Tage); für einzelne Kunden am Kontakt änderbar (siehe [Zahlungsziel vom Kunden](rechnungen-zahlung.md#zahlungsziel-vom-kunden)).
- **Skonto:** Vorgabe für neue Rechnungen, bis zu drei Stufen aus Satz und Frist in Tagen, z. B. 2 % in 10 Tagen; am Kunden und in der Rechnung änderbar (siehe [Skonto](rechnungen-zahlung.md#skonto)).
- **Standardformat für Rechnungen:** ZUGFeRD (PDF mit eingebettetem XML), XRechnung (CII) oder XRechnung (UBL). Vorgabe für neue Rechnungen.
- **Zahlungslink, Beschriftung des Zahlungslinks:** Optional: Link zu PayPal.me oder einem anderen Zahlungsdienst als zweiter QR-Code auf Rechnung und Mahnung, siehe [Zahlungslink](rechnungen-zahlungswege.md#zahlungslink).
- **Standard-Texte:** Kopf- und Fußtext neuer Rechnungen und Angebote, Einleitung und Schluss von Mahnungen je Stufe und die Texte von Auftragsbestätigung und Lieferschein legst du als [Standard-Textbaustein](rechnungen-texte.md#standard-je-belegart) unter **Textbausteine** fest, etwa eine Anrede oder „Für die erbrachten Leistungen berechne ich Ihnen:“.

    Bei [sichtbaren Textbausteinen](einrichtung-fragen.md#bereiche-ausblenden) verweisen die Firmendaten dorthin.

Mehr zu den Pflichtangaben auf Rechnungen steht in [Pflichtangaben je Format](rechnungen-festschreiben.md#pflichtangaben-je-format).

### Abweichende Postanschrift

Unter **Einstellungen › Firma**, eingeklappt unter der Anschrift, trägst du eine Postanschrift für Rechnung, Angebot, Auftragsbestätigung, Lieferschein und Mahnung ein, etwa „c/o“ bei einem Dienstleister oder ein Postfach.

- **Felder:** Adresszusatz, Straße und Hausnummer oder Postfach, PLZ und Ort, in der Reihenfolge der Absenderzeile. Darunter steht, wie die Absenderzeile damit aussieht.
- **Zulässig:** Für die Rechnung reicht jede Anschrift, unter der du per Post erreichbar bist, auch ein Postfach oder eine c/o-Anschrift (Abschnitt 14.5 Abs. 2 UStAE zu [§ 14 Abs. 4 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).
- **Wo sie steht:** in Absenderzeile und Fußzeile der Belege und in der E-Rechnung, der Zusatz dort als zweite Zeile der Anschrift (BT-36). ELSTER, Lohn und Bescheinigungen nehmen immer die Anschrift oben.
- **Nur vollständig:** Straße, PLZ und Ort gehen nur zusammen; bleiben sie leer, steht die Anschrift oben auf den Belegen, ein Zusatz trotzdem.

Festgeschriebene Rechnungen, [Auftragsbestätigungen](auftragsbestaetigungen.md#auftragsbestätigungen) und [Lieferscheine](lieferscheine.md#lieferscheine) behalten die Anschrift vom Festschreiben; Mahnung und die Auftragsbestätigung auf Abruf am Angebot nehmen die aktuelle ([Festgeschriebene Rechnungen bleiben, wie sie sind](rechnungen-festschreiben.md#ältere-belege)).

### Zeichen in der Navigation

Unter **Einstellungen › Firma › Zeichen in der Navigation** wählst du, woran du die Firma oben links in der Navigation erkennst, vor allem bei [mehreren Firmen als eigene Instanzen](installation-instanzen.md): das „H“ in der Farbe des Themes, das „H“ in eigener Farbe (`#RRGGBB`) oder das [Logo](beleggestaltung-logo.md#logo) der Belege, am besten ein quadratisches Bildzeichen.

Bei einer [eigenen Marke der Instanz](installation-marke.md#eigene-marke) ersetzt diese das „H“ in der Farbe des Themes. Ein selbst gewähltes Zeichen gilt für alle Zugänge der Instanz.

Nach dem [Abgleich](installation-instanzen-uebergabe.md#firmenportal-regelmäßig-abgleichen) zeigt das Firmenportal das Logo oder den Anfangsbuchstaben der Firma in der gewählten Farbe.

## Persönliche Angaben

Unter **Einstellungen › Persönliche Angaben** stehen die Angaben zu dir als Person, die ELSTER für manche Vorgänge braucht: Anrede, steuerliche Identifikationsnummer (Steuer-ID), Vor- und Nachname und Geburtsdatum.

Gebraucht werden sie für Nachrichten, Postfach und [Bankverbindung ändern](finanzamt.md#bankverbindung-ändern); bei der GbR sind es die Angaben einer Ansprechperson. Im Einzelunternehmen braucht sie auch die [Erweiterung](elster-mit-erweiterung.md#einkommensteuer).

- **Steuer-ID:** Haben prüft die Prüfziffer.
- **Keine Vorauszahlungen:** Darunter steht je Steuer ein Kästchen „Keine …-Vorauszahlungen festgesetzt“: Einkommensteuer im Einzelunternehmen, sobald die Angaben stehen, Körperschaftsteuer bei GmbH und UG, Gewerbesteuer bei ihnen und bei der Einkunftsart Gewerbebetrieb. Wer keine zahlt, schaltet damit die Quartalshinweise im [Fristenkalender](fristen.md) ab, und die [Liquiditätsvorschau](liquiditaet-steuern.md#vorauszahlungen) schreibt frühere Zahlungen nicht fort. Bei der Einkommensteuer steht dann auch unter Finanzamt › [Vorauszahlungen herabsetzen](finanzamt.md#vorauszahlungen-herabsetzen) ein Hinweis.
