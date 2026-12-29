---
title: "Konto, Passkey und Anmeldung"
description: >-
  Das erste Konto anlegen, Passkeys verwalten, nur mit Passkey anmelden, Passwort ändern und die Anmeldung mit
  Authenticator-App absichern.
---

# Konto und Anmeldung

## Konto anlegen

> [!NOTE]
> Die folgenden Schritte gelten für den Standardmodus mit lokaler Anmeldung. Läuft Haben im SSO-Modus (`OIDC_ONLY=true`), zeigt `/setup` nur die Schaltfläche zum Einrichten über den Anbieter: Die erste Anmeldung eines Mitglieds der Inhaber-Gruppe richtet Haben ein, ohne Einrichtungscode, Passwort oder Passkey. Siehe [Single Sign-on mit OpenID Connect](installation-sso.md).

Den **Einrichtungscode** schreibt Haben beim Start ins Log, solange es noch kein Konto gibt, etwa `Einrichtungscode für https://haben.example.de/setup: K7QM-3XRP-W9TD`.

- Du findest ihn mit `docker compose logs app` bzw. `journalctl --user -u haben-app`. Hast du Haben nicht selbst installiert, fragst du die Person, die es getan hat.
- Nach jedem Neustart gibt es einen neuen Code; einen festen setzt du mit `HABEN_SETUP_CODE`.

Der Code gilt nur für dieses erste Konto, weitere Zugänge gibt es nur per Einladung.

1. **Konto anlegen:** Beim ersten Aufruf leitet Haben auf `/setup` weiter. Das erste Konto ist der **Inhaber** mit allen Rechten: Du gibst den Einrichtungscode, Name, E-Mail und ein Passwort mit mindestens 12 Zeichen ein und klickst „Konto anlegen“.
2. **Passkey hinzufügen:** Direkt danach bietet Haben einen Passkey an. Damit meldest du dich künftig ohne Passwort an, etwa mit Fingerabdruck, Gesichtserkennung oder einem Sicherheitsschlüssel.

    Das Passwort bleibt als Rückfallebene, bis du es abschaltest. Den Namen nimmt Haben aus Browser und Gerät, etwa „Safari auf iPhone“. Du kannst den Schritt mit „Später“ überspringen.
