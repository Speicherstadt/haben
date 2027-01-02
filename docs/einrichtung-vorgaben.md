---
title: "Mahnwesen, Fremdwährung, KI-Auslesung und Bankkonten"
description: >-
  Weitere Einstellungen: Basiszins und Gebühren, Privatanteile, Umrechnungskurse, Vorlagen für Angebote,
  KI-Auslesung und Bankkonten.
---

# Weitere Einstellungen

## Mahnwesen

Unter **Einstellungen › Firma**, Abschnitt **Mahnwesen**.

| Feld | Bedeutung |
|---|---|
| Basiszinssatz in % | Grundlage der Verzugszinsen, ändert sich zum 1. Januar und 1. Juli (§ 247 Abs. 1 BGB). **Bei der Bundesbank abrufen** trägt den aktuellen Satz der Deutschen Bundesbank ein; er gilt nach dem Speichern. Leer heißt: keine Verzugszinsen. |
| Basiszinssatz automatisch abrufen | Aus, bis du den Haken setzt. Dann holt Haben den Satz nach jedem 1. Januar und 1. Juli selbst bei der Bundesbank und trägt ihn ein. Einen von Hand geänderten Satz prüft der nächste Lauf und ersetzt ihn durch den veröffentlichten. |
| Zahlungsfrist in Mahnungen | Tage ab dem Mahndatum, 1 bis 60, Vorgabe 10 |
| Zahlungserinnerung vorbereiten | Tage nach Fälligkeit, 1 bis 60, Vorgabe 7; nur für Kunden, bei denen du [Zahlungserinnerungen vorbereiten](rechnungen-mahnen.md#zahlungserinnerungen-vorbereiten-lassen) eingeschaltet hast |
| Gebühr je Stufe | Vorschlag für Zahlungserinnerung, 1. Mahnung und letzte Mahnung, z. B. 0 €, 5 €, 10 €; höchstens 1.000 € |

Mehr unter [Rechnungen › Mahnwesen](rechnungen-mahnen.md#mahnen).

## Privatanteile

Unter **Einstellungen › Firma**, Abschnitt **Privatanteile**.

Im Einzelunternehmen und in der GbR. Bei GmbH und UG fehlt der Abschnitt. Unter **Privatanteil Telefon in %** und **Privatanteil Internet in %** legst du fest, welcher Anteil dieser Rechnungen privat ist, z. B. 20 % oder 81,63 %.

- Leer oder 0 heißt kein Privatanteil.
- Am Beleg schlägt Haben den Wert vor. Vorschlagen lassen sich 0,01 bis 99,99 %. Bei 100 % legt die Auslesung die Positionen dieser Kategorie als Privatentnahme an.
- Höchstens zwei Nachkommastellen. Mehr meldet das Feld beim Speichern als Fehler, Haben rundet nicht.

Mehr unter [Belege](belege-privatanteil.md).

## Fremdwährung

Rechnest du Belege oder Rechnungen in US-Dollar, Pfund oder einer anderen Währung ab, braucht Haben die Umsatzsteuer-Umrechnungskurse (§ 16 Abs. 6 UStG).

- **Quelle:** Das Bundesministerium der Finanzen veröffentlicht sie monatlich im Datenportal als CSV (Datenlizenz Deutschland – Namensnennung 2.0).
- **Abruf:** Haben ruft sie von selbst ab, sobald du Fremdwährung nutzt: höchstens einmal am Tag und nur, solange die Kurse des Vormonats fehlen. Belege und Rechnungsentwürfe, die auf einen Kurs warten, rechnet es danach um.

    Warten Belege auf einen Kurs, nennt der Bereich Währung, Monat und Zahl der Belege; fehlt der Kurs mehr als sieben Tage nach Monatsende, als Warnung ([Fremdwährung](belege-fremdwaehrung.md)).

Unter **Einstellungen › Fremdwährung** siehst du die gespeicherten Kurse nach Monat (Standard: neuester Monat mit BMF-Kursen, mit Filter nach Währung) oder als Verlauf für eine einzelne Währung (sowie gesammelt für selbst eingetragene Kurse) und kannst

- die Kurse sofort abrufen (**Kurse jetzt abrufen**), dazu die früherer Jahre, auf deren Kurs ein Beleg wartet,
- die CSV-Datei des BMF selbst hochladen, wenn der Server das Internet nicht erreicht,
- einen Kurs von Hand eintragen, etwa vorläufig für einen Monat, den das BMF noch nicht veröffentlicht hat. Veröffentlicht das BMF den Monat, ersetzt der amtliche Kurs deinen.

Gebuchte Belege und festgeschriebene Rechnungen speichern ihren Kurs selbst und ändern sich nicht mehr.

Hat dir das Finanzamt erlaubt, mit dem Tageskurs umzurechnen (§ 16 Abs. 6 Satz 3 UStG), schaltest du unter **Einstellungen › Fremdwährung** den **Tageskurs** ein; der Haken gilt sofort, ohne Speichern.

An Beleg und Rechnung trägst du dann Kurs und Kursdatum ein.

## Vorlagen für den Zahlungsplan

Unter **Einstellungen › Rechnungen › Vorlagen für den Zahlungsplan** legst du Zahlungspläne an, die du in Angeboten oft brauchst.

Ab Werk gibt es **30/40/30** (Anzahlung 30 % bei Auftragserteilung, Abschlag 40 % bei Lieferung, Rest mit der Schlussrechnung bei Abnahme) und **50/50**, höchstens 20 Vorlagen.

- Jede Vorlage hat einen Namen und Zahlungen mit Bezeichnung, Anteil (Prozent oder fester Betrag) und Fälligkeit als Text. Die letzte Zahlung ist immer der Rest.
- Im Angebot übernimmt **Vorlage übernehmen** eine Kopie; du passt sie dort an. Spätere Änderungen an der Vorlage ändern kein Angebot.

Wie der Plan im Angebot wirkt, steht unter [Zahlungsplan](angebote-positionen.md#zahlungsplan).

## Standardanhänge für Angebote

Unter **Einstellungen › Rechnungen › Standardanhänge für Angebote** hinterlegst du einmal PDF-Dateien, die mit fast jedem Angebot mitgehen, etwa AGB oder eine Widerrufsbelehrung. Es gelten dieselben Regeln wie für [Anhänge am Angebot](angebote-positionen.md#anhänge): nur PDF, bis 20 MB, höchstens zehn.

- Jedes **neue Angebot** bekommt sie beim ersten Speichern als Anhänge. Beim Versand sind sie vorausgewählt; im Entwurf nimmst du einen mit **Entfernen** nach einer Rückfrage heraus, wenn er für dieses Angebot nicht passt.
- Mit dem Festschreiben sind sie wie alle Anhänge mit dem Angebot gesperrt. So bleibt nachvollziehbar, welche Fassung der AGB mit welchem Angebot ging.
- Änderst du die Standardanhänge später, etwa mit neuen AGB, bekommen erst die danach angelegten Angebote die neue Fassung; bestehende Angebote und Entwürfe bleiben, wie sie sind. **Kopieren** übernimmt die Anhänge des kopierten Angebots, nicht die aktuellen Standardanhänge.

## Ablaufende Angebote

Unter **Einstellungen › Rechnungen › Ablaufende Angebote** stellst du ein, wie viele Tage vor „Gültig bis“ ein offenes Angebot zum [Nachfassen](angebote-versenden.md#nachfassen) unter **Zu erledigen** steht: ab Werk sieben, höchstens 90, mit 0 gar nicht.

## KI-Auslesung von Belegen

Optional. E-Rechnungen (ZUGFeRD, Factur-X, XRechnung) liest Haben immer selbst aus. Für andere PDFs und Fotos (JPEG, PNG, WebP) kann ein Modell die Felder vorbefüllen: Lieferant, USt-IdNr., Rechnungsnummer, Datum, Fälligkeit, Beträge je Steuersatz und eine vorgeschlagene Kategorie.

Dafür gibt es zwei Schnittstellen: Claude (Anthropic) und OpenAI-kompatible Dienste.

Beim Ändern eines Zugangs in Haben bleibt der gespeicherte Schlüssel, wenn du das Feld leer lässt. Mit einer neuen Adresse (Schema, Host oder Port) gibst du ihn neu ein.

| | Claude (Anthropic-API) | OpenAI-kompatibel, selbst betrieben | OpenAI-kompatibel, in der Cloud |
| --- | --- | --- | --- |
| Beispiele | fest Claude Opus 5.6 | Ollama, LM Studio, vLLM, `docker model run` | OpenRouter, OpenAI, andere Anbieter mit OpenAI-kompatibler API |
| Einschalten | Zugang unter **Einstellungen › KI-Assistenten und API** oder `ANTHROPIC_API_KEY` ([Anbindungen](installation-ki.md#ki-auslesung-anthropic)) | Zugang unter **Einstellungen › KI-Assistenten und API** oder `EXTRACTION_BASE_URL` und `EXTRACTION_MODEL` ([Anbindungen](installation-ki.md#ki-auslesung-über-openai-kompatible-schnittstelle)) | Zugang unter **Einstellungen › KI-Assistenten und API** oder `EXTRACTION_BASE_URL`, `EXTRACTION_MODEL` und `EXTRACTION_API_KEY` ([Anbindungen](installation-ki.md#ki-auslesung-über-openai-kompatible-schnittstelle)) |
| Wohin der Beleg geht | an Anthropic, dort [mindestens 30 Tage aufbewahrt](installation-ki.md#ki-auslesung-anthropic) | nur an deinen Dienst, er verlässt deinen Server nicht | nur an diesen Anbieter (bei OpenRouter auch an den Anbieter des Modells) |
| PDFs | direkt | standardmäßig [Text und bis zu vier Seitenbilder](belege-ki.md) | standardmäßig [Text und bis zu vier Seitenbilder](belege-ki.md) |
| Kosten | ein paar Cent je Beleg | Rechenzeit auf deinem Server, mit CPU leicht ein bis mehrere Minuten je Beleg | nach Preisliste des Anbieters und Modells |
| Genauigkeit | sehr gut, auch bei Fotos und Kassenzetteln | gut bei sauberen PDFs, schwächer bei Fotos und Kassenzetteln | je nach gewähltem Vision-Modell |

- **Zugang in Haben:** unter **Einstellungen › KI-Assistenten und API › Belegauslesung** wählst du Anthropic, OpenAI, OpenRouter, Ollama oder einen eigenen OpenAI-kompatiblen Dienst, trägst je nach Anbieter Modell, Adresse und Schlüssel ein; Haben speichert den Schlüssel verschlüsselt und zeigt ihn nicht wieder an.

    Adressen für Ollama und eigene Dienste müssen öffentlich erreichbar sein; lokales Ollama richtest du über `EXTRACTION_BASE_URL` ein. Das geht nur, solange der Server keinen Anbieter vorgibt: Ist `ANTHROPIC_API_KEY`, `EXTRACTION_BASE_URL` oder `EXTRACTION_PROVIDER` gesetzt, gilt allein die Umgebung, und das Formular fehlt.
- **Genau ein Dienst:** Welcher gilt, zeigt **Einstellungen › KI-Assistenten und API › Belegauslesung**; darunter stellst du die Grenzen deines Anbieters ein, etwa Tokens pro Minute ([Warteschlange und Grenzen](belege-ki.md#warteschlange-und-grenzen)).
- **Ohne Dienst** bleibt alles lokal, und du füllst die Felder von Hand aus.
- **Immer bestätigt:** Haben bucht einen Beleg erst, wenn du die Felder bestätigt hast. Weicht die Summe vom Gesamtbetrag ab oder ist die Währung nicht Euro, zeigt Haben einen Hinweis.

Mehr unter [KI-Auslesung](belege-ki.md).

## Bankkonten

Bankkonten musst du meist nicht von Hand anlegen.

- **Automatischer Abruf** über Enable Banking, FinTS oder Vivid: Haben legt beim Verbinden die Konten an, die du dabei wählst, bei Vivid alle in Euro mit IBAN, die der Schlüssel freigibt (Einrichtung in [Anbindungen](installation-bankabruf.md#kontoabruf-enable-banking) und Kontoabruf über [FinTS](installation-fints.md#kontoabruf-über-fints) und [Vivid](installation-fints.md#kontoabruf-über-vivid), Ablauf in [Bank](bank-verbinden.md)).
- **Dateiimport** wie DKB-CSV, CAMT.053 oder N26-CSV: Lege das Konto vorher unter **Einstellungen › Bank** mit **Konten hinzufügen › Konto ohne Abruf anlegen** an ([So gehst du vor](bank-import.md#so-gehst-du-vor)).

Name und Zweck eines Kontos (Geschäftskonto, Steuerkonto, Rücklagen, Privatkonto, [Kreditkarte](bank-kreditkarte.md)) änderst du auf der Seite **Bank** mit **⋯ › Name und Zweck …** beim gewählten Konto, auch für automatisch angelegte Konten (siehe [Bank](bank-konto-einstellungen.md#name-und-zweck)).

Jede IBAN gibt es nur einmal. Ohne eigene Wahl buchen alle Bankkonten außer den privaten und den Kreditkarten auf die Bank (SKR03 1200, SKR04 1800), ein eigenes Sachkonto je Konto geht auch ([Sachkonto](bank-konto-einstellungen.md#sachkonto)).

Import, Abgleich und Buchungen sind in [Bank](bank.md) beschrieben.
