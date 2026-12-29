---
title: "Bank verbinden: Enable Banking, FinTS oder Datei"
description: >-
  Bankkonto für den automatischen Abruf verbinden: Wege, Anmeldung bei der Bank, Kontenwahl, Zustimmung erneuern und
  trennen.
---

# Bank verbinden

Unter **Einstellungen › Bank** öffnet **Konten hinzufügen** bei **Verbindungen** ein Menü: **Bank hinzufügen**, **Zahlungsdienstleister hinzufügen** ([geführte Einrichtung](bank-zahlungsdienstleister.md), für jeden Anbieter, mit API oder Exportdatei) und **Konto ohne Abruf anlegen** (ein Bankkonto mit IBAN oder eine [Kreditkarte](bank-kreditkarte.md)).

**Datei importieren** findest du am ausgewählten Konto ohne automatischen Abruf, auch bei verbundenem Etsy oder Amazon, und unter **Alle Konten**, sobald es ein solches Konto gibt. Für Google Play, App Store und SumUp nimmt Haben [keine Datei](bank-zahlungsdienstleister.md) an.

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen. Hast du für das Konto schon Dateien importiert, lies zuerst [Datei und Abruf mischen](bank-dubletten.md#datei-und-abruf-mischen).

## Wege zum Konto

**Bank hinzufügen** fragt **Wie verbinden?**:

- **Online-Banking über Enable Banking (PSD2):** für die meisten Banken in Europa; braucht den Zugang zu Enable Banking unter **Einstellungen › Bank** ([Anbindungen](installation-anbindungen.md#kontoabruf-enable-banking)).
- **FinTS (PIN/TAN):** vor allem für Sparkassen, Volks- und Raiffeisenbanken; im offiziellen Image ohne Einrichtung, siehe [FinTS und Vivid](#fints-und-vivid).
- **Kontoauszüge als Datei (CSV/CAMT):** geht immer; **Weiter** öffnet das Formular für ein Konto ohne Abruf, die Umsätze importierst du danach ([So gehst du vor](bank-import.md#so-gehst-du-vor)).
- **Vivid Business:** **Weiter** öffnet die Einrichtung mit API-Schlüssel unter **Verbindungen** ([Vivid einrichten](installation-anbindungen.md#kontoabruf-über-vivid)).

Was auf deiner Installation nicht eingerichtet ist, steht ausgegraut mit dem, was fehlt.

## Über Enable Banking verbinden

1. **Online-Banking über Enable Banking** wählen, **Weiter**, dann die Bank suchen und auswählen; bietet sie beides an, mit Geschäfts- oder Privatkonto.

    Unter **Umsätze abrufen ab** steht der Jahresbeginn; beginnt deine Buchhaltung in Haben später, etwa nach einem Umzug, trägst du hier diesen Tag ein.
2. **Weiter zur Bank** führt zur Anmeldeseite deiner Bank. Dort meldest du dich an, bestätigst mit TAN und wählst die Konten aus.
3. Die Bank leitet zurück zu Haben. Gibt sie mehr als ein Konto frei, hakst du an, welche Haben übernimmt, etwa nicht das private Girokonto unter demselben Zugang, und klickst **Übernehmen**.

    Nach **Abbrechen** steht die Verbindung unter **Verbindungen** auf **Wahl offen**, mit dem Knopf **Konten wählen**, bis die Zustimmung abläuft.

    - **Vorgewählt** sind alle; verbindest du dieselbe Bank mit derselben Kontoart noch einmal, die, die Haben dort bisher abruft. Ein [ausgeschlossenes](bank-konto-entfernen.md#fremdes-konto-ausschließen) oder [stillgelegtes Konto](bank-konto-entfernen.md#konto-stilllegen) ist nie vorgewählt.
    - **Nicht wählbar:** Ein Konto mit [externer Quelle](#externe-quelle) steht ausgegraut mit dem Grund. Konten ohne IBAN (Kreditkarten) und in Fremdwährung fehlen in der Liste; der Hinweis darunter nennt sie.

4. Haben ordnet die gewählten Konten über die IBAN zu, legt fehlende an, etwa als „Finom Geschäftskonto …7890“, und holt sofort die ersten Umsätze.

## Täglicher Abruf

Danach ruft Haben jede Verbindung einmal täglich ab, im Hintergrund und ohne dass du angemeldet sein musst. **Jetzt abrufen** holt die Umsätze sofort; mit eigenem Recht startet auch ein [KI-Assistent](ki-assistenten-aufgaben.md#bankabgleich-im-gespräch) den Abruf.

Je Bankverbindung läuft immer nur ein Abruf.

Läuft schon einer oder wartet der einer anderen Person auf die Freigabe der Bank, sagt dir **Jetzt abrufen** das, und der tägliche Abruf versucht es beim nächsten stündlichen Lauf wieder. Wartet dein eigener, beendet **Jetzt abrufen** ihn und beginnt neu.

**Zugang ändern** bei FinTS geht auch, während der tägliche Abruf oder der einer anderen Person läuft, und meldet sich dabei selbst bei der Bank an. Einen Abruf, der noch auf eine Freigabe wartet, beendet es.

## Konten später wählen

Die Wahl der Konten änderst du ohne neue Anmeldung unter **Verbindungen** mit **⋯ › Konten wählen …**.

- Ein abgewähltes Konto ruft Haben nicht mehr ab, seine Umsätze bleiben.
- Ein Konto, das du bei der Bank später eröffnest, erscheint erst nach **Neu anmelden**.
- Deine Zustimmung bei der Bank gilt für alle freigegebenen Konten, auch die abgewählten; einschränken lässt sie sich nur bei der Bank.

## Zustimmung

Die Freigabe gilt nach PSD2 höchstens 180 Tage, bei manchen Banken weniger; das Datum steht an der Verbindung. Zwei Wochen vor Ablauf steht **Läuft ab** an Karte und Zeile, dazu der Knopf **Neu anmelden**: dieselbe Anmeldung bei der Bank noch einmal, mit der Wahl der Konten wie oben.

Der Abruf macht danach dort weiter, wo er aufgehört hat. Der Ablauf steht auch unter [Fristen](fristen.md) und in der [Erinnerungsmail](fristen.md#erinnerungen-per-e-mail), die auch einen Abruf meldet, der seit zwei Tagen fehlschlägt. Hast du die Freigabe im Online-Banking widerrufen, steht die Verbindung auf **Abgelaufen**.

Beginnst du das Verbinden noch einmal, während Haben die erste Freigabe speichert, geht diese nicht verloren. Nur wenn der zweite Versuch bei derselben Bank und Kontoart früher fertig wird, speichert Haben die erste nicht und sagt das.

**Trennen** beendet die Zustimmung auch bei Enable Banking. Die schon abgerufenen Umsätze bleiben.

Läuft Haben mit einem neuen `HABEN_ENCRYPTION_KEY`, etwa nach einer Wiederherstellung ohne den alten, trägst du den Zugang zu Enable Banking unter **Einstellungen › Bank** neu ein, außer er steht in der Umgebung. Danach ruft Haben die Konten weiter ab, und auch **Neu anmelden** und **Trennen** gehen wie sonst.

Nur die alte Zustimmung kann Haben dann nicht mehr beenden: Sie läuft bei der Bank von selbst ab; sofort beendest du sie mit dem Widerruf im Online-Banking.

## FinTS und Vivid

Über FinTS holt Haben die Umsätze mit PIN und TAN direkt bei der Bank, ohne Enable Banking; die Registrierungsnummer bringt das offizielle Image mit ([Kontoabruf über FinTS](installation-anbindungen.md#kontoabruf-über-fints)). FYRST meldest du mit dem [Zugang der Postbank](installation-anbindungen.md#die-fints-adresse-der-bank) an. Unter **Banken** steht auch [Vivid Business](installation-anbindungen.md#kontoabruf-über-vivid), eingerichtet per API-Schlüssel.

## Externe Quelle

Ein eigener Dienst kann Zahlungen eines Anbieters, etwa eines Marktplatzes, über die [REST-API](api.md#bankumsätze) als Umsätze in ein Konto liefern. Dafür trägst du unter **Verbindungen** an der Zeile des Kontos mit **⋯ › Externe Quelle hinzufügen …** Anbieter und Kennung des Kontos beim Anbieter ein, so wie der Dienst sie liefert.

Der Stichtag ist der erste Tag, den Haben annimmt; leer gilt der Tag nach dem letzten Umsatz, ohne Umsätze heute. Ein Konto hat höchstens eine Quelle: Mit Bank-, Etsy-, PayPal- oder Stripe-Abruf bekommt es keine externe, und umgekehrt. Einen geänderten Umsatz klärst du wie einen [Konflikt](bank-abruf.md#konflikt-klären) beim Bankabruf.