3. **Fragen beantworten:** Danach folgen die [Fragen zur Einrichtung](einrichtung-fragen.md#fragen-zur-einrichtung).

### Anmelden und Passkeys verwalten

Auf der Anmeldeseite wählst du „Mit Passkey anmelden“. Über „Passwort verwenden“ meldest du dich mit E-Mail und Passwort an. Unterstützt der Browser Passkey-Autofill, schlägt er den Passkey dort auch direkt im Feld E-Mail vor.

Passkeys verwaltest du unter **Einstellungen › Sicherheit › Passkeys**: weitere hinzufügen (z. B. für Handy und Laptop), umbenennen oder alte nach einer Rückfrage entfernen.

- **Hinzufügen** geht nur in den ersten fünf Minuten nach der Anmeldung. Sonst melde dich ab und wieder an.
- **Name:** Beim Hinzufügen fragt Haben nach einem Namen mit höchstens 60 Zeichen und schlägt Browser und Gerät vor; ältere Passkeys heißen „Haben“, bis du sie umbenennst.

    Der Name gilt nur in Haben: Im Schlüsselbund deines Systems (etwa iCloud oder Google Passwortmanager) steht beim Passkey die E-Mail deines Zugangs.
- **Domain:** Passkeys hängen an der Domain aus `BETTER_AUTH_URL`; bei einem Domainwechsel musst du sie neu anlegen und die alten entfernen.

### Nur mit Passkey anmelden

Meldest du dich nur noch mit Passkey an, schaltest du unter **Einstellungen › Sicherheit › Passkeys** mit **Nur mit Passkey anmelden** die Anmeldung mit Passwort für deinen Zugang ab.

Solange sie offen ist, ist der Zugang nur so sicher wie das Passwort. Das geht erst, wenn

- du mindestens zwei Passkeys hast, damit dich ein verlorenes Gerät nicht aussperrt, und
- du gerade mit einem Passkey angemeldet bist, damit sicher einer an dieser Adresse geht; bist du mit Passwort angemeldet, führt **Abmelden und mit Passkey anmelden** über die Anmeldeseite zurück.

Solange sie abgeschaltet ist, lässt sich der vorletzte Passkey nicht entfernen.

- **Beim Abschalten** enden nach einer Rückfrage alle Sitzungen, und du meldest dich mit einem Passkey wieder an. **Passwort wieder zulassen** schaltet es zurück.
- **Kein Passkey mehr zur Hand:** Der Betreiber lässt das Passwort wieder zu ([Kein Passkey geht mehr](installation-probleme.md#kein-passkey-geht-mehr)); der Steuerberatung lässt du es unter **Zugänge** mit **Passwort zulassen** wieder zu oder schickst ihr einen [Link für ein neues Passwort](steuerberatung.md#neues-passwort).
- Ein- und Ausschalten stehen im Änderungsprotokoll.

### Passwort ändern

Unter **Einstellungen › Sicherheit › Passwort ändern** gibst du dein bisheriges Passwort ein und bestätigst das neue Passwort mit mindestens 12 Zeichen durch erneute Eingabe.

- Alle Sitzungen enden, auch die im aktuellen Browser und die per Passkey eröffneten. Danach kannst du dich mit dem neuen Passwort oder einem vorhandenen Passkey anmelden.
- Ist **Nur mit Passkey anmelden** eingeschaltet, geht der Wechsel trotzdem, das neue Passwort gilt aber erst, wenn du die Anmeldung mit Passwort unter Passkeys mit **Passwort wieder zulassen** wieder erlaubst.
- Im Änderungsprotokoll steht der Wechsel ohne Passwort oder Hash.

## Anmeldung mit Authenticator-App

Unter **Einstellungen › Sicherheit › Authenticator-App** kannst du deine Passwort-Anmeldung mit einem zusätzlichen sechsstelligen Code absichern, solange die Anmeldung mit Passwort für deinen Zugang offen ist.

Mit Passkey meldest du dich weiterhin ohne zusätzlichen Code an. Für die Steuerberatung steht dieselbe Karte auf ihrer Startseite, für [Angebote und Rechnungen](steuerberatung.md#angebote-und-rechnungen) unter **Mein Zugang**. Im SSO-Modus verwaltet der Anmeldedienst die zusätzlichen Faktoren.

1. **Authenticator einrichten** wählen und dein Passwort bestätigen.
2. Den QR-Code mit einer Authenticator-App scannen oder den Einrichtungsschlüssel von Hand eintragen.
3. Die zehn Wiederherstellungscodes herunterladen und sicher getrennt vom Gerät aufbewahren.
4. Das Aufbewahren bestätigen, den aktuellen App-Code eingeben und **Authenticator aktivieren** wählen. Erst damit wird der Schutz wirksam.

Die Aktivierung meldet alle Geräte ab. Verwende bei der erneuten Passwort-Anmeldung den nächsten Code deiner App: Ein bereits angenommener Code gilt nicht noch einmal. Ohne zusätzliche Aktivierung bleibt die Anmeldung wie bisher.

Verlierst du die App:

- **Wiederherstellungscode:** Wähle nach dem Passwort **Wiederherstellungscode verwenden**. Jeder dieser Codes gilt nur einmal.
- **Passkey:** Mit einem vorhandenen Passkey kannst du dich auch ohne App oder Wiederherstellungscode anmelden.
- **Nichts mehr da:** Ohne App, Wiederherstellungscode und nutzbaren Passkey gibt es keinen öffentlichen Rücksetzweg; der Betreiber kann Passwort und Authenticator-App offline auf dem Server zurücksetzen ([Kein Passkey geht mehr](installation-probleme.md#kein-passkey-geht-mehr)).

Angemeldet kannst du mit deinem Passwort neue Wiederherstellungscodes erzeugen; damit werden die alten ungültig. **Authenticator entfernen** verlangt ebenfalls dein Passwort und eine Rückfrage und meldet alle Geräte ab.

Nach zu vielen falschen Codes sperrt Haben die Prüfung kurz. Prüfe bei wiederholt abgewiesenen App-Codes die automatische Uhrzeit deines Geräts.
