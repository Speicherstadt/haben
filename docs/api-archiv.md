---
title: "REST-API: Paperless-ngx und Archiv-Kopie"
description: >-
  Paperless-ngx an die REST-API von Haben anbinden und im Archiv nur eine Kopie behalten, mit Skript zum
  Löschen nach der Übergabe.
---

# Dokumentenarchive anbinden

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten). `HABEN`, `TOKEN` sowie Ändern und Löschen: [Beispiele](api-beispiele.md#beispiele).

## Paperless-ngx

Paperless-ngx schickt neue Dokumente mit einem Workflow ohne eigenen Code an Haben. Die Workflow-Aktion „Webhook“ hängt die Datei im Feld `file` an; Haben nimmt sie dort wie im Feld `datei` an.

Erkannten Text mitschicken: [OCR-Text](api-belege.md#ocr-text-mitschicken).

- **Auslöser:** „Dokument hinzugefügt“, gefiltert etwa auf einen Tag oder Dokumenttyp wie „Eingangsrechnung“.
- **Aktion „Webhook“:** URL `https://<haben>/api/v1/belege`, Header `Authorization: Bearer <Token>` (Token mit `belege:anlegen`), Parameter statt JSON-Body, „Dokument anhängen“ an.
- **Parameter:** `externalSource` = `paperless`, `externalId` = `{{ doc_id }}`, `note` = `Paperless: {{ doc_title }} ({{ correspondent }}) {{ doc_url }}`, `dateiname` = `{{ doc_title | replace("/", "-") }}`. Die Platzhalter rendert Paperless mit Jinja, also in doppelten geschweiften Klammern.

`{{ doc_title }}` ist der Titel beim Hinzufügen; benennt Paperless das Dokument später um, behält der Beleg seinen Namen. `replace` ersetzt Schrägstriche, die Haben sonst als Pfad wegließe. Ohne `dateiname` heißt der Beleg wie die ursprünglich eingeworfene Datei, etwa `document.pdf` ([Platzhalter in Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#workflow-placeholders)).

Ein endgültig fehlgeschlagener Webhook wird später nicht automatisch nachgeholt. Bei einem abgelaufenen oder widerrufenen Token antwortet Haben mit `401`. Ein Token gilt höchstens ein Jahr; trage vor „gültig bis“ unter **API-Tokens** ein neues in den Header des Workflows ein.

Behebe die Ursache und sende die Dokumente erneut, etwa über den Auslöser „Dokument aktualisiert“ mit einem Tag als Filter. [Workflow-Auslöser in Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#types-workflow-trigger-types)

Verwende beim Nachversand dieselben Werte für `externalSource` und `externalId`. So erkennt Haben einen bereits angelegten Beleg ([Belege](api-belege.md#belege)). Die Platzhalter im Header ersetzt Paperless nicht; das Token steht dort im Klartext, also nur ein Token mit `belege:anlegen`.

## Im Archiv nur eine Kopie behalten

Nach dem Hochladen liegt der Beleg im Archiv und in Haben. Das Original bleibt in Haben: Es ist aufzubewahren ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)) und mit dem Buchen gesperrt und versiegelt. Die Kopie im Archiv kannst du danach löschen. Haben löscht dort nichts, das übernimmt ein Skript, etwa einmal am Tag:

1. Gebuchte Belege der Quelle abfragen, mit einem Token für `belege:lesen`: `GET /belege?externalSource=archiv&status=gebucht`. Bei mehr als 500 Belegen mit `offset` weiterblättern, bis `total` erreicht ist.
2. Je Eintrag das Dokument mit der Kennung aus `externalId` im Archiv löschen, aber nur, wenn seine Datei denselben `sha256` hat. Die Kennung allein genügt nicht: Eine neue Fassung im Archiv oder ein neu aufgesetztes Archiv, das wieder ab 1 zählt, hat Haben nie gespeichert.

Für Paperless-ngx, mit der Quelle `paperless` wie oben:

```sh
offset=0
antwort=$(mktemp)
while
  seite=$(curl -sSf "$HABEN/belege?externalSource=paperless&status=gebucht&limit=500&offset=$offset" -H "Authorization: Bearer $TOKEN") || exit 1
  [ "$(printf '%s' "$seite" | jq '.data | length')" -gt 0 ]
do
  printf '%s' "$seite" | jq -r '.data[] | select(.externalId | test("^[0-9]+$")) | "\(.externalId) \(.sha256)"' | while read -r id sha256; do
    dokument="$PAPERLESS/api/documents/$id"
    code=$(curl -s -o "$antwort" -w '%{http_code}' "$dokument/metadata/" -H "Authorization: Token $PAPERLESS_TOKEN")
    [ "$code" = 404 ] && continue
    if [ "$code" = 200 ] && [ "$(jq -r .original_checksum "$antwort")" = "$sha256" ]; then
      curl -sSf -X DELETE "$dokument/" -H "Authorization: Token $PAPERLESS_TOKEN" || echo "Dokument $id nicht gelöscht" >&2
    else
      echo "Dokument $id nicht gelöscht: HTTP $code oder andere Datei als in Haben" >&2
    fi
  done
  offset=$((offset + 500))
done
rm "$antwort"
```

Paperless-ngx verschiebt das Dokument mit allen seinen Versionen in den [Papierkorb](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#document-trash) und löscht es dort standardmäßig nach 30 Tagen (`PAPERLESS_EMPTY_TRASH_DELAY`). Schon gelöschte Dokumente (`404`) überspringt das Skript.

Ohne Skript geht es mit der Workflow-Aktion [„In den Papierkorb“](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#move-to-trash-workflow-action-move-to-trash) neben dem Webhook. Paperless-ngx prüft dabei nicht, ob Haben die Datei gespeichert hat: Schlägt der [Webhook](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/src/documents/workflows/webhooks.py) fehl oder kennt Haben die Kennung schon, bleibt nur die Frist des Papierkorbs, um das Dokument wiederherzustellen. Sicherer ist das Skript.

Danach ist die Datei in Haben die einzige: Richte vorher ein [Backup](installation-backup.md) ein.
