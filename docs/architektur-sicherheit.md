---
title: "Architektur: Unveränderbarkeit und Sicherheit"
description: >-
  Wie Haben gebuchte Daten mit Triggern, Hash-Kette und Siegeln gegen Änderungen schützt und welche
  Sicherheitsmaßnahmen gelten.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Unveränderbarkeit und Sicherheit

## Unveränderbarkeit und Manipulationserkennung

Was gesperrt ist und was die Prüfung meldet, steht für Nutzer und Prüfer unter [GoBD: Unveränderbarkeit](buchhaltung-unveraenderbar.md); welche Tabelle welche Schutzklasse hat, unter [Datenmodell](architektur-datenmodell.md). Hier die Technik:

- **Sperren als Trigger.** Festschreibung, nur anhängbare Tabellen, Nummernkreise und die Sperren der Firmendaten stehen als Trigger in Postgres (`apps/web/drizzle/0001_festschreibung.sql` und die `*_trigger.sql`), nicht nur im Code.

    Zeilen-Trigger feuern bei `TRUNCATE` nicht; deshalb hat jede geschützte Tabelle und jede, deren Löschen das Audit-Log aufzeichnet, einen eigenen Trigger vor `TRUNCATE` (`truncate.test.ts` prüft die Liste am Katalog). Die Firmendaten sperren zusätzlich `DELETE` ab der ersten Buchung, damit Löschen und neu Anlegen nicht an den Sperren vorbeigeht.
