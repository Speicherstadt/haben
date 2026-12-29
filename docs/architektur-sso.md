---
title: "Architektur: SSO-Modus"
description: >-
  Wie Haben im SSO-Modus arbeitet: Callback, wirksame Rolle, Moduswechsel, Sperre der laufenden App, Tokens
  und Tabellen.
# Für Entwickler: nicht in der Suche der Website (entwicklung.md, „Navigation und Suche“)
search:
  exclude: true
---

# SSO-Modus

Mit `OIDC_ONLY=true` meldet man sich ausschließlich über einen OIDC-Anbieter an (Better Auth `genericOAuth`, Provider-ID `oidc`, Referenz Authelia); ohne diesen Schalter ist OIDC vollständig aus, auch wenn Anbieterwerte gesetzt sind.

Der gemeinsame `before`-Hook (`server/sso-policy.ts`, `enforceMode`) sperrt in jeder Betriebsart die Endpunkte der anderen, auch bei internen `auth.api`-Aufrufen; im SSO-Modus sind E-Mail/Passwort abgeschaltet und das Passkey-Plugin nicht geladen, im Standardmodus ist der Anbieter nicht registriert. Verknüpfen und Entfernen von Identitäten gibt es in keiner Betriebsart, ebenso keine Token-Endpunkte.

## Callback

Authorization Code Flow mit PKCE S256, browsergebundenem `state` (in der Datenbank), Nonce und ID-Token-Prüfung gegen die JWKS der Discovery; deren Issuer muss exakt `OIDC_ISSUER` sein.

- **State:** Der beim Start gesetzte serverseitige OAuth-State nennt den Issuer; ein vor einem Moduswechsel oder für einen anderen Issuer begonnener Vorgang wird verworfen.
- **UserInfo:** Nach dem geprüften ID-Token fragt `server/oidc.ts` UserInfo ab, wenn der Anbieter diesen Endpunkt nennt; das Subject muss exakt übereinstimmen (OIDC Core 5.3.2). Ein fehlender Gruppenclaim darf aus dem geprüften ID-Token ergänzt werden, ein vorhandener ungültiger Claim niemals.
- **Rolle:** `server/sso-groups.ts` entscheidet die Rolle: Der Claim aus `OIDC_GROUPS_CLAIM` muss ein Array aus Zeichenketten sein, verglichen wird exakt; genau eine der Haben-Gruppen gibt die Rolle, keine, mehrere, ein fehlender oder ungültiger Claim verweigern.
- **Identitäten** sind `[issuer, sub]` in `account.account_id` (partieller eindeutiger Index); Konten werden nie über gleiche E-Mail zusammengeführt (`account_not_linked` → Hinweis auf die Übernahme), Profilclaims ändern weder Namen noch Rechte bestehender Konten.

## Atomarer Callback

`server/auth-transaction.ts` führt den Schreibteil des Callbacks in einer PostgreSQL-Transaktion aus. Sie beginnt erst nach dem geprüften UserInfo (`beginCallbackWrites`), sodass Code-Tausch und UserInfo keine Datenbankverbindung belegen; das Löschen des States liegt davor und bleibt auch nach einem Rollback bestehen. Ein `AsyncLocalStorage` bindet Drizzle-Adapter und Hooks an die Verbindung, auch Fehler-Redirects rollen zurück.

In der Transaktion entstehen Einrichtung (`sso_issuers`, beim ersten Callback eines Inhabers je Issuer), Konto (ohne lokale Rolle), Identität, bestätigte Rolle (`sso_roles`) und Sitzung gemeinsam oder gar nicht (`server/sso-callback.ts`). Vor der Einrichtung lehnt Haben alle außer Inhabern ab. Ändert sich die Rolle, löscht dieselbe Transaktion alle bisherigen Sitzungen des Kontos.

Wird eine **bekannte** Identität nach vollständig geprüftem ID-Token und UserInfo wegen ihrer Gruppen abgewiesen, widerruft eine eigene Transaktion **nach** dem Rollback ihre SSO-Sitzungen und setzt die Rolle in `sso_roles` auf leer; der Fehler-Redirect nimmt das nicht zurück. Ungeprüfte Antworten (Signatur, Nonce, State, Subject) ändern nichts.

## Wirksame Rolle

