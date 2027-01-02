---
title: "Aus dem Angebot eine Rechnung machen"
description: >-
  Antwort des Kunden festhalten, Rechnung oder Abschläge aus dem Angebot erstellen und importierte Angebote weiterführen.
---

# Angebot abrechnen

Nimmt der Kunde dein [Angebot](angebote.md) an, machst du daraus eine [Rechnung](rechnungen.md).

## Antwort und Rechnung

Auf der Seite des Angebots hältst du die Antwort des Kunden fest:

| Status | Bedeutung | Darunter in der Liste |
| --- | --- | --- |
| Entwurf | noch nicht festgeschrieben | – |
| Offen | festgeschrieben, Gültigkeit läuft | wie viele Tage es noch gilt |
| Abgelaufen | keine Antwort und „Gültig bis“ ist vorbei | seit wie vielen Tagen |
| Angenommen | als angenommen markiert; die Rechnung steht an | noch nicht abgerechnet |
| Abgelehnt | als abgelehnt markiert | – |
| Abgerechnet | Rechnung oder wiederkehrende Rechnung ist angelegt, bei [beidem](#angebot-mit-laufenden-leistungen) erst beide | Nummer der Rechnung, falls vorhanden, sobald sie festgeschrieben ist |
| Ersetzt | eine [neue Revision](angebote-versenden.md#neue-revision) ist festgeschrieben | Nummer der Revision |

Bei eingeschaltetem **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung-fragen.md#bereiche-ausblenden) legt **Rechnung erstellen** einen Rechnungsentwurf an und markiert das Angebot als angenommen. Der Entwurf übernimmt:

- Kunde, Ansprechpartner, Kopftext, Positionen, Leistungszeitraum, Umsatzsteuer, Währung, Preismodus, Rabatte, Lieferanschrift und Zahlungskonto,
- alle [Referenznummern](rechnungen-angaben.md#referenznummern), als Auftrag die des Angebots, sonst die Angebotsnummer,
- Datum heute, [Zahlungsziel](rechnungen-zahlung.md#zahlungsziel-vom-kunden) und Skonto des Kunden wie bei einer neuen Rechnung, das E-Rechnungsformat des Kunden,
- den Hinweis „Gemäß unserem Angebot AN-2026-001 vom …“.

Ein [Standard-Kopftext für Rechnungen](rechnungen-texte.md#standard-je-belegart) ersetzt den des Angebots, ein Standard-Fußtext steht unter dem Hinweis.

Vor dem Festschreiben passt du den Entwurf an, etwa die tatsächlich geleisteten Stunden. Jedes Angebot lässt sich nur einmal abrechnen; löschst du den Rechnungsentwurf, wieder.

Gibt es schon eine [Rechnung zu einer Auftragsbestätigung](auftragsbestaetigungen.md#rechnungen-zur-auftragsbestätigung) des Angebots, fehlen hier die Knöpfe für Rechnungen; du rechnest an der Bestätigung weiter ab.

Ein abgelehntes Angebot rechnet Haben nicht ab; mit **Antwort zurücknehmen** setzt du es wieder auf offen.

Eigene Werkzeuge lesen Angebote und legen Entwürfe über die [REST-API](api-angebote.md#angebote) an; welche Rechte das Token dafür braucht, steht dort.

Auch ein [KI-Assistent](ki-assistenten-aufgaben.md#entwürfe-für-rechnungen-und-angebote) kann mit eigenem Recht Entwürfe anlegen.

## Angebot mit laufenden Leistungen

Rechnung und [wiederkehrende Rechnung](rechnungen-wiederkehrend.md) legst du einzeln an, jede nur einmal. Von selbst entsteht nichts.

- **Rechnung erstellen** übernimmt nur die einmaligen Positionen.
- **Wiederkehrende Rechnung anlegen** füllt die neue Vorlage mit Kunde, laufenden Positionen und Intervall. Den ersten Termin wählst du.

    Erst mit **Vorlage anlegen** läuft sie, und das Angebot gilt als angenommen; die Antwort lässt sich dann nicht mehr zurücknehmen.
- Stehen Mindestlaufzeit und Kündigungsfrist beide im Angebot, bekommt die Vorlage sie ab dem ersten Termin.
- **Abgerechnet** ist das Angebot, sobald die Rechnung über die einmaligen und die Vorlage für die laufenden Positionen angelegt sind, je nachdem, was es hat. Ohne feste oder gewählte einmalige Position genügt die Vorlage.

## In Abschlägen abrechnen

Bei größeren Aufträgen rechnest du das Angebot in Teilen ab ([Abschlags- und Schlussrechnung](rechnungen-abschlaege.md#abschlags--und-schlussrechnung)):

- **Mit Zahlungsplan:** Die Übersicht **Zahlungsplan** am Angebot zeigt je Zahlung Plan, Rechnung und Status.

    **Abschlagsrechnung erstellen** legt zu einer Zahlung den Entwurf an, den Betrag anteilig je Steuersatz aus dem Auftrag; im Entwurf kannst du ihn ändern. Je Zahlung gibt es eine Abschlagsrechnung.
- **Ohne Zahlungsplan:** **Abschlagsrechnung erstellen** legt einen Entwurf mit einer Position zu 0,00 € an; den Betrag trägst du ein. Sie hat den Steuersatz mit dem größten Nettoanteil am Auftrag.

    Enthält der Auftrag mehrere Sätze, teile den Betrag auf eine Position je Satz auf ([§ 14 Abs. 4 Satz 1 Nr. 7 und Abs. 5 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).
- **Schlussrechnung:** **Schlussrechnung erstellen** erscheint, sobald ein Abschlag festgeschrieben ist, und verschwindet wieder, wenn du den einzigen stornierst.

    Die Schlussrechnung übernimmt alle einmaligen Positionen des Angebots und zieht die Abschläge **dieses** Angebots ab. Erst sie rechnet das Angebot ab.

Unter **Rechnungen zu diesem Angebot** stehen alle Abschläge und die Schlussrechnung mit Status, darunter wie viel schon abgerechnet ist.

## Importierte Angebote

Angebote aus dem [lokalen JSON-Import](belegimport.md) stehen unter **Verkauf › Angebote**. Öffne eine als **Importiert** gekennzeichnete Zeile für das Original-PDF. Bei offenen Angeboten erfassen **Annehmen** und **Ablehnen** die Kundenantwort für die Liste. Im Archiv steht der ursprüngliche Status.

**Auftragsbestätigung erstellen** steht bei offenen oder angenommenen Angeboten mit eindeutig übernehmbaren Positionen zur Verfügung. Wähle die beauftragten Optionen aus und ordne bei Bedarf einen Kunden zu. Angebote mit Alternativpositionen oder verknüpfter Rechnung sind von der Aktion ausgenommen.

Haben schreibt die Bestätigung mit Bezug zur ursprünglichen Angebotsnummer fest und erfasst bei einem offenen Angebot die Annahme. Den [Rechnungsentwurf erstellst du an der Auftragsbestätigung](auftragsbestaetigungen.md#rechnungen-zur-auftragsbestätigung).

Mit **Als Entwurf übernehmen** legst du ein neues Angebot auf Basis des Originals an. Es ersetzt die importierte Zeile in der Angebotsliste. Das Original bleibt im Archiv. Setze den Vorgang am Entwurf oder an der bereits erstellten Auftragsbestätigung fort.

Sind die Positionen nicht eindeutig übernehmbar, beginnt der Entwurf ohne Positionen.
