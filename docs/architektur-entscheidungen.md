---
title: "Architektur: Entwurfsentscheidungen"
description: >-
  Warum Haben so gebaut ist: Journal als Quelle, Positionen, Microsoft 365, TanStack Redact, KI-Auslesung,
  Typst-Vorschau und mehr.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Entwurfsentscheidungen

Der [Fachentwurf zur Bilanzierung erhaltener Anzahlungen bei GmbH und UG](adr/erhaltene-anzahlungen.md)
aus [#750](https://github.com/Speicherstadt/haben/issues/750) ist als Entscheidung noch nicht angenommen; seinen vom
Maintainer bestätigten Kern setzt Haben um ([Anzahlungen vor Leistung](buchhaltung-anzahlungen.md)).

Entscheidungen mit längerer Begründung stehen unter der Tabelle.

| Entscheidung | Warum |
| --- | --- |
| Ganze Cent statt Dezimalzahlen | Keine Rundungsfehler durch Gleitkomma; Summen stimmen auf den Cent mit Rechnung und ELSTER überein |
| Unveränderbarkeit per Postgres-Trigger | GoBD verlangt, dass festgeschriebene Daten nicht geändert werden. Trigger greifen auch bei Fehlern im Code und bei SQL von Hand, auch bei `TRUNCATE`. Mit [getrennten Rollen](installation-konfiguration.md#getrennte-datenbankrollen) kann die laufende App sie nicht abschalten. Der Betreiber behält vollen Zugriff auf Server und Datenbank; den Nachweis tragen Hash-Kette, Siegel und Backups ([Technik](architektur-sicherheit.md#unveränderbarkeit-und-manipulationserkennung)) |
| Korrektur nur durch neue Zeilen | Storno, Gegenbuchung, Gegenzeile und berichtigte Voranmeldung lassen den ursprünglichen Stand sichtbar, statt ihn zu überschreiben |
| Audit-Log per Trigger mit Nutzer aus der Transaktion | Lückenlos, ohne dass jede Funktion selbst protokollieren muss. Akteur ist die ID des Kontos; Name, E-Mail und Rolle dazu stehen über den Trigger auf `user` in derselben Kette, auch nach dem Entfernen eines Zugangs |
| Feste Rollen, Passkey | Statt eines allgemeinen Rollenmodells gibt es drei feste Rollen: Inhaber mit allen Rechten, einer oder mehrere gleichberechtigte, die Steuerberatung, die nur liest, und `vertrieb`, der nur im Verkauf schreibt. Konten entstehen nur per Einladung, die Vorgabe jeder neuen Funktion ist „nur Inhaber“; so bleibt die Angriffsfläche klein. Weitere Rollen kommen erst, wenn sie gebraucht werden ([Anmeldung](architektur-anmeldung.md)) |
| Server Functions statt eigener REST-API für die Oberfläche | Typsichere Aufrufe von der Seite bis zur Datenbank in einem Projekt; HTTP-Routen für Dateien. Fremde Werkzeuge bekommen eine eigene, versionierte REST-API (`/api/v1`), die über dieselben Module geht |
| Fachlogik in `packages/core` ohne Ein- und Ausgabe | Buchungssätze, EÜR und Steuerberechnung sind ohne Datenbank testbar |
| Hauptbuch als einziger Schreiber des Journals | Festschreiben, Kontenrahmen und die Prüfung der Firmendaten stehen an einer Stelle; neue Buchungsarten können nichts davon vergessen |
| Transaktion ausdrücklich übergeben statt implizit beitreten | Wer eine Funktion aufruft, sieht, in welcher Transaktion sie liest; `underSendLock` arbeitet bewusst auf anderen Verbindungen und bleibt davon unberührt |
| Dateien unter SHA-256 | Keine Dubletten, Integrität bei jedem Lesen prüfbar, Hash im Export als Nachweis |
| ERiC im Kindprozess | Eine abstürzende native Bibliothek reißt die Anwendung nicht mit |
| Bun als Laufzeit und Paketmanager | Ein Programm statt Node, npm, pnpm und tsx; TypeScript läuft ohne Build (ERiC-Worker, Migrationen, Skripte). Ausgeliefert wird ohnehin als Container. Die Prüfung aller Nachrichten mit dem echten ERiC (`eric-echt.test.ts`) läuft unter Bun wie zuvor unter Node |
| Jahresexport als Stream | Ein Jahr mit vielen Belegen braucht kaum Arbeitsspeicher; die Prüfsummen entstehen beim Packen |
| Keine Job-Queue | Ein Prozess, eine Datenbank, einfacher Betrieb. Die einzigen langen Aufgaben sind wiederholbar bzw. fortsetzbar |
| PDF-Briefpapier mit MuPDF | Typst kann ein PDF in PDF/A-3b nicht direkt einbetten. Der isolierte Leser der Belegvorschau wandelt die erste Seite in ein PNG mit 200 dpi um. Die gedrehte Seitengröße bestimmt die Pixelmaße. Die [Größenlimits für Briefpapier](beleggestaltung-briefpapier.md#briefpapier) gelten auch für das erzeugte PNG. |

## Voranmeldung und EÜR aus dem Journal, Abgleich gespeicherter Daten gegen das Journal

Wie bei DATEV kommen die Kennzahlen der Voranmeldung (`umsatzsteuer/vat-journal.ts`) und die EÜR (`auswertungen/euer-quelle.ts`) aus Konto und Steuerschlüssel der Buchungen.

- Statt eines zweiten Rechenwegs aus den Nebenbüchern (#1116) prüft der Abgleich das Journal gegen Gespeichertes und in sich.
- Daneben rechnet die Voranmeldung nur, was das Journal nicht trägt, etwa die Privatnutzung von Fahrzeugen.
- Freie Buchungen mit Steuerschlüssel nie mit Vorsteuer: Der Vorsteuerabzug braucht eine Rechnung (§ 15 Abs. 1 Nr. 1 Satz 2 UStG).

Hintergrund: [Journal als Quelle](adr/journal-als-quelle.md), [nur noch das Journal](adr/journal-einzige-quelle.md).

## Belege aus Positionen, Altbestand gelesen statt umgeschrieben

- Jeder neue und offene Beleg trägt Kategorie, eigenes Konto und Privatanteil nur in seinen Positionen (`document_splits`), ein Privatanteil ist eine Position `privatentnahme`; die Beträge je Satz in `document_amounts` folgen daraus.
- Festgeschriebene Belege ohne Positionen bleiben versiegelt, wie sie sind: `belege/positionen.ts` liest sie als eine Position je Satz, ihr Privatanteil bleibt der Prozentsatz am Beleg; eine View wäre eine zweite Fassung davon in SQL.

Hintergrund: [Entscheidung: Belege aus Positionen](adr/belege-positionen.md).

## E-Mail über Microsoft 365 nur App-only, ohne Upload-Session

Ein zweiter Versandweg neben SMTP hinter demselben `send()` mit Protokoll (`transport`).

- **App-only:** Haben sendet unbeaufsichtigt (wiederkehrende Rechnungen, Erinnerungen); ein delegiertes Token einer Person könnte ablaufen, deshalb Client Credentials über `@azure/msal-node`, bevorzugt mit Zertifikat, das Geheimnis wie jedes andere in `ciphertext`.
- **Ohne Upload-Session:** Nur `Mail.Send`: Anhänge über 2,5 MB bräuchten eine Upload-Session und damit `Mail.ReadWrite`, also Lesezugriff auf die Postfächer; Haben bricht dann vor dem Senden mit einer Meldung ab (`graph/message.ts`).
- **Wiederholen:** Wiederholt wird nur bei 429 und 503, nicht nach einer Zeitüberschreitung, sonst ginge eine Rechnung womöglich doppelt hinaus (`graph/send.ts`).

Hintergrund: [Entscheidung E-Mail über Microsoft Graph](adr/mail-graph.md).

## TanStack Redact statt React

- Gleiche API, der Code importiert weiter aus `react`; das Plugin leitet die Imports beim Bauen um.
- Das Start-Bundle im Browser schrumpft von rund 94 auf 49 KB (gzip).
- Redact rendert synchron ohne Time-Slicing, das braucht Haben nicht.
- Ändert eine Liste ihre Länge, hängt Redact anders als React die Elemente ohne `key` dahinter neu ein, ihr Zustand geht verloren; eine eigene Komponente für die Liste verhindert das.
- Die Version ist fest gepinnt, weil Redact noch 0.x ist; die Tests aus der Wurzel laden das Plugin ebenfalls (`vitest.config.ts`), damit sie prüfen, was ausgeliefert wird; zurück zu React geht es, indem man `redact()` aus beiden Dateien nimmt.

## KI-Auslesung optional, auch selbst betrieben

- Ohne Anbieter oder mit eigenem Modell bleiben alle Daten auf dem eigenen Server; E-Rechnungen werden ohnehin direkt gelesen.
- Über dieselbe OpenAI-kompatible Schnittstelle gehen auch Cloud-Dienste wie OpenRouter, ohne eigenen Anbieter im Code.
- Genau ein Anbieter, kein Ausweichen auf einen anderen.
- Anthropic nimmt bis Claude 5.5 höchstens 16 Felder an, die `null` erlauben ([Grenzen](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/earlier-models#complexity-limits)). Für Claude Opus 5.6 gilt das nicht, aber nach einer Ablehnung kann nur ein Modell [bis 5.5](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/fallback-models#permitted-fallback-models) einspringen, und mit einem zu großen Schema bliebe es ohne Meldung bei der Ablehnung. Fehlende Texte fragt Haben bei Anthropic deshalb als leeren Text ab und speichert sie wie sonst als `null` (`extraction-anthropic-format.ts`).
- Eingestellt über Umgebungsvariablen wie die übrigen Dienste. Ohne Zugriff auf die Umgebung (gehostet, NAS) lässt sich der Zugang auch in den Einstellungen eintragen, den Schlüssel verschlüsselt: Anthropic, OpenAI, OpenRouter, Ollama oder ein eigener OpenAI-kompatibler Dienst; er gilt nur, wenn die Umgebung keinen Anbieter vorgibt.

## Vorschau mit Typst statt HTML-Nachbau

Eine Vorlage statt zweier, die auseinanderlaufen können; Umbrüche und Seiten stimmen. Gemessen wurde Kompilieren plus SVG bei laufender Eingabe, auf einem MacBook Pro mit Apple M5 Pro (18 Kerne, 64 GB), im Linux-Container (OrbStack, arm64), mit `docker run --cpus` und `--memory` gedrosselt; ein echter schwacher Rechner ist nicht gemessen:

| CPUs | Je Seite | Bei 80 Positionen |
| --- | --- | --- |
| 4 | 4 ms | 19 ms |
| 0,25 | 13 ms | 205 ms |
| 0,1 | 198 ms | 603 ms |

Der Render-Prozess bleibt warm, bekommt nichts aus der Umgebung der App, kein Netz und wird nach 5 s oder ab 1 GB belegtem Speicher hart beendet (`render-client.ts`).

Die PDFs der eingebauten Vorlagen, neben Belegen auch Kassenbuch, BWA oder Lohnabrechnung, setzt ein zweiter Prozess derselben Bauart (`satz.ts`), mit 2 Minuten und 4 GB: Ein Kassenbuch mit 5.000 Zeilen braucht 3 s und 1,5 GB. Nur der Bewirtungsbeleg hat wegen seiner Fotos einen eigenen, mit 30 s und 2 GB. Die App rechnet währenddessen weiter, und endet der Prozess vorzeitig, scheitert nur dieses Dokument.

## Belegvorschau aus Seitenbildern vom Server, MuPDF im eigenen Prozess

- Die Vorschau hängt nicht an der PDF-Anzeige des Browsers, und Bild und Wörter mit Lage kommen aus einer Quelle, sodass der Text genau über dem Bild liegt (`@speicherstadt/pdf`).
- MuPDF läuft als WebAssembly ohne Systempaket, aber nie im Serverprozess: ein eigener Prozess liest die fremde Datei, wird bei zu viel Zeit oder Speicher beendet und endet nach einer Minute ohne Auftrag von selbst; ein kaputtes oder bösartiges PDF trifft die App nicht.
- Mehrere Server-Bundles können denselben Leser nutzen. `isPdfError` erkennt seine Fehler auch dann, wenn jedes Bundle eine eigene Kopie des PDF-Bausteins enthält.
- Die geöffnete Belegvorschau schickt je angemeldetem Nutzer höchstens 16 Aufträge gleichzeitig an den Leser, über alle Belege hinweg. Seitenangaben, Bilder, Texte und Suchen teilen sich diese Grenze.

    Treffer im Cache und Anfragen nach derselben laufenden Arbeit belegen keinen weiteren Platz; Suchen merkt sich der Server nicht. Bei Auslastung fragt die offene Vorschau Text, Suche und Fundstellen mit wachsender Pause erneut an.
- Ein PDF-Leser im Browser (pdf.js) bräuchte in jeder App ein eigenes Bundle mit Worker und läse die fremde Datei im Browser der angemeldeten Person.
- Beleg- und Rechnungsliste nutzen denselben MuPDF-Prozess für die erste Seite (160 Pixel an der längeren Kante). Für beide Listen zusammen laufen höchstens zwei Umwandlungen gleichzeitig. Anfragen für dieselbe Datei teilen sich ein Vorschaubild. Bei Lesefehlern bleibt das Belegsymbol sichtbar.
- Bei WISO-Kontaktlisten richtet Haben die Zeilen aller Textblöcke einer Seite mit `alignTableRows` (`matchByOverlap`) am gemeinsamen Tabellenkopf aus. Bei einer gekürzten Textebene bricht der Import jeder WISO-Liste ab.
- Bei eigenen Layouts prüft Haben die Beispiele in PDF-Reihenfolge und spaltenweise je Textblock. Bei mehr als 20° Abstand zur nächsten waagerechten oder senkrechten Achse liefert der Leser die Zeile separat. Beide Ausgaben bewahren die Groß- und Kleinschreibung des PDFs. Bei unvollständiger Auslesung bricht die Prüfung ab.
- Beim Belegupload prüft Haben die ersten fünf PDF-Seiten auf Hinweise zu eigenen Ausgangsrechnungen. Haben liest jede Spalte von oben nach unten: Anschrift und Infoblock bleiben auch auf gleicher Höhe getrennt, und eine Beschriftung gehört zum Wert darunter. Bei einem Lesefehler oder einer abgeschnittenen Seite entfällt die Auswertung der Textebene, der Upload läuft weiter.
- Für die Bildeingabe bei OpenAI-kompatiblen Diensten rendert derselbe Leser die Seiten nacheinander als PNG mit 1600 Pixeln an der längeren Kante. An der Seitenzahl erkennt Haben, ob weitere Seiten über dem eingestellten Limit liegen.

    Für die Texteingabe ordnet der PDF-Baustein die Tabellenzellen auch bei gedrehten Seiten zeilenweise an. Seiten ohne Text behalten ihre Nummer, damit die Hinweise zu den Seitenbildern passen.

## Altbestand aus Umzügen getrennt

Gilt für jede Quelle in `LEGACY_SOURCES`. Archivierte Belege bleiben unverändert und zählen weder in Voranmeldung noch in Auswertungen; Teil der Buchhaltung werden nur ausdrücklich übernommene offene Posten.

Für Originaljournale und Zahlungsbezüge siehe [Belegimport](belegimport.md#zahlungen-journal-und-eür), für deren zeitliche Berücksichtigung die [EÜR](auswertungen-euer.md#eür-nach-zufluss-und-abfluss) und für außerhalb von Haben abgegebene Voranmeldungen den [Abgabevermerk](umsatzsteuer-abgeben.md#abgabe-außerhalb-von-haben-vermerken).
