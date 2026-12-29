---
title: "Entwicklung: SSO entwickeln und prüfen"
description: >-
  Single Sign-on für Haben lokal entwickeln und prüfen: mit Testanbieter, Prüfung im Browser und gegen Authelia.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# SSO entwickeln und prüfen

Die SSO-Anbindung nutzt Better Auth 1.7.14 (`genericOAuth`, `addOAuthServerContext`, `getOAuthState`). Bei Updates besonders prüfen: Signatur- und Nonce-Prüfung vor `getUserInfo`, Reihenfolge von State, Codeaustausch und Kontoanlage im Callback (`oauth2/callback.mjs`), das Rate-Limit für `/sign-in/*` und dass Fehler weiterhin als Redirect mit `error` enden (darauf baut das Rollback in `auth-transaction.ts`). Keine Sicherheitsoption abschalten, um einen Anbieter passend zu machen. Aufbau: [SSO-Modus](architektur-sso.md#sso-modus).

| Test | Was er prüft |
| --- | --- |
| `sso-groups.test.ts`, `sso-policy.test.ts`, `oidc-config.test.ts` | Gruppenentscheidung, Frist, wirksame Rolle und gesperrte Endpunkte je Betriebsart, Konfiguration (ohne Datenbank) |
| `sso.test.ts` | Ersteinrichtung, automatische Anlage, Claims, Parallelität, Replay, Datenbankfehler, Beförderung, Herabstufung, Gruppenentzug trotz Fehler-Redirect, feste Frist, gesperrte lokale Wege und Verwaltung |
| `sso-firmen.test.ts` | Firmen je Sitzung aus den Gruppen, Entzug, keine fremde Gruppe oder Firma in Sitzung und Antwort |
| `sso-moduswechsel.test.ts` | Wechsel in beide Richtungen, laufende Callbacks, Übernahme bestehender Konten, fehlender lokaler Rückfallzugang |

Die Postgres-Tests starten mit `sso-test-provider.ts` einen Anbieter auf Loopback mit RSA-signierten ID-Tokens, JWKS, PKCE und Gruppen nur über UserInfo, wie Authelia. Sie brauchen `TEST_DATABASE_URL` und nur erfundene Identitäten.

## Browserprüfung

```sh
E2E_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_sso_e2e bun run --cwd apps/web e2e --config playwright.sso-only.config.ts
```

Die Datenbank muss auf `e2e` enden und wird geleert; die Ports 3216 (Testanbieter, `e2e/oidc-provider.ts`), 3217 (Firmenportal, `e2e/sso-firmenportal.spec.ts`; mit `E2E_SERVER_COMMAND` hinter TLS wie Haben, das Firmenportal selbst dann auf 3221, `e2e/sso-firmenportal-server.ts`), 3218 (mit `E2E_SERVER_COMMAND` hinter TLS, Haben selbst dann auf 3219, `e2e/sso-production-server.ts`), 3222 und 3223 (zweite Haben-Instanz für `e2e/sso-firmen.spec.ts`, nur mit `E2E_SERVER_COMMAND`, mit eigener Datenbank `…_zwei_e2e`) und 3220 (Firmenportal in `e2e/sso-firmenportal-abmelden.spec.ts`) müssen frei sein, und `openssl` erzeugt die Testzertifikate.

Was der Durchlauf prüft, steht im Kopf von `e2e/sso-only.spec.ts`, `e2e/sso-firmen.spec.ts` und der beiden `e2e/sso-firmenportal*.spec.ts`; `SSO_ONLY_SCREENSHOT_DIR` legt Bilder in hell und dunkel, Desktop und Handy ab. Der Betriebscode bekommt keine Ausnahme für HTTP.

## Mit Authelia

`oidc-authelia.test.ts` läuft nur mit `AUTHELIA_TEST_ISSUER` gegen eine eigene Authelia-Instanz auf Loopback (geprüft mit Authelia 4.39) und wird sonst übersprungen.

Die Instanz braucht TLS (dem Zertifikat der Test-CA über `NODE_EXTRA_CA_CERTS` vertrauen, die TLS-Prüfung bleibt an), den Client aus [Single Sign-on › Authelia konfigurieren](installation-sso.md#authelia-konfigurieren) mit Callback `http://localhost:3000/api/auth/callback/oidc`, Clientsecret `secret` und testweise `consent_mode: implicit`, `refresh_interval: always`, ein Dateibackend mit `watch: true` und die Testnutzer aus dem Kopf der Testdatei mit synthetischem TOTP-Schlüssel.

Der Test ändert die Gruppen in der Benutzerdatei (`AUTHELIA_TEST_USERS_FILE`) bei bestehender Authelia-Sitzung und prüft, dass Haben die neue Rolle beim nächsten Durchlauf übernimmt und beim Entzug ablehnt.

```sh
NODE_EXTRA_CA_CERTS=/pfad/test-ca.crt AUTHELIA_TEST_ISSUER=https://127.0.0.1:9091 AUTHELIA_TEST_USERS_FILE=/pfad/users.yml   TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run test apps/web/src/server/oidc-authelia.test.ts
```

Testinstanz, Schlüssel und Konten sind ausschließlich für den Test; niemals Werte daraus im Betrieb verwenden.