Die Sitzung trägt `oidc_issuer`, `sso_role`, `sso_checked_at`, `sso_expires_at` und beim Inhaber `sso_companies`, gesetzt nur im Callback (`input: false`). `sso_companies` sind die Adressen der Firmen aus `HABEN_FIRMEN`, in deren Gruppe die Person ist (#3918); Gruppen und die übrigen Firmen speichert Haben nicht.

Jede Prüfung setzt `sso_companies` auch an den übrigen SSO-Sitzungen der Person, damit eine entzogene Firma nirgends stehen bleibt. Wechselt man dort die Firma, meldet deren Instanz über `/login?anmelden=sso` beim selben Anmeldedienst an; zwischen den Instanzen gibt es keine Verbindung.

`sso_expires_at` liegt 15 Minuten nach der Prüfung, unabhängig von der Laufzeit der nach dem Callback verworfenen Tokens; der Sitzungsrefresh von Better Auth ändert nur `expires_at`.

`effectiveRole` in `server/sso-policy.ts` liefert im Standardmodus die lokale Rolle einer lokalen Sitzung eines ungesperrten Kontos, im SSO-Modus nur `sso_role` einer Sitzung dieses Issuers vor Fristablauf; lokale Rolle und Sperre zählen dort nicht. `sessionUser` (`server/rollen.ts`) nimmt sie für Navigation, Server Functions, API-Routen und Audit; native Better-Auth-Endpunkte löschen eine Sitzung, die nicht gilt.

Nach Fristablauf führt die Oberfläche zu `/login?anmelden=erneut&weiter=<Seite>`, wenn der Browser noch das Sitzungscookie schickt (`sitzungAbgelaufen` aus `getAuthState`, `ssoSitzungAbgelaufen` in `server/sso-policy.ts`); `SsoSignIn` startet den Fluss dort höchstens einmal je Minute je Tab von selbst (Zeitpunkt im `sessionStorage`), nach einem abgewiesenen Callback (`?sso=…`) nie. Ohne Cookie bleibt es bei der Anmeldeseite:

- nach dem Abmelden,
- sieben Tage nach der Anmeldung (Laufzeit des Cookies, Standard von Better Auth)
- und sobald `getSession` zum Cookie keine Sitzung mehr findet, weil `enforceMode` sie bei einer früheren Anfrage gelöscht hat; dann löscht Better Auth auch das Cookie.

Das Ziel nach dem Callback prüft `eigenesZiel` (`lib/weiter.ts`) im Browser und noch einmal in `oidcBefore`: nur eigene relative Pfade, nie `/api`, `/login`, `/setup`, `/einladung` oder `/passwort-neu`, sonst `/`. Tokens speichert Haben nicht (Account-Create und -Update entfernen sie), einen Hintergrundrefresh gibt es nicht.

Bei einer geschützten POST-Server-Function mit abgelaufener SSO-Berechtigung antwortet der Server vor Validator und Handler mit 401 und `x-haben-sso-vorab: 1`. Daraufhin öffnet `serverFns.fetch` den same-origin Pfad `/sso/erneuern` in einem Popup und wiederholt die identische Anfrage genau einmal, nachdem der native Sitzungsabruf dieselbe Konto-ID und `session.ssoRole` bestätigt hat; andere 401, 5xx, Netzwerkfehler und unbekannte Ausgänge werden nicht wiederholt.

Popup und Haben-Tab stimmen sich über `BroadcastChannel` beziehungsweise `storage` ab, ohne `opener` oder den Fensterstatus abzufragen.

## Moduswechsel

Beim Start (`server/sso-mode.ts`, Plugin `setup-code.ts`) löscht Haben die Sitzungen der anderen Betriebsart und bricht den Standardmodus ab, wenn es Konten, aber keinen ungesperrten lokalen Inhaber mit Passwort oder Passkey gibt. Gespeicherte lokale Zugangsdaten und Einladungen bleiben erhalten.

Bestehende Konten ordnet nur der Betreiber zu: `src/server/db/sso-uebernahme.ts` (eigenständig, auch im Betriebs-Image) prüft oder übernimmt bei gestoppter Anwendung; nur zum konfigurierten Issuer, nur für ein freies Subject, mit Eintrag in `sso_takeovers`, ohne Rolle. Mit `--ersetzen` tritt ein neues Subject an die Stelle der bisherigen Identität dieses Issuers; Sitzungen und bestätigte Rolle enden, `replaced_subject` hält das alte fest.

## Sperre der laufenden App

SSO-Übernahme, Wiederherstellung des lokalen Inhabers und `haben dateien-umstellen` benötigen einen exklusiven Advisory Lock. Die App hält denselben Lock geteilt auf einer eigenen reservierten Verbindung (`server/sso-mode.ts`). Ein [Sitzungslock endet mit der Verbindung](https://www.postgresql.org/docs/18/explicit-locking.html#ADVISORY-LOCKS). Jeder Versuch, die Sperre zu nehmen, wartet bis zu 5 Sekunden auf die Verbindung:

- **Start:** Der erste Versuch gehört zur Startprüfung (Plugin `setup-code.ts`); scheitert er, beendet sich der Server. Bis er gelingt, wartet jede Anfrage außer den Dateien aus `public/` und `/assets/**`, auch `/api/health` (Middleware `server/app-lock-middleware.ts`); hält ein Befehl die Sperre gerade exklusiv, bis zum Ende seiner Transaktion. Nitro nimmt Anfragen schon an, bevor seine Plugins fertig sind.
- **Abbruch:** Haben reserviert eine neue Verbindung und nimmt die Sperre erneut; ohne Datenbankverbindung folgen weitere Versuche mit Loghinweis. Anfragen warten dabei nicht.
- **Herunterfahren:** Die Versuche enden. Die Sperre wird erst freigegeben, wenn der Pool der App geschlossen ist; ein Versuch, der dann noch auf eine Verbindung oder einen Befehl wartet, bricht ab. Anfragen, die noch auf die Sperre warten, bekommen schon mit SIGTERM oder SIGINT `503`.

## Tokens und Offline-Rückweg

Token-Verantwortung ist von der interaktiven Sitzungsfrist getrennt:

- Eine geprüfte Herabstufung oder ein Gruppenentzug deaktiviert API-/MCP- und Kalender-Tokens des Verantwortlichen in derselben Transaktion wie die negative Rollenentscheidung, im Standardmodus ebenso sein Sperren oder Entfernen.
- Ohne erneuten OIDC-Durchlauf gilt ein Token höchstens 30 Tage nach der letzten Bestätigung des Verantwortlichen (`currentTokenOwners` in `server/token-responsibility.ts`); dieselbe Prüfung lässt nach einem Moduswechsel keine Tokens eines Kontos ohne Identität in der neuen Betriebsart gelten.
- Deaktivierung erhält das Geheimnis; nur ein anderer berechtigter Inhaber (bei eigenen Tokens auch der einzige Inhaber) kann ausdrücklich übernehmen.
- Ein gemeinsamer Advisory-Lock je Konto serialisiert Entzug, Anlage und Übernahme.
- Ältere Rollenentscheidungen dürfen neuere Nachweise nicht überschreiben.

Der Offline-Rückweg verwendet den exklusiven Anwendungs-Lock und einen eng begrenzten Datenbankpfad für die lokale Inhaberrolle. Gewöhnliche Rollenänderungen bleiben gesperrt. Konto-ID und SSO-Zuordnungen bleiben erhalten; fehlende lokale Credentials entstehen ausschließlich durch ausdrückliche Betreiberaktion.

Token-Verwaltung wird ohne Geheimnisse in `token_events`, die lokale Vorbereitung in `local_owner_recoveries` auditiert. Jeder Schritt im Leben eines API-Tokens und des Kalender-Abos schreibt in `token_events` über `withActor` ein Ereignis mit dem auslösenden Konto: `angelegt`, `widerrufen`, `deaktiviert` (Akteur `system:oidc`, beim Sperren oder Entfernen der handelnde Inhaber, mit `--weitere-sperren` `system:local-owner-recovery`) und `reaktiviert`.

Ein API-Token, das auch unbezahlte Entwürfe festschreibt, bekommt beim Anlegen zusätzlich `unbezahlt-freigegeben`; die Freigabe endet mit dem Widerruf. Ein Widerruf ändert nur ein noch nicht widerrufenes Token und schreibt deshalb höchstens ein Ereignis.

## Tabellen

`sso_issuers` und `sso_takeovers` sind nur anhängbar, `sso_roles` hält je Konto und Issuer die zuletzt bestätigte Rolle; alle drei haben Audit-Trigger. Anmeldungen stehen mit wirksamer Rolle und Art `sso` in `user_logins`. Konfiguration und Authelia-Beispiel: [Single Sign-on mit OpenID Connect](installation-sso.md).
