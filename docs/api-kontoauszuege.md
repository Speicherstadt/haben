---
title: "REST-API: Kontoauszüge hochladen"
description: >-
  Kontoauszüge der Bank als PDF oder Bild aus einem Skript nach Haben laden: Sie landen als Entwurf,
  mit dem Recht kontoauszuege:anlegen.
---

# Kontoauszüge hochladen

Ein Skript, das die Kontoauszüge deiner Bank als PDF ablegt, lädt sie mit `POST /kontoauszuege` nach Haben. Dort entsteht ein Entwurf wie beim [Hochladen unter Bank › Kontoauszüge](bank-kontoauszuege.md), mit denselben Prüfungen. Das Token braucht das Recht „Kontoauszüge hochladen“ (`kontoauszuege:anlegen`) unter **Weitere Rechte**.

Adresse und Token stehen wie in den [Beispielen der REST-API](api-beispiele.md) in `HABEN` und `TOKEN`.

```sh
curl -s -X POST "$HABEN/kontoauszuege" -H "Authorization: Bearer $TOKEN" \
  -F "datei=@Kontoauszug_2026_11.pdf" -F "iban=DE89370400440532013000" \
  -F "periodFrom=2026-11-01" -F "periodTo=2026-11-30" \
  -F "number=11/2026" -F "openingBalance=100000" -F "closingBalance=214410"
```

- **Datei:** eine je Anfrage im Feld `datei`, PDF, JPEG oder PNG, höchstens 20 MB. Haben erkennt den Typ am Inhalt und liest aus der Datei nichts: Ein anderes Format ergibt `415`, eine leere Datei `400`, eine zu große `413`.
- **Konto:** `iban` nennt das Konto in Haben, mit oder ohne Leerzeichen. Für ein Konto ohne IBAN nimmst du `bankAccountId`, die Kennung hinter `konto=` in der Adresse der Seite **Kontoauszüge**; nur eines von beiden. Ein unbekanntes oder [ausgeschlossenes](bank-konto-entfernen.md#fremdes-konto-ausschließen) Konto ergibt `404`.
- **Angaben:** `periodFrom` und `periodTo` als Datum (`2026-11-30`) zwischen 2000 und 2100, der letzte Tag nicht in der Zukunft (`422`). `number` sowie `openingBalance` und `closingBalance` in ganzen Cent sind freiwillig.
- **Umsätze:** Der Entwurf beginnt ohne Umsätze. Öffnest du ihn in Haben mit **Bearbeiten …**, sind die Umsätze im Zeitraum vorgewählt, auch die erst später abgerufenen; mit **Als Entwurf speichern** stehen sie auf dem Auszug, danach schreibst du ihn fest.
- **Wiederholen:** Dieselbe Datei noch einmal legt nichts an und gibt den vorhandenen Auszug unverändert mit `200` zurück, auch mit anderen Angaben und auch, wenn er inzwischen festgeschrieben ist. Liegt sie an einem anderen Konto, kommt `409` mit `existingId`. Ein stornierter oder in Haben gelöschter Auszug zählt nicht: Seine Datei legt einen neuen Entwurf an.
- **Antwort:** `201` mit `id`, Konto, Datei (`filename`, `mimeType`, `sha256`), den Angaben, `locked` und `url`, der Adresse der Kontoauszüge dieses Kontos in Haben.

## Was das Token sieht

Es legt Kontoauszüge nur als Entwurf an. Es liest keine Umsätze und keine Auszüge, außer dem, den es mit derselben Datei schon gibt. Die Antwort nennt Name und IBAN des Kontos, und `404` verrät, ob es zu einer IBAN ein Konto in Haben gibt; ändern, löschen, festschreiben und stornieren kannst du sie nur in Haben. Wie du ein Token anlegst und was für alle Tokens gilt, steht unter [REST-API](api.md#einrichten) und [Sicherheit](api-grundlagen.md#sicherheit).

[Zurück zur REST-API](api.md)