- **Audit-Log.** Trigger schreiben jede Änderung an den wichtigen Tabellen mit altem und neuem Wert als JSON in `audit_log`, mit dem Akteur aus `haben.actor`, den `withActor` (`server/db/actor.ts`) in jeder schreibenden Transaktion setzt. Binärdaten, große Nachrichten, `ciphertext` und von [vorgemerkten Umsätzen](bank-abruf.md#vorgemerkte-umsätze) Gegenseite, IBAN und Zweck bleiben draußen; bei nur anhängbaren Tabellen steht stattdessen ihr SHA-256 unter `omitted_sha256`.
- **Hash-Kette.** Jeder Eintrag bekommt eine lückenlose Nummer `seq`, `prev_hash` und `row_hash` = SHA-256(`prev_hash` ‖ Inhalt), berechnet in Postgres (`0063_hash_kette_trigger.sql`), damit der Hash nicht von einer Nachbildung des JSON in TypeScript abhängt.

    Ab dem ersten Eintrag hält die Transaktion die Sperre der Kette bis zum Commit (Advisory Lock); unter `REPEATABLE READ` und `SERIALIZABLE` lehnt der Trigger ab. Den Kopf hält die einzeilige Tabelle `audit_chain`.
- **Siegel.**
  - Beim Festschreiben baut eine Dokumentfunktion je Art und Format (`haben_doc_<art>_<format>`) aus dem Datensatz und seinen abhängigen Zeilen ein Dokument, einen JSON-Text mit festen Feldnamen. Ein Trigger legt ihn in `seal_documents` ab und in `seals` den SHA-256 darüber, mit seinem Format (`seal_formats`). Nur anhängbare Zeilen mit eigenem Siegel bekommen es beim Anlegen.
  - PDFs stehen nicht im Dokument, sondern einmal unter ihrem SHA-256 in `seal_contents`.
  - Die Dokumentfunktionen sind mit `BEGIN ATOMIC` angelegt und nennen jede Spalte einzeln: Sie folgen dem Umbenennen, und Postgres lehnt es ab, eine Spalte, die sie lesen, zu löschen oder im Typ zu ändern (`0480_siegel_dokumente.sql`, nach `@speicherstadt/gobd-kern`).
  - Was erst ein späteres Format liest, bleibt an den Zeilen älterer Formate leer oder bei dem Wert, den das Format beim Anlegen festgehalten hat (`seal_formats.new_fields`, Standardwert von damals). Die Prüfung liest es über die Dokumentfunktion dieses Formats, also mit deren Zuordnung der Kindzeilen; das übersteht Umbenennen und Restore.
  - Siegel aus der Zeit davor sind Format 0: Ihr Dokument ist der Text, über den ihr Hash damals ging. Spalten, die nach dem Siegel und vor der Umstellung dazukamen, bleiben dort leer oder beim Standardwert, wie er bei der Umstellung stand.
  - Nur anhängbare Tabellen ohne Siegel vergleicht die Prüfung mit ihrem ersten Eintrag im Audit-Log nach dem Stichtag `audit_hash_since`.
- **Jahresabschluss.** `haben_year_digest` prüft die Buchungen des Wirtschaftsjahres samt Zeilen gegen ihre Siegeldokumente. Für die Zeitgrenzen gelten dieselben Regeln wie für die Abschlusssperre. In der Reihenfolge Datum, ID gehen je Buchung ID, Siegelformat und SHA-256 des Dokuments in den Jahresprüfwert ein.

    Neue Abschlüsse speichern ihn mit dem Präfix `v1:` in `year_closings.digest`. Fehlt ein Dokument oder weicht eine Buchung ab, gilt der Abschluss als nicht intakt.
    - Bei alten Abschlüssen bleibt `year_closings.digest` unverändert. Migration 0501 rechnet den bisherigen Prüfwert einmal über die Spalten nach. Nur wenn Anzahl und Prüfwert stimmen und der Dokumentabgleich gelingt, verknüpft sie den alten Wert im Audit-Log (`year_closing_digests`) mit dem neuen.

        Die Prüfung nimmt diese Bestätigung nur, wenn ihr Hash zu Inhalt und Kette passt. Ohne Bestätigung bleibt der Abschluss als fehlerhaft erkennbar.
- **Nur Trigger schreiben.** Bei getrennten Rollen schreibt die App `audit_log`, `audit_chain`, `kleinunternehmer_changes`, `seals` und die Tabellen der Siegel (`seal_formats`, `seal_documents`, `seal_contents`) nur über die Trigger: Deren Funktionen laufen mit den Rechten ihres Eigentümers (`SECURITY DEFINER`, in den Compose-Vorlagen ein Superuser), die App-Anmeldung liest diese Tabellen nur und darf Triggerfunktionen nicht ausführen, also auch nicht an eigene Tabellen hängen.

    Die Funktionen mit `SECURITY DEFINER` darf auch ohne getrennte Rollen nur ihr Eigentümer ausführen. Jede Triggerfunktion hat den festen Suchpfad `public, pg_temp`, damit keine temporäre Tabelle einer Sitzung ihre Tabellen überdeckt.
- **Prüfung** (`auswertungen/integrity.ts`, `file-integrity.ts`): rechnet Kette und Siegel nach, jedes Siegel aus seinem Dokument, gleicht die Tabellen mit dem Dokument ab (Befundart `abgleich`, getrennt vom gebrochenen Siegel) und vergleicht den Katalog lesend mit dem ausgelieferten Sollbestand aus frisch angewendeten Migrationen (`scripts/sollbestand/`): Triggerdefinitionen, Funktionsrümpfe samt Einstellungen und die Standardwerte der versiegelten Tabellen.

    Die Prüfsumme der Sperren geht über den Sollbestand ohne die eingebauten Funktionen von PostgreSQL; `bun scripts/sollbestand/pruefsumme.ts <datei>` rechnet sie nach. Dazu meldet sie:
    - zusätzliche Trigger auf `audit_log`, `audit_chain` und `seals`;
    - Triggerfunktionen mit `SECURITY DEFINER`, die eine andere Rolle als ihr Eigentümer ausführen darf;
    - Zeilensicherheit und Regeln (`CREATE RULE`);
    - selbst angelegte Objekte, die Aufrufe von Haben übernehmen können (OID ab 16384, Funktionen mit dem Namen eingebauter, Suchpfad);
    - `session_replication_role = replica` als dauerhafte Vorgabe.
- **Erklärte Befunde** (`auswertungen/befund-erklaerung.ts`): Ein Vermerk in `integrity_explanations` passt zu einem Befund, wenn Art, Tabelle, Zeile, Nummer, Text und `haben_befund_stand` gleich sind und sein Eintrag im Audit-Log denselben Inhalt und Akteur hat. Diese Funktion hasht, was die Prüfung bei dem Befund vergleicht oder seinetwegen auslässt: Eintrag im Audit-Log, Siegel samt Dokument und die Daten von heute. Sie liefert `NULL`, wo sich nichts erklären lässt. Die Grenze der angezeigten Befunde wächst mit den Vermerken, damit erklärte keinen neuen verdrängen.
- **Erklärte Befunde nach einem Update:** Ohne Siegel zählen die Daten in allen Formaten, die laut Audit-Log vor dem Vermerk angemeldet waren; aus späteren nur neue Felder ohne ihren Standardwert (`haben_seal_neue_felder`, dieselbe Regel wie `haben_seal_later_problems`). So entwertet ein Update keinen Vermerk und verdeckt auch keine Änderung.

Für Änderungen gilt:

- Wer in einer Transaktion weitere Sperren nimmt (etwa die der Kasse), nimmt sie vor der ersten Änderung mit Audit-Eintrag; teure Arbeit (PDF, XML) gehört davor, sonst hält sie alle anderen Schreibvorgänge auf (siehe [Rechnung festschreiben](architektur-ablauf.md#rechnung-festschreiben)).
- Bei einer [Migration an einer versiegelten Tabelle](entwicklung-migrationen.md#versiegelte-tabellen-ändern) lässt das Umbenennen einer Spalte Siegel und Jahresprüfwert unverändert.
- Eine neue Tabelle bekommt einen Audit-Trigger; eine geschützte zusätzlich ihren Trigger vor `TRUNCATE`.

## Sicherheit

- **Verschlüsselung:** ELSTER-Zertifikat und gespeicherte PIN, Lexware-API-Schlüssel, sevDesk-Token, FastBill- und MOCO-API-Schlüssel, der private Schlüssel für Enable Banking, die PIN für den Kontoabruf über FinTS, der API-Schlüssel für Vivid, SMTP- und IMAP-Passwort aus den Einstellungen, Client Secret oder privater Schlüssel für den Versand über Microsoft Graph, die Sitzungskennung des Kontoabrufs und der Schlüssel der KI-Auslesung aus den Einstellungen liegen mit AES-256-GCM verschlüsselt in der Datenbank (`server/crypto.ts`, Format IV | Tag | Chiffrat).

  Der Schlüssel `HABEN_ENCRYPTION_KEY` (32 Byte, base64) steht nur in der Umgebung.
- **Dateiauslieferung:** Gespeicherte Dateien gehen mit `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` und einer Content-Security-Policy hinaus: für PDFs `default-src 'none'; object-src 'self'`, sonst `sandbox`. Nur PDFs und Bilder werden im Browser angezeigt; XML und JSON kommen als Text, alles andere als Download.
- **Manipulationserkennung:** Hash-Kette und Siegel, siehe [Unveränderbarkeit und Manipulationserkennung](#unveränderbarkeit-und-manipulationserkennung).
- **Eigene Seiten:**
    - Nach der Anmeldung enthält die Navigation die Links aus `betreiber.toml` für alle Rollen und die Seiten aus `custom_pages` nur für den Inhaber. Die Betreiberlinks haben eigene Kennungen wie `betreiber-1`. Änderungen an gespeicherten Seiten verlangen eine UUID.
    - Der Rahmen hat `sandbox` ohne `allow-top-navigation` und `referrerpolicy="no-referrer"`. Haben fügt dem Ziel kein Token hinzu. [Cookies sind unabhängig vom Port](https://www.rfc-editor.org/rfc/rfc6265#section-8.5). Deshalb verlangt `checkPageUrl` einen anderen Hostnamen als den von `BETTER_AUTH_URL`. Ältere Einträge und Betreiberlinks auf demselben Hostnamen kommen mit `blocked` ins Menü und führen nur zu einem Hinweis.
    - Weil `allow-scripts` mit `allow-same-origin` auf derselben Herkunft die Sandbox aufheben würde, lehnt `checkPageUrl` die Herkunft von `BETTER_AUTH_URL` ab, ebenso andere Protokolle als http und https und Zugangsdaten in der Adresse.
    - Die Richtlinie für `frame-src` erlaubt HTTP und HTTPS. Die eingebettete Seite bestimmt mit `frame-ancestors`, wer sie anzeigen darf. Für den Hinweis darauf ruft der Server die Adresse einmal mit GET auf (nur der Inhaber, 5 s Zeitlimit) und liest nur die Header; den Inhalt verwirft er.
    - Externe Ziele öffnen als `NewTabLink` oder im selben Tab. Menü und Schnellsuche unterdrücken in beiden Fällen den Referrer.
- **Rollen:** Die Steuerberatung erreicht nur lesende Funktionen und keine Geheimnisse; schreiben dürfen nur der Inhaber und, im Verkauf, `vertrieb`. Wie Middleware, `withActor` und API-Routen das durchsetzen, steht unter [Anmeldung](architektur-anmeldung.md#anmeldung).
- **Kein Geheimnis im Export:** Das Jahresarchiv enthält weder Zertifikat noch API-Schlüssel. Das Audit-Log speichert Chiffrate gar nicht erst, der Export filtert sie zusätzlich heraus.
- **Kontoabruf:**
    - Die Rückleitung der Bank (`/api/bank/callback`) verlangt eine angemeldete Sitzung und einen `state`, den Haben beim Start zufällig erzeugt und nur einmal annimmt. Der Zugriff ist lesend; Zahlungen kann Haben nicht auslösen.
    - Der private Schlüssel der Enable-Banking-Anwendung liegt in der Umgebung bzw. als Datei oder, unter Einstellungen eingetragen, verschlüsselt in `enable_banking_settings`.
    - Über FinTS spricht Haben direkt mit der Bank, nur über https (http allein zur eigenen Maschine); PIN und Bankdaten (BPD, UPD, Kundensystem-ID) liegen verschlüsselt in `fints_connections`, eine laufende TAN-Abfrage oder Wahl der Konten nur im Speicher des Servers, höchstens zehn Minuten und nur für die Person, die sie begonnen hat.
    - Antworten der Bank schreibt Haben nicht ins Log, auch keine, die sich nicht lesen lassen.
    - Lehnt die Bank im Hintergrund ab, etwa eine geänderte PIN, versucht Haben es nicht wieder, damit die Bank den Zugang nicht nach Fehlversuchen sperrt.
- **Proxy:** Caddy terminiert TLS und setzt HSTS, `X-Frame-Options: SAMEORIGIN` und `Referrer-Policy: same-origin`. `SAMEORIGIN` statt `DENY`, weil die Vorschauen von Rechnungen, Angeboten, Auftragsbestätigungen, Lieferscheinen und den Dateien des Archivs iframes auf derselben Origin sind. Die App beschränkt die Einbettung ihrer Seiten auf die eigene Herkunft.

    Für die OAuth-Zustimmung ist jede Einbettung gesperrt. Dateien behalten ihre eigene Richtlinie. Auf jeder Antwort steht `X-Robots-Tag: noindex, nofollow`: bei App-Antworten aus der Middleware, bei `/assets/**`, `public/` und Nitros Fehlerseiten aus dem Plugin `server/plugins/robots.ts`; im Seitenkopf steht dazu ein Meta-Tag `robots` mit dem Wert `noindex` (`routes/__root.tsx`).
- **Content-Security-Policy:** TanStack Start erhält je HTML-Antwort eine zufällige Nonce für Hydrierung, Theme und Navigation. Skripte und Verbindungen kommen von der eigenen Herkunft. Stilattribute erlauben unter anderem die Platzierung von Belegtext, Bilder auch Daten- und Blob-URLs.

    Standardmäßig meldet der Browser Verstöße in der Konsole. Im Modus `enforce` sperrt er auch eingebettete Objekte und beschränkt Basis-URL und Formularziel auf die eigene Herkunft. Die [Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen) beschreiben die Umstellung.
- **Cache:** Jede Antwort der App ohne eigenen `Cache-Control` bekommt `private, no-store` (`withCacheControl` in `server/security-headers.ts`): Seiten, `/_serverFn` und `/api` hängen von der Sitzung und dürfen in keinem geteilten Cache landen. `/assets/` mit Hash im Namen gilt ein Jahr (`immutable`), die übrigen Dateien aus `public/` und `/sw.js` bekommen `no-cache` und werden mit dem ETag neu geprüft (`routeRules` in `vite.config.ts`).

> [!IMPORTANT]
> `HABEN_ENCRYPTION_KEY` muss getrennt vom Datenbank-Backup gesichert werden. Ohne ihn lassen sich Zertifikat und API-Schlüssel nach einer Wiederherstellung nicht mehr entschlüsseln; das Zertifikat müsste neu hochgeladen werden.
