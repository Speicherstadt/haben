---
title: "Architektur: TanStack Start, Bun und PostgreSQL"
description: >-
  Aufbau von Haben: eine Anwendung mit TanStack Start auf Bun, PostgreSQL als Datenbank, die Pakete und Apps
  und wo die Teile beschrieben sind.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Architektur

Haben ist eine einzelne Anwendung auf Basis von TanStack Start, die unter Bun läuft, mit PostgreSQL als einziger Datenbank und einem Verzeichnis für Belegdateien. Für die Entwicklungsumgebung siehe [Entwicklung](entwicklung.md), für den Betrieb [Installation](installation.md).

## Die Teile im Einzelnen

<div class="grid cards" markdown>

- :material-code-tags: **[Module im Server](architektur-module.md)**

    Fachbereiche und ihre Grenzen.

- :material-book-open-variant: **[Daten und Abläufe](architektur-ablauf.md)**

    Festschreiben, Hauptbuch, Zuordnen.

- :material-file-document-edit-outline: **[Dateien und Hintergrund](architektur-dateien.md)**

    Ablage, Uploads, Zeitpläne.

- :material-file-certificate-outline: **[ELSTER und E-Rechnung](architektur-elster.md)**

    ERiC-Worker, Gateway, XML.

- :material-shield-check-outline: **[Unveränderbarkeit](architektur-sicherheit.md)**

    Trigger, Hash-Kette, Sicherheit.

- :material-map-outline: **[Entwurfsentscheidungen](architektur-entscheidungen.md)**

    Was gewählt wurde und warum.

- :material-chart-box-outline: **[Suche und Webhooks](architektur-suche.md)**

    Schnellsuche, eingehende Webhooks.

</div>

## Überblick

```mermaid
flowchart LR
  Browser["Browser<br/>React-API mit TanStack Redact, PWA"] -->|HTTPS| Caddy["Caddy<br/>Reverse Proxy"]
  Caddy --> Web

  subgraph Web["apps/web · TanStack Start auf Bun"]
    Routes["routes/<br/>Seiten und Loader"] --> Functions["server/functions/<br/>Server Functions + authMiddleware"]
    Api["routes/api/<br/>Downloads, Export, Auth"]
    Functions --> Services["server/modules/<br/>Dienste je Fachbereich"]
    Api --> Services
    Services --> Packages["packages/<br/>core · dokumente · import · elster<br/>dazu aus bausteine: einvoice, gobd-kern, …"]
  end

  Services --> Postgres[("PostgreSQL<br/>Daten, Trigger, Audit-Log")]
  Services --> Files[("DOCUMENTS_DIR<br/>Dateien unter SHA-256")]
  Packages --> Worker["ERiC-Worker<br/>Kindprozess je Aufruf"] --> Elster["ELSTER"]
  Services -.->|optional| Anthropic["Anthropic API<br/>Belegauslesung"]
  Services -.->|oder| Local["OpenAI-kompatibler Dienst<br/>z. B. Ollama, OpenRouter"]
  Packages -.->|Umzug| Lexware["Lexware Office, sevDesk<br/>Public API"]
  Packages -.->|optional| Banking["Enable Banking<br/>Kontoabruf (PSD2)"]
  Packages -.->|optional| Fints["Banken über FinTS<br/>Kontoabruf (PIN/TAN)"]
  Packages -.->|optional| Vivid["Vivid Business API<br/>Kontoabruf (API-Schlüssel)"]
  Packages -.->|optional| Stores["Google Play, App Store Connect<br/>Finanzberichte"]
```

Der Browser spricht nur mit der eigenen Anwendung. Seiten laden ihre Daten über Server Functions; Dateien (Rechnungs-PDFs, Belege, Protokolle, CSV, ZIP) kommen über eigene API-Routen. Nach außen verbindet sich der Server nur mit:

