---
title: "Architektur: Anmeldung und Konten"
description: >-
  Wie Haben anmeldet: Ersteinrichtung, Einladungen, Rollen, Passkeys, Passwort, Authenticator-App und die
  Begrenzung der Anfragen.
# Für Entwickler: nicht in der Suche der Website (entwicklung.md, „Navigation und Suche“)
search:
  exclude: true
---

# Anmeldung

## Weiter in Einzelheiten

<div class="grid cards" markdown>

- :material-shield-check-outline: **[Zugriffsschutz](architektur-zugriff.md)**

    Routen, MCP, REST-API, CardDAV.

- :material-account-cash-outline: **[SSO-Modus](architektur-sso.md)**

    Callback, Rollen, Wechsel.

</div>

## Anmeldung

Im Standardmodus hat Haben mindestens einen aktiven **Inhaber**, auf Wunsch [weitere](steuerberatung.md#weitere-inhaber) mit denselben Rechten, und Zugänge mit der Rolle **Steuerberatung**, die nur lesen, und **Angebote und Rechnungen** (`vertrieb`), die nur im Verkauf schreiben ([Zugänge](steuerberatung.md)).

Haben hat zwei strikt getrennte Betriebsarten, umgeschaltet nur über `OIDC_ONLY`: den Standardmodus mit lokaler Anmeldung (dieser Abschnitt) und den SSO-Modus mit Rollen aus OIDC-Gruppen ([SSO-Modus](architektur-sso.md#sso-modus)).

### Ersteinrichtung und Einladungen

Im Standardmodus legt die Ersteinrichtung (`/setup`) den Inhaber mit E-Mail und Passwort an (mindestens 12 Zeichen). Dafür braucht es den Einrichtungscode, den der Server beim Start ins Log schreibt (`server/setup-code.ts`, oder fest aus `HABEN_SETUP_CODE`); ein Hook vor `/sign-up/email` prüft ihn. So kann niemand, der eine neue Instanz zuerst erreicht, das Konto an sich reißen.

Jedes weitere Konto entsteht nur mit einer Einladung (`server/anmeldung.ts`):

- Ein Inhaber erzeugt unter Einstellungen › Sicherheit einen Link `/einladung/<token>`. Das Token sind 32 zufällige Bytes; gespeichert ist nur sein SHA-256 in `invitations`, mit Rolle und Frist (72 Stunden).
- Die Seite schickt das Token beim Anlegen im Header `x-haben-einladung` mit. Der Hook vor `/sign-up/email` prüft, dass die Einladung noch gilt, sonst verlangt er wie bisher den Einrichtungscode.
- Der Datenbank-Hook `user.create.before` löst die Einladung atomar ein (`UPDATE … WHERE` nicht eingelöst, nicht zurückgezogen, nicht abgelaufen) und setzt die Rolle aus ihr; ohne Einladung entsteht ein Konto nur, solange es noch keines gibt, dann als Inhaber. Zwei gleichzeitige Anmeldungen mit demselben Link: nur eine bekommt die Zeile.

### Rolle, Profil und Passkey-Namen

- **Rolle und Sperre** sind `additionalFields` von Better Auth mit `input: false`; die Anfrage kann sie nicht setzen. Die Spalte `role` ist die **lokale** Rolle; sie hat weiterhin die Vorgabe `steuerberatung` und bleibt bei Konten leer, die nur per SSO entstanden sind.
- **In der Datenbank** lehnt ein Trigger gewöhnliche Rollenänderungen ab; die ausdrückliche Offline-Vorbereitung des lokalen Inhabers ist der eng begrenzte, auditierte Ausnahmeweg. Weitere Trigger auf `user` sichern die Inhaber ab:
    - Der letzte aktive Inhaber lässt sich weder sperren noch löschen.
    - Einen weiteren Inhaber gibt es nur mit einer eingelösten Inhaber-Einladung für seine E-Mail, deren Aussteller noch aktiver Inhaber ist; ohne Einladung entsteht nur der erste, auch bei zwei gleichzeitigen Einrichtungen.
    - Beide Prüfungen nehmen vor den Zeilensperren denselben Advisory Lock (`haben:inhaber`), zwei gleichzeitige Aufrufe laufen also nacheinander, und der zweite sieht das Ergebnis des ersten.
- **In der App** nimmt `withManagement` (`server/modules/zugang/verwaltung.ts`) denselben Lock und prüft danach, dass der Handelnde noch aktiver Inhaber ist. Eine Anfrage, die vor der eigenen Sperre begonnen hat, verwaltet danach nichts mehr.
- **Frische Anmeldung:** Einladen, einen Link für ein neues Passwort erzeugen und ein API-Token anlegen oder reaktivieren lässt `requireFreshLogin` nur fünf Minuten ab dem Anlegen der Sitzung zu (`server/frische-anmeldung.ts`, dieselbe Regel wie beim Zulassen eines OAuth-Clients); einen Inhaber sperren, freigeben oder entfernen ebenso (`requireFreshForOwner`). Dasselbe gilt für neue Ziele nach außen: ein anderer E-Mail-Zugang (`mailTargetChanged`), eine andere Ablage (`archiveTargetChanged`), ein Webhook aus den Einstellungen und ein neuer oder reaktivierter Link fürs Kalender-Abo. Widerrufen, Zurückziehen und das Sperren anderer Zugänge gehen immer.
- **Gesperrte Endpunkte:** Die Endpunkte `update-user` und `change-email` von Better Auth sind für alle gesperrt (404, `disabledPaths` aus `@speicherstadt/auth-baseline`): Name, Bild und E-Mail änderten sich dort ohne Audit-Akteur und an der Rollenprüfung vorbei.
- **Passkey-Namen:** Den Namen eines Passkeys prüft der `before`-Hook vor `update-passkey` und `verify-registration`, dessen Body den gespeicherten Namen trägt (getrimmt, nicht leer, höchstens 60 Zeichen, `lib/passkey-name.ts`); fremde Passkeys lehnt Better Auth selbst ab.

    Vor `generate-register-options` setzt derselbe Hook die Query `name` auf die E-Mail der Sitzung: Better Auth gäbe sie sonst als WebAuthn-`userName` an den Authenticator, und im Schlüsselbund des Systems stünde der Name für Haben statt der E-Mail des Zugangs (Entscheidung von Thomas, #2301).

### Gesperrte Konten, Anmeldung nur mit Passkey und Protokoll

- **Gesperrte Konten:** Der Hook `session.create.before` gibt einem gesperrten Konto keine Sitzung, auch nicht per Passkey; Sperren löscht zusätzlich die laufenden Sitzungen.
- **Nur mit Passkey:** Ist „Nur mit Passkey anmelden“ an (`user.password_login_disabled_at`), lehnt derselbe Hook `/sign-in/email` mit `INVALID_EMAIL_OR_PASSWORD` ab, derselben Antwort wie bei falschem Passwort, erst nachdem Better Auth das Passwort geprüft hat; ein zweiter Schritt nach dem Passwort käme danach.
- **Schalter:** Geschaltet wird über `POST /api/auth/password-login` (`server/passwort-anmeldung.ts`, wie der Passwortwechsel neben Better Auth, weil Server Functions der Steuerberatung nicht schreiben).

    Einschalten geht nur mit mindestens zwei Passkeys bei gesperrter Zeile des Kontos und nur aus einer per Passkey eröffneten Sitzung (`session.login_method`, gesetzt im Hook aus dem Pfad der Anmeldung), damit nach einem Umzug auf eine andere Domain nicht nur alte, dort unbrauchbare Passkeys zählen; es löscht alle Sitzungen.
- **Neuer Passkey nur mit frischer Anmeldung:** `generate-register-options` und `verify-registration` lehnt der `before`-Hook ab, wenn die Sitzung älter als fünf Minuten ist (`server/frische-anmeldung.ts`, dieselbe Regel wie beim Zulassen eines OAuth-Clients), und nimmt `createSession` nicht an.
- **Zwei Passkeys:** Solange der Schalter an ist, hält der Trigger `passkey_minimum` beim Entfernen zwei Passkeys, auch bei gleichzeitigen Löschungen; das Entfernen des ganzen Zugangs hält er nicht auf.
- **Protokoll:** `session.create.after` schreibt jede Anmeldung mit Rolle und Art nach `user_logins`.

### Passkey, Passwort und Begrenzung der Anfragen

Im Standardmodus meldet man sich per Passkey an, das Passwort bleibt Rückfallebene, solange „Nur mit Passkey anmelden“ aus ist.

Better Auth begrenzt Anfragen je Client-Adresse und Pfad (`withBaseline` aus `@speicherstadt/auth-baseline` in `server/auth.ts`):

- Passwort, Registrierung, Passwortwechsel und den Start der SSO-Anmeldung (`/sign-in/*`, `/sign-up/*`, `/change-password`) mit seiner Standardregel auf 3 in 10 Sekunden,
- Codes des zweiten Faktors (`/two-factor/verify-*`) auf 5 je Minute,
- alle übrigen, auch die Passkey-Anmeldung, auf 20 je Minute.

Die Client-Adresse ermittelt `handleAuth` vorher aus der Gegenstelle und `X-Forwarded-For`, soweit vertraute Proxys den Header geschrieben haben: ohne Angabe ein Proxy aus Loopback oder einem privaten Netz, sonst die aus `HABEN_TRUSTED_PROXIES` (`server/client-ip.ts` mit `@speicherstadt/auth-security`). Better Auth bekommt sie in `x-haben-client-ip`; einen mitgeschickten Wert ersetzt oder entfernt `handleAuth` immer.

Ohne bestimmbare Adresse zählt Better Auth alle Anfragen eines Pfads zusammen. Dieselbe Adresse, IPv6 wie bei Better Auth je /64, zählt für die Begrenzung von OAuth-Registrierung und Token.

### Authenticator-App

Die optionale [Authenticator-App](einrichtung-konto.md#anmeldung-mit-authenticator-app) schützt nur die Passwort-Anmeldung: Better Auth fordert nach dem Passwort einen TOTP- oder Wiederherstellungscode. Die Passkey-Anmeldung bleibt ohne zusätzlichen Schritt. Der Sitzungs-Hook setzt `twoFactorVerified` nach erfolgreich geprüftem Passkey oder Code; die Anfrage kann dieses Feld nicht setzen.

Bei aktivierter 2FA verweigert die zentrale Rollenprüfung jede lokale Sitzung ohne diesen Nachweis, auch eine verspätet angelegte alte Passwort-Sitzung. `user_logins` erfasst die abgeschlossene Anmeldung als Passkey, Authenticator oder Wiederherstellungscode, nicht den noch unvollständigen Passwort-Schritt.

### Passwortwechsel und neues Passwort

Beim Passwortwechsel speichert Haben den neuen Hash, widerruft alle Sitzungen des Kontos und legt in derselben Transaktion ein Ereignis in `password_changes` ab. Die Tabelle hält Konto-ID und Zeitpunkt fest und lässt nur neue Einträge zu. Der Audit-Trigger übernimmt das Ereignis mit dem Akteur ins Änderungsprotokoll.

Ein neues Passwort für die Steuerberatung und `vertrieb` setzt ein Link `/passwort-neu/<token>` eines Inhabers ([Neues Passwort](steuerberatung.md#neues-passwort)), gebaut wie die Einladung: 32 zufällige Bytes, gespeichert nur der SHA-256 in `password_reset_links`, 72 Stunden, je Konto höchstens ein offener Link (partieller eindeutiger Index), ein Trigger lässt eine Zeile nur einmal einlösen oder zurückziehen.

Das Zurücksetzen von Better Auth (`/request-password-reset`, `/reset-password`) nimmt Haben dafür nicht: Es ist für den Versand per E-Mail gebaut und öffnete ein „Passwort vergessen“ für jedes Konto. Eingelöst wird über `POST /api/auth/password-link` (`server/passwort-link.ts`), ohne Sitzung und nur im Standardmodus:

1. Haben schlägt das Token nach und hasht das Passwort erst danach wie Better Auth.
2. Eine Transaktion sperrt die Zeile des Kontos und prüft den Link erneut (offen, nicht abgelaufen, kein Inhaber, nicht gesperrt).
3. Sie löst ihn ein, setzt den Hash, leert `password_login_disabled_at`, löscht alle Sitzungen und schreibt `password_changes`; Akteur ist das Konto selbst.

Passkeys und Authenticator bleiben. Erzeugen und Zurückziehen sperren dieselbe Zeile, deshalb laufen alle drei nacheinander. Wird der Inhaber gesperrt oder entfernt, der den Link erzeugt hat, sperrt das nur die Zeile des Links, nicht die des Kontos; das Einlösen prüft den Link deshalb beim Schreiben noch einmal.

Der Pfad zweigt in `handleAuthRequest` vor dem Handler von Better Auth ab, dessen Begrenzung der Anfragen greift dort also nicht. Das reicht, weil

- der Pfad an keiner Sitzung hängt (eine fremde Seite erbt nichts),
- sich ein Token aus 32 Bytes nicht erraten lässt
- und Haben erst nach einem gültigen Token hasht, ein falsches also kaum Rechenzeit kostet.

Die Grenze für den Body (`limitAuthBody`) gilt wie für alle Pfade unter `/api/auth`.
