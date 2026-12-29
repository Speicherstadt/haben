---
title: "REST-API: Belege hochladen und lesen"
description: >-
  Eingangsbelege über die REST-API hochladen, lesen und herunterladen, mit eigenen Rechten, Kostenstelle beim
  Hochladen und OCR-Text.
---

# Belege

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten). `HABEN`, `TOKEN` sowie Ändern und Löschen: [Beispiele](api-beispiele.md#beispiele).

Ein Dokumentenarchiv, ein Scanner mit eigenem Skript oder ein Werkzeug, das Rechnungen aus einem Postfach oder Kundenportal holt, schickt Eingangsbelege mit `POST /belege` an Haben. Der Beleg geht denselben Weg wie ein Upload unter **Belege**:

- **Formate und Größe** wie beim Upload: PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML (XRechnung, ZUGFeRD), höchstens 20 MB. Haben erkennt das Format am Inhalt, nicht am Dateinamen. Genau eine Datei je Anfrage, im Feld `datei` oder `file` (für Werkzeuge mit festem Feldnamen wie [Paperless-ngx](api-archiv.md#paperless-ngx)); beide zugleich lehnt die API mit `400` ab.
- **Auslesen:** Eine E-Rechnung liest Haben sofort, die Antwort enthält dann schon Lieferant, Nummer, Datum und Beträge. Andere PDFs und Fotos liest die [KI-Auslesung](belege-ki.md) im Hintergrund, wenn sie eingerichtet ist, der Reihe nach ([Warteschlange](belege-ki.md#warteschlange-und-grenzen)); bis dahin steht `extractionStatus` auf `wartet` und dann auf `laeuft`.
- **Nichts wird gebucht.** Der Beleg steht unter Belege als „Zu prüfen“ (`status: "neu"`), eine [Vorlagegrundlage](belege-vertraege.md) (abgelegt oder in Vorlage) ist nicht buchbar. Kategorie, Zahlungsweg und Buchen folgen in Haben oder mit eigenen Rechten [über die API](api-buchen.md).
- **Anzeigename:** Kennt die Quelle einen besseren Namen als den der hochgeladenen Datei, gibt sie ihn im Feld `dateiname` mit. Fehlt die Endung, hängt Haben die des erkannten Formats an.
- **Vorbelegen** lassen sich beim Hochladen eine Notiz (`note`) und die [Kostenstelle](#kostenstelle-beim-hochladen). Lieferant, Nummer, Datum und Beträge nimmt `POST /belege` bewusst nicht an: Sie kommen aus der E-Rechnung oder der Auslesung, die sie sonst überschriebe. Danach ändert sie [`PATCH /belege/{id}`](api-buchen.md), nach einem Upload mit Kostenstelle [nicht alle](#kostenstelle-beim-hochladen).

Hochladen, mit einer Referenz auf das Dokument im Archiv:

```sh
curl -s -X POST "$HABEN/belege" -H "Authorization: Bearer $TOKEN" \
  -F datei=@rechnung.pdf -F externalSource=archiv -F externalId=4711 -F "note=Aus dem Dokumentenarchiv"
```

Die Antwort ist der Beleg mit `url`, dem Link auf seine Seite in Haben, und `issues`, was vor dem Buchen noch fehlt:

```json
{
  "id": "0c9a…",
  "filename": "rechnung.pdf",
  "sha256": "9f2c…",
  "status": "neu",
  "abgelegtAm": null,
  "abgelegtGrund": null,
  "inVorlage": false,
  "booked": false,
  "extractionStatus": "fertig",
  "extractedBy": "zugferd",
  "supplierName": "Hetzner Online GmbH",
  "invoiceNumber": "R0018834512",
  "documentDate": "2026-09-30",
  "buyerOrderReference": "4500012345",
  "despatchAdviceReference": "LS-0815",
  "gross": 3856,
  "externalSource": "archiv",
  "externalId": "4711",
  "issues": ["Kategorie fehlt"],
  "url": "https://haben.example.de/belege/0c9a…"
}
```

**Kein Beleg doppelt.** `externalSource` (Kleinbuchstaben, Ziffern, `.`, `-`, `_`, etwa `archiv`) und `externalId` (die Kennung dort) gibt es nur zusammen; zusammen sind sie eindeutig, auch bei gleichzeitigen Anfragen. Wie beim Upload prüft Haben den Inhalt der Datei (SHA-256): Dieselbe Datei legt über Upload und API keinen zweiten Beleg an; Belege aus einem Dauerbeleg zählen dabei nicht.

| Anfrage | Antwort |
| --- | --- |
| Neue Datei, neue oder keine Referenz | `201` mit dem neuen Beleg |
| Referenz gibt es schon (mit derselben oder einer anderen Datei) | `200` mit dem vorhandenen Beleg, unverändert |
| Dieselbe Datei ohne Referenz | `200` mit dem vorhandenen Beleg, wie der Upload in Haben „schon vorhanden“ meldet |
| Dieselbe Datei mit einer anderen Referenz, oder der Beleg wurde ohne Referenz hochgeladen | `409` mit `existingId`; die Referenz bleibt frei |

Stand abfragen, etwa ob ein Beleg schon geprüft und gebucht ist:

```sh
curl -s "$HABEN/belege?externalSource=archiv&externalId=4711" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/belege?status=neu" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/belege?buyerOrderReference=4500012345" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/belege/0c9a…" -H "Authorization: Bearer $TOKEN"
```

| `status` | Bedeutung | `booked`, `bookedAt` |
| --- | --- | --- |
| `neu` | „Zu prüfen“; `abgelegtAm` „Abgelegt“, `inVorlage` „In Vorlage übernommen“ | `false`, `null` |
| `wartend` | freigegeben, wartet auf den [Kurs](belege-fremdwaehrung.md); nicht festgeschrieben, änderbar | `false`, `null` |
| `gebucht` | festgeschrieben | `true`, Zeitpunkt |

Die Antwort nennt `abgelegtAm` (Ablagezeitpunkt), `abgelegtGrund` (`kein_buchungsbeleg`, optional `: <Freitext>`, `gutschrift` oder `ausgangsrechnung`, wenn dieselbe Datei als Gutschrift oder eigene Rechnung übernommen ist) und `inVorlage` (wahr an einem Dauerbeleg mit angekündigtem Abschlag oder „Kein Beleg?“), sonst `null` bzw. `false`.

Der Filter `status=neu` liefert nur Belege ohne Vorlagegrundlage; der Filter `status=gebucht` zeigt wartende Belege nicht, der Filter „Gebucht“ der Oberfläche schon, `status=wartend` fragt sie direkt ab.

**Bestell- und Lieferscheinnummer:** Die Einzelansicht nennt sie als `buyerOrderReference` (BT-13) und `despatchAdviceReference` (BT-16), wie Haben sie [aus der E-Rechnung](belege-e-rechnung.md#e-rechnungen) kennt. Ein leeres Feld heißt, dass Haben keine Nummer kennt; wann das auch bei einer E-Rechnung so ist, steht dort. Ändern lassen sie sich nicht.

`GET /belege` filtert nach beiden Nummern, einzeln oder zusammen und mit den übrigen Filtern. Es zählt die ganze Nummer, wie die Einzelansicht sie nennt, in derselben Groß- und Kleinschreibung.

Leerzeichen, Tabulatoren und Umbrüche am Rand zählen nicht; sonst lehnt der Filter Steuerzeichen und unsichtbare Formatzeichen mit `400` ab. Nach einer Neuerfassung findet der Filter beide Belege, wenn die Einzelansicht die Nummer an beiden nennt; am stornierten steht `cancelledOn`.

Ein stornierter Beleg bleibt `gebucht`; `cancelledOn` nennt dann das Datum der Gegenbuchung (sonst `null`; siehe [Stornieren](belege-stornieren.md)), und in der Einzelansicht zeigt `replacedById` auf seine Neuerfassung, `replacesId` umgekehrt von der Neuerfassung auf den stornierten Beleg.

Ein gebuchter Beleg ist gesperrt und versiegelt ([Hash-Kette und Siegel](buchhaltung-siegel.md)); dieselbe Referenz liefert weiter diesen Beleg. Löschst du einen ungebuchten Beleg, ist seine Referenz wieder frei. Löschen lässt sich ein Beleg nur in Haben.

Die Einzelansicht nennt dazu die Beträge je Steuersatz (`amounts`) und die Kontierung je Position (`lines`). Gehören die Positionen eines gebuchten Belegs zu Betrieben mit und ohne Vorsteuerabzug, ist `vorsteuerAnteil` am Beleg `null`, ebenso `amounts[].vorsteuerAnteil` eines Satzes, dessen Positionen in Betrieben mit und ohne Abzug liegen. Der abziehbare Anteil steht dann je Position in `lines[].vorsteuerAnteil` (`0` oder `10000`); `vorsteuerAbzug` heißt nur, dass wenigstens eine Position abzieht.

## Datei herunterladen

`GET /belege/{id}/datei` liefert mit dem Recht `belege:dateien` die Datei, wie sie hochgeladen wurde, etwa für die Unterlagen der Steuerberatung:

```sh
curl -sf -o beleg.pdf "$HABEN/belege/0c9a…/datei" -H "Authorization: Bearer $TOKEN"
```

- **Antwort:** `200` als Download unter dem `filename` des Belegs. Den `Content-Type` erkennt Haben am Inhalt: PDF, JPEG, PNG, WebP, HEIC oder `application/xml`; eine übernommene Datei aus einem alten Programm in einem anderen Format kommt als `application/octet-stream`.
- **Jeder Beleg:** auch gebuchte, stornierte und abgelegte. Am Beleg ändert der Abruf nichts.
- **Nur Neues laden:** `sha256` steht schon in `GET /belege` und `GET /belege/{id}`. Kennt dein Werkzeug den Wert, hat es die Datei schon. Als Kennung des Belegs taugt er nicht: Eine [Neuerfassung](belege-stornieren.md) nach dem Storno und die Belege eines Dauerbelegs können dieselbe Datei haben.

## Kostenstelle beim Hochladen

`POST /belege` nimmt in `kost1` und `kost2` die Kennung einer [Kostenstelle](buchhaltung-kostenstellen.md) an, etwa `KFZ_A`. Groß- und Kleinschreibung zählt, ein leeres Feld gilt wie keins:

```sh
curl -s -X POST "$HABEN/belege" -H "Authorization: Bearer $TOKEN" -F datei=@tankquittung.pdf -F kost1=KFZ_A
```

- **Gilt für den ganzen Beleg:** Sobald E-Rechnung oder KI-Auslesung die Positionen liefern, trägt jede betriebliche die Kostenstelle, ein Privatanteil und ein Bescheid über Einfuhrumsatzsteuer nicht. Bis dahin steht sie an einer leeren Position. Ohne KI-Auslesung füllst du diese in Haben aus; eine neue Position dort übernimmt die Kostenstelle. Der Beleg bleibt „Zu prüfen“, und in Haben kannst du sie je Position ändern.
- **Unbekannt oder archiviert:** `422` mit dem Feld in `issues`, es wird nichts angelegt.
- **Beleg schon vorhanden:** Er bleibt unverändert, auch seine Kostenstelle; geprüft wird die mitgeschickte dann nicht.
- **Lesen:** `GET /belege/{id}` nennt die Kennungen je Position in `lines[].costCenters` (`kost1`, `kost2`, sonst `null`).
- **Ändern:** Solange eine Position eine Kostenstelle hat, ersetzt `PATCH /belege/{id}` `lines` nicht; Kategorie und Netto änderst du dann in Haben ([Belege ändern](api-buchen.md)).

## OCR-Text mitschicken

Haben hat keine eigene Texterkennung. Hat das Archiv einen Scan oder ein Foto schon erkannt, schickt es den Text im Feld `ocrText` mit:

```sh
curl -s -X POST "$HABEN/belege" -H "Authorization: Bearer $TOKEN" -F datei=@scan.pdf -F "ocrText=<scan.txt"
```

- **Auslesung:** Der Text geht mit dem Beleg an den [OpenAI-kompatiblen Dienst](installation-ki.md#ki-auslesung-über-openai-kompatible-schnittstelle). So liest auch ein reines Textmodell (`EXTRACTION_INPUT=text`) Scans und Fotos aus. Mit `EXTRACTION_INPUT=bild` und bei Anthropic bleibt er außen vor: Diese lesen die Datei selbst. HEIC-Fotos gehen nie an die KI, ihr Text dient nur der Suche.
- **Vorrang hat die Datei:** Die Auslesung nimmt zuerst E-Rechnungsdaten und die Textebene im PDF. `ocrText` zählt dort nur, wenn keine Seite brauchbaren Text hat.
- **Suche:** Haben findet den Beleg über Wörter aus dem Text. Bei einem PDF mit Textebene durchsucht es `ocrText` statt der Textebene.
- **Prüfen:** Der Beleg bleibt „Zu prüfen“. Nutzt die Auslesung den OCR-Text, steht das als Hinweis am Beleg.
- **Länge:** höchstens 100.000 Zeichen, sonst `400`, und es wird nichts angelegt. In die Auslesung gehen die ersten 40.000.
- **Beleg schon vorhanden:** Er bleibt unverändert, auch sein Text. Für einen besseren Text löschst du den ungebuchten Beleg in Haben und schickst ihn neu.

Die Webhook-Aktion von Paperless-ngx hat [keinen Platzhalter](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#workflow-placeholders) für den Text. Dort schickt ihn ein eigenes Skript statt des Webhooks; es liest ihn im Feld `content` von [`GET /api/documents/{id}/`](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/api.md) und lädt die Datei mit `/api/documents/{id}/download/?original=true`, sonst liefert Paperless-ngx statt des Originals seine Archivfassung.
