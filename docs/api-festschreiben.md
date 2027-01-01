---
title: "REST-API: Rechnungen festschreiben und versenden"
description: >-
  Entwürfe einer freigegebenen Quelle über die REST-API festschreiben und versenden, unbezahlte Entwürfe,
  den Versand durch ein anderes Programm melden und das PDF herunterladen.
---

# Festschreiben und PDF

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten). `HABEN`, `TOKEN` sowie Ändern und Löschen: [Beispiele](api-beispiele.md#beispiele).

## Festschreiben und versenden

`POST /rechnungen/{id}/festschreiben` mit dem Body `{}` schreibt einen Entwurf fest, `{"senden": true}` schickt ihn danach mit der Vorlage an die E-Mail-Adresse des Kunden (bei einer Ersatzrechnung, die den [Empfänger hinter einem Sammelkontakt](rechnungen-fremdsystem-kunden.md#storno-korrektur-und-ersatzrechnung-aus-haben) nennt, an dessen Adresse). Haben macht dabei dasselbe wie **Sofort festschreiben** einer [wiederkehrenden Rechnung](rechnungen-wiederkehrend.md#wiederkehrende-rechnungen): Nummer, PDF, E-Rechnung und Buchung entstehen wie beim Festschreiben von Hand. Der Versand steht an der Rechnung unter **Versand**.

Festgeschrieben wird nur ein Entwurf, der

- die `externalSource` des Tokens trägt, sonst `403`; ohne externe Referenz `422`,
- keine [Abschlags- oder Schlussrechnung](api-abschlaege.md#abschlags--und-schlussrechnung) ist, sonst `422`, auch wenn sie in Haben schon festgeschrieben ist,
- die Zahlungsart `bereits_bezahlt` hat ([Bereits bezahlte Rechnungen](api-rechnungen.md#bereits-bezahlte-rechnungen)), sonst `422`; das gilt auch für eine schon in Haben festgeschriebene Rechnung, die versendet werden soll. Andere Zahlungsarten nur mit dem Haken am Token ([Unbezahlte Entwürfe](#unbezahlte-entwürfe)),
- keinen Hinweis hat, der im Editor das Festschreiben verhindert. Sonst kommt `422` mit den Hinweisen in `issues`.

  Als `422` kommen auch die [Rückfragen](rechnungen-festschreiben.md#wann-haben-nachfragt) zum Rechnungsdatum, zur Kleinunternehmergrenze, zu 0 % auf „Regulär“ und zur Schwelle für Privatkunden in anderen EU-Ländern, die ein Token nicht bestätigen kann. `issues` gibt es nur bei den Hinweisen, jeder andere Grund für `422` steht nur in `message`.

Mit `senden` braucht Haben einen [E-Mail-Zugang](einrichtung-email.md) und am Kontakt eine E-Mail-Adresse. Fehlt eins davon, kommt `422`, und nichts wird festgeschrieben. Bei `422` bleibt der Entwurf unverändert. Stimmt das auffällige Rechnungsdatum, schreibst du den Entwurf in Haben fest. Eine stornierte Rechnung versendet die API nicht (`422`); das geht nur in Haben.

Wird die Rechnung storniert, während der Aufruf wartet und noch keine Mail gegangen ist, meldet er `fehlgeschlagen`. Ändert jemand den Entwurf zwischen Prüfung und Festschreiben, prüft Haben ihn neu; nach drei Änderungen in Folge kommt `422`.

Die [Anhänge](api-abschlaege.md#anhänge-an-rechnungsentwürfen) gehen nur mit, wenn der Dienst das verlangt: `{"senden": true, "anhaenge": true}` schickt alle Anhänge des Entwurfs als eigene Dateien mit, auch die in Haben angehängten, und das Versandprotokoll nennt sie. Eine Auswahl gibt es nur beim Versand in Haben. Nach dem Festschreiben nachgereichte PDFs gehen nicht mit. `anhaenge` ohne `senden` ist ein `400`.

Über Microsoft 365 dürfen die Anhänge samt Rechnung [höchstens 2,5 MB](einrichtung-email-microsoft.md#e-mail-über-microsoft-365) groß sein, das Logo der [Signatur](einrichtung-email.md#signatur) zählt mit:

- Sind sie an einem Entwurf schon ohne die Rechnung größer, kommt `422`, und nichts wird festgeschrieben.
- Überschreitet erst das PDF der Rechnung die Grenze oder ist sie schon festgeschrieben, meldet der Aufruf `fehlgeschlagen`; wiederhole ihn dann ohne `anhaenge` oder wähle beim Versand in Haben weniger Anhänge aus.
- Die Rechnung selbst (PDF, bei XRechnung auch das XML) und das Logo gehen immer mit. Sind schon sie zusammen zu groß, schalte das Logo in der Signatur aus oder hinterlege ein kleineres. Ist die Rechnung allein zu groß, hilft nur der Versand über SMTP.

Die Antwort `200` ist die Rechnung wie bei `GET /rechnungen/{id}`, dazu `festgeschrieben` (`false`, wenn sie schon vorher festgeschrieben war) und `versand.status`:

| `versand.status` | Bedeutung |
| --- | --- |
| `nicht_verlangt` | ohne `senden` |
| `gesendet` | jetzt per E-Mail gegangen |
| `schon_gesendet` | ist schon erfolgreich gegangen oder [als versendet markiert](rechnungen-versenden.md#anders-versendet), keine Mail |
| `fehlgeschlagen` | festgeschrieben, die Mail nicht; `versand.fehler` nennt den Grund |

Der Aufruf lässt sich gefahrlos wiederholen: Eine festgeschriebene Rechnung bekommt keine zweite Nummer, und eine Mail geht nur, solange noch keine erfolgreich gegangen und die Rechnung nicht als versendet markiert ist. Das gilt auch für gleichzeitige Aufrufe: Der zweite wartet, bis der Versand des ersten fertig ist.

Wartende Aufrufe laufen zu Ende, auch wenn du das Token inzwischen widerrufst. Nach `fehlgeschlagen` holt derselbe Aufruf den Versand nach.

### Unbezahlte Entwürfe

Rechnet ein eigener Dienst im Voraus ab, etwa eine Abo-Plattform, soll die Rechnung ohne Klick hinausgehen, bevor sie bezahlt ist. Dafür setzt du beim Anlegen des Tokens unter **Weitere Rechte** unter der **Quelle des Dienstes** den Haken **Auch unbezahlte Entwürfe festschreiben**.

- Mit dem Haken schreibt das Token auch Entwürfe seiner Quelle mit `ueberweisung` oder `lastschrift` fest und versendet sie. Alle anderen Bedingungen oben gelten weiter.
- Die Rechnung ist danach offen wie nach dem Festschreiben von Hand; bezahlt ist sie erst, wenn der [Bankabgleich](bank.md) die Zahlung zuordnet. Den Stand liest `GET /rechnungen/{id}`, das Ereignis `rechnung.bezahlt` meldet ihn ([Webhooks](webhooks.md)).
- Der Haken gehört zum Token und lässt sich nachträglich nicht ändern: Zum Ausschalten widerrufst du das Token und legst ein neues an. Im Änderungsprotokoll stehen mit Zeitpunkt und Konto das Anlegen, die Freigabe unbezahlter Entwürfe als eigenes Ereignis (`unbezahlt-freigegeben`) und der Widerruf; die [Verfahrensdokumentation](verfahrensdokumentation.md) nennt beim Token, ob es auch unbezahlte Entwürfe festschreibt.

## Versand melden

Verschickt ein anderes Programm die Rechnung, erfährt Haben davon über die API und [markiert sie als versendet](rechnungen-versenden.md#anders-versendet). Haben sendet und bucht dabei nichts.

```sh
curl -s -X POST "$HABEN/rechnungen/5f3e…/versendet" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"sentOn":"2026-12-03"}'
```

| Rechnung | Aufruf | Recht |
| --- | --- | --- |
| festgeschrieben, eigene oder übernommene | `POST /rechnungen/{id}/versendet` | `rechnungen:versand-melden` |
| über `POST /rechnungen/extern` eingeliefert, `{id}` wie dort | `POST /rechnungen/extern/{id}/versendet` | `rechnungen:extern` |

- **Body:** `sentOn`, das Datum (nicht in der Zukunft), und optional `sentChannel`: `email` (Vorgabe), `post`, `personal` oder `other`.
- **Wartender Eintrag:** Unter **Zu übernehmen** merkt Haben sich die Meldung und markiert die Rechnung beim Übernehmen. Stand die Mail schon beim Einliefern fest, genügt `sentOn` (und `sentChannel`) in `angaben`, auch bei einer E-Rechnung.
- **Zweiter Aufruf:** ersetzt die Markierung, auch eine in Haben gesetzte samt Notiz. Nur wenn dieselbe Datei direkt in Haben hochgeladen und dort mit Notiz markiert wurde, bleibt sie (`409`). Steht noch eine geplante E-Mail aus, wird nicht markiert: Der Aufruf antwortet `409`, beim Einliefern mit `angaben.sentOn` bleibt `sentOn` in der Antwort `null`.
- **Antwort:** `200`, die Rechnung oder der Eintrag mit `sentOn` und `sentChannel`. Beide stehen auch in `GET /rechnungen`, `GET /rechnungen/{id}` und `GET /rechnungen/extern/{id}`; E-Mails, die Haben selbst verschickt, nennen sie nicht.
- **Fehler:** `404` unbekannt; `409` Entwurf, nicht über die API eingelieferter oder verworfener Eintrag oder [geplante E-Mail](rechnungen-versenden.md#später-senden); `422` fehlendes oder ungültiges Datum, Storno, Korrektur und [beim Umzug übernommene](rechnungen-fremdsystem.md#übernommene-rechnungen-aus-dem-umzug) Rechnungen.

## PDF festgeschriebener Rechnungen und Angebote

`GET /rechnungen/{id}/pdf` und `GET /angebote/{id}/pdf` liefern das gespeicherte PDF: bei eigenen Rechnungen und Angeboten das beim Festschreiben erzeugte, bei übernommenen Rechnungen das aus dem alten Programm. Bei ZUGFeRD steckt das XML im PDF; das XML einer XRechnung liefert die API nicht. Für Rechnungen gilt das auch für Storno und Korrektur. Zu einer als reine XML übernommenen Rechnung gibt es kein PDF (`404`).

```sh
curl -sf -o rechnung.pdf "$HABEN/rechnungen/5f3e…/pdf" -H "Authorization: Bearer $TOKEN"
```

- **Antwort:** `200` mit `Content-Type: application/pdf`, als Download unter dem Namen wie im Anhang der E-Mail: in der Sprache der Rechnung und mit dem Betrieb, der auf dem Beleg steht, etwa `Rechnung-<Nummer>-<Betrieb>.pdf` oder `Invoice-<Nummer>-<Betrieb>.pdf`, bei Angeboten `Angebot-<Nummer>-<Betrieb>.pdf`.
- **Entwurf:** `409`; das PDF entsteht erst beim Festschreiben. Die Vorschau eines Entwurfs gibt es nur in Haben.
