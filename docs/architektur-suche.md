---
title: "Architektur: Schnellsuche und Webhooks"
description: >-
  Wie die Schnellsuche von Haben in PostgreSQL sucht und wie Haben eingehende Webhooks annimmt, prüft und verarbeitet.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Schnellsuche und eingehende Webhooks

## Schnellsuche

Die Schnellsuche (`server/functions/search-query.ts`) fragt die Module über ihre `index.ts` ab und prüft die Rolle bei jeder Anfrage: Die Steuerberatung findet nur festgeschriebene Rechnungen sowie alle Belege, Buchungen und Konten. Die zuletzt geöffneten Einträge speichert der Browser nur als Typ und ID; der Server löst sie mit den aktuellen Berechtigungen auf.

Für die Suche liest der lokale MuPDF-Prozess der Belegvorschau beim Upload und im Job `document_texts` höchstens 50 Seiten und 1.000.000 Bytes Text je PDF. Der Suchtext enthält auch schräg gesetzte Zeilen.

Entfällt Text wegen dieser Grenzen oder der Wortgrenze einer Seite, markiert Haben den Suchtext als gekürzt. Das gilt auch, wenn die Frist von 60 Sekunden je Datei abläuft, nachdem der Leser schon Seiten gelesen hat: Haben speichert diese Seiten. Scans ohne brauchbaren Text, dauerhaft unlesbare Dateien und PDFs, deren Seite die Speicher- oder Zeitgrenze des Lesers reißt, erhalten einen Eintrag ohne Text.

Bei vorübergehenden Lesefehlern bleibt die Datei für den nächsten Lauf offen. Läuft die Frist samt Warten auf den Leser vor der ersten Seite ab, zählt die Datei zum Stapel und der Job liest die nächste. Ist der Leser ausgelastet oder geschlossen, endet der Lauf.

Gesucht wird in PostgreSQL mit GIN-Indizes über `pg_trgm` und `haben_unaccent` („Muller“ findet „Müller“), die Textebene der PDFs über einen `tsvector`-Index ([Entscheidung](adr/suche-pdf-text.md)).

Je Eingabe fragt die Suche nur die Gruppen, die Rolle und Eingabe zulassen (`search-plan.ts`), je Modul in einer Abfrage, deren Teile ihren Index behalten (`server/db/search-parts.ts`). Warum es keinen eigenen Suchdienst gibt und wie gemessen wird: [Entscheidung](adr/suche-postgres.md); wie eine neue Gruppe dazukommt: Skill [`schnellsuche-erweitern`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/schnellsuche-erweitern/SKILL.md).

## Eingehende Webhooks

Unter `/api/eingang/` liegen ausschließlich standardmäßig deaktivierte, signaturgeprüfte Empfänger mit begrenztem Body und begrenzten Anfragen. Sie schreiben nur in ihre eigene Ereignistabelle und lösen keine Löschung, Buchung oder Nachricht aus; ohne vollständige Einrichtung antworten sie mit 404. Ein eigener öffentlicher Proxy-Hostname leitet ausschließlich diesen Präfix weiter, alle anderen Pfade erhalten dort 404; der eBay-Empfänger bleibt anbieterspezifisch ([Einrichtung](installation-bankabruf.md#eingehende-ebay-webhooks)).