- **ELSTER** über ERiC, dazu `download.elster.de` für das ERiC-Paket,
- optional der **Anthropic-API** oder einem **OpenAI-kompatiblen KI-Dienst** (selbst betrieben oder in der Cloud),
- **Enable Banking**, **Vivid** oder über **FinTS** direkt mit der Bank für den Kontoabruf,
- **Google Play** und **App Store Connect** für die Finanzberichte der App-Stores,
- dem **Datenportal des BMF** für die Umrechnungskurse,
- **GitHub** (`api.github.com`) für die neueste stabile Version (abschaltbar mit `HABEN_UPDATE_CHECK=off`),
- dem **BZSt** (`api.evatr.vies.bzst.de`) für die [Bestätigung ausländischer USt-IdNrn.](kontakte-ust-idnr.md#ust-idnr-bestätigen) am Kontakt, vor dem Festschreiben und Buchen, in der Zusammenfassenden Meldung und monatlich im Hintergrund (abschaltbar mit `HABEN_EVATR=off`),
- dem **eigenen Mailserver** (SMTP, IMAP)
- und während des Umzugs mit **Lexware Office** oder **sevDesk**.

## Module

Hier steht, wofür jedes Paket und jede App zuständig ist; die Module im Server und ihre Grenzen stehen unter [Module im Server](architektur-module.md). Welche Datei was tut, steht im Kopfkommentar der Datei und in der `index.ts` des Moduls.

### Pakete

| Paket | Aufgabe |
| --- | --- |
| `packages/core` | Reine Fachlogik ohne Ein- und Ausgabe und ohne Datenbank: Cent-Beträge, Zeiträume und Fristen, Kontenrahmen (`kontenplan.ts`), Buchungssätze, Kennzahlen der Voranmeldung und EÜR-Zeilen aus dem Journal, Lohnsteuer nach PAP und Sozialversicherung, BWA, Liquiditätsvorschau, SEPA, Vorschläge für den Bankabgleich. Alles, was sich ohne Postgres testen lässt, gehört hierher |
| `packages/dokumente` | Daten von Haben → druckfertige Dokumente: Rechnung, Angebot, Mahnung, Lohnabrechnung und weitere PDFs mit Typst (Vorlagen in `templates/`), die Abbildung auf das Modell der E-Rechnung nach EN 16931 und der Feldvertrag der eigenen Layouts (`layout-schema.ts`) |
| `packages/import` | Daten von außen → Haben: Parser für Kontoauszüge und Exporte der Zahlungsdienstleister, DATEV-Buchungsstapel lesen und schreiben, CSV-Import, Leser und Clients für die Umzüge (Lexware Office, sevDesk, BuchhaltungsButler, Accountable, WISO) und für den Abruf von Banken (Enable Banking, FinTS, Vivid), Zahlungsdienstleistern und App-Stores; dazu der Importvertrag, den jede Lieferung erfüllen muss (`importvertrag/`) |
| `packages/elster` | Alles, was an ELSTER geht: `ElsterClient` mit echtem ERiC-Client (Kindprozess, siehe [ERiC-Worker](architektur-elster.md#eric-worker)) und simuliertem Client, das XML der Anmeldungen und Erklärungen, Abruf von Postfach und Belegen, Feldkennungen für Mein ELSTER (`felder.ts`) |
| `@speicherstadt/gobd-kern` (aus [bausteine](entwicklung.md#pakete-aus-bausteine)) | Bausteine der Unveränderbarkeit ohne Bezug auf Haben: Dateispeicher unter SHA-256, auf Wunsch verschlüsselt, Dateityp am Inhalt, Prüfwert der Hash-Kette, `index.xml` nach dem Beschreibungsstandard ([#935](https://github.com/Speicherstadt/haben/issues/935)) |
| `@speicherstadt/einvoice` (aus bausteine) | Nur das Format der E-Rechnung nach EN 16931: CII, UBL, ZUGFeRD im PDF/A-3, eingehende E-Rechnungen lesen |
| `@speicherstadt/pdf` (aus bausteine) | Fremde PDFs lesen (Seiten, Seitenbild, Wörter mit Lage) mit MuPDF in einem eigenen Prozess mit Zeit- und Speichergrenze ([#2155](https://github.com/Speicherstadt/haben/issues/2155)) |

Dazu aus [bausteine](entwicklung.md#pakete-aus-bausteine): `@speicherstadt/auth-security`, `@speicherstadt/auth-baseline` (Mindestwerte der Anmeldung), `@speicherstadt/mail` (TLS-Pflicht für SMTP und IMAP), `@speicherstadt/mcp` (MCP-Endpunkt mit `Origin`-Prüfung) und `@speicherstadt/secrets` (Verschlüsselung der [Belegdateien](installation-konfiguration.md#belegdateien-verschlüsseln)).

**Länderpaket:** Ein Fork für ein anderes Land (wie [Haben AT](https://github.com/Speicherstadt/haben-at)) ersetzt deutsche Vorgaben an genau einer Stelle: `apps/web/src/lib/land.ts` exportiert `land: Land` (Typ `Land` und Standard `LAND_DE` in `packages/core/src/laenderpaket.ts`). In Haben ist das `LAND_DE`; der Fork überschreibt dort Felder über `{ ...LAND_DE, ... }`. Österreichische Werte und Regeln liegen nur in Haben AT.

- `inland`: Ländercode der Installation ([ISO 3166-1](https://www.iso.org/iso-3166-country-codes.html)). Mit ihm vergleichen die Prüfungen der Ausgangsbelege Kundenland und Leistungsort (`treatmentIssues`, `outgoingTaxIssues` verlangen ihn), die Shop-Anbindung das Land der Store-Gesellschaft. Er ist die Vorgabe für neue Kontakte (Formular, REST) und Lieferanschriften und das Ausstellerland (BT-40) neuer Belege; die E-Rechnung prüft gegen dieses Ausstellerland, und eine Anschrift dort bekommt keine Länderzeile.

    Festgeschriebene Belege behalten ihr Land. CSV- und DATEV-Import und der SQL-Default von `contacts.land` bleiben bei `DE`.
- `firmenPlz` und `eigeneUstId`: Format der PLZ beider Firmenanschriften und der eigenen USt-IdNr. für Formular und Server ([Firmendaten](einrichtung-firmendaten.md#firmendaten)).
- `kilometergeld`: Vorgaben für Fahrten ([#2359](https://github.com/Speicherstadt/haben/issues/2359)), samt Kurztext der Kachel „Fahrten“.
- `entfernungspauschale`: ob es unter **Pauschalen** die Wege zur Betriebsstätte gibt. Ohne sie bietet Haben die Art nicht an und bucht sie nicht; vorhandene Einträge bleiben sichtbar und stornierbar.
- `homeofficePauschale` und `arbeitszimmerPauschale`: dasselbe für Homeoffice-Tage und die Jahrespauschale fürs Arbeitszimmer ([#4073](https://github.com/Speicherstadt/haben/issues/4073)).
- `gewinnFormular`: Name des Formulars im Text zum Eintragen einer Pauschale, in Deutschland „Anlage EÜR“. Er verlinkt nur mit `inland: "DE"` auf die Jahreserklärung.

Die Regeln zur USt-IdNr. des Kunden, zu § 19 und § 13b UStG gehören nicht zu `Land`.

### apps/elster-helfer

Die Browser-Erweiterung „Haben für Mein ELSTER“ (Manifest V3): Sie trägt Werte aus Haben über die amtliche Feldkennung in die Formulare von Mein ELSTER ein. Das Format der Werte ist der Typ `MeinElsterWerte` aus `packages/elster/src/felder.ts`. Sie läuft nur auf den Formularseiten von Mein ELSTER und verbindet sich nicht mit Haben; jedes Release packt sie als ZIP für Chrome und Edge und als ZIP für Firefox ([Mein ELSTER mit Erweiterung](elster-mit-erweiterung.md), [Erweiterung in den Stores](entwicklung-veroeffentlichen.md#erweiterung-in-den-stores)).

### apps/firmenportal

Das Firmenportal über den Instanzen der eigenen Firmen (#504), ein eigener Container ohne Datenbank. Es meldet über OpenID Connect an (`openid-client`, Authorization Code mit PKCE), zeigt die Firmen aus `PORTAL_FIRMEN` oder `PORTAL_FIRMEN_FILE`, in deren Inhaber-Gruppe die Person ist, und leitet zur Anmeldung der Instanz weiter. Es fragt keine Instanz: Überfällige Rechnungen und nächste Frist (#4220) liest es aus `PORTAL_ANSTEHEND_FILE`, die `portal` aus `haben status --json` schreibt.

Die Regeln für Firmen und Gruppen teilt es mit Haben über `packages/core/src/firmen.ts`. Sitzung, Abmelden, CSP und Begrenzung stehen in den Kommentaren unter `apps/firmenportal/src/`; die Einrichtung unter [Firmenportal](installation-firmenportal.md#firmenportal).

### apps/web

| Ordner | Aufgabe |
| --- | --- |
| `src/routes/` | Dateibasiertes Routing: `_app/` alle Seiten hinter der Anmeldung, daneben die öffentlichen (Einrichtung, Anmeldung, Einladung) |
| `src/routes/api/` | HTTP-Routen für Better Auth, Dateien (PDF, XML, CSV, ZIP), REST-API (`v1/$`), MCP und Webhooks |
| `src/components/` | React-Komponenten, die mehrere Seiten nutzen |
| `src/server/functions/` | Server Functions je Bereich: `authMiddleware`, Eingaben mit Zod prüfen, Modul aufrufen. Keine Fachlogik |
| `src/server/modules/<name>/` | Dienste je Fachbereich, jeweils mit öffentlicher `index.ts` (siehe [Module im Server](architektur-module.md#module-im-server)) |
| `src/server/*.ts` | Gemeinsame Infrastruktur ohne Fachlogik (Anmeldung, Rollen, Middleware, Verschlüsselung, Dateiablage, PDF-Leser, Umgebung, Fehler, Log); dazu `scheduler.ts`, der die Hintergrundarbeit der Module zusammensetzt |
| `src/server/db/` | Drizzle-Schema (`schema.ts`, `auth-schema.ts`), Verbindung, `withActor` für das Audit-Log, Migrationsskript |
| `apps/web/drizzle/` | SQL-Migrationen; Trigger und Funktionen stehen in eigenen Dateien (`0001_festschreibung.sql`, `*_trigger.sql`) |
| `src/styles/`, `styles.css` | Globales und seitenbezogenes Stylesheet; Farben als CSS-Variablen, Themes per `[data-theme]` und `[data-mode]`. Klassen, die mehr als eine Seite nutzt, gehören ins globale |
| `src/lib/` | Gemeinsames ohne Serverbezug: Formatierung, Theme, Better-Auth-Client für den Browser |
