---
title: "Lexware Office ohne Public API übernehmen"
description: >-
  In den Tarifen S, M und L umziehen: Sicherung mit einem Skript aus der Web-Oberfläche, Buchungen ohne Beleg
  oder nur über die Exporte.
---

# Umzug ohne Public API (Tarife S, M und L)

Ein Skript läuft in deinem angemeldeten Lexware Office, liest Kontakte, Artikel, Rechnungen, Gutschriften und Belege mit Zahlungen und Original-PDF, bei empfangenen XRechnungen das [XML](lexoffice.md#xml-von-xrechnungen), die [Angebote, Auftragsbestätigungen und Lieferscheine](lexoffice.md#angebote-auftragsbestätigungen-und-lieferscheine) sowie die [Buchungen ohne Beleg](#buchungen-ohne-beleg) und lädt sie als ZIP-Dateien herunter.

Haben übernimmt diese Sicherung wie einen Abruf über die API; Schritt 2 bis 5 laufen danach unverändert. Was für Skripte im Browser gilt und warum wir sie für zulässig halten, steht unter [Skripte im Browser](umzug-skripte.md#skripte-im-browser).

## Sicherung aus der Web-Oberfläche

1. In Haben unter **Einstellungen › Import** nach **Import starten** im Kasten „Ohne Public API: Sicherung aus der Web-Oberfläche“ auf **Skript kopieren** klicken. „Skript ansehen“ zeigt es vorher; es liegt auch unter `/lexware-sicherung.js` deiner Haben-Instanz.
2. In `app.lexware.de` anmelden, die Entwicklerwerkzeuge öffnen (F12) und dort die **Konsole**. Skript einfügen und mit Enter starten. Chrome, Edge und Brave verlangen beim ersten Einfügen, dass du „allow pasting“ eintippst.
3. Warten, bis die Konsole „Fertig“ meldet: bei tausend Belegen etwa eine Viertelstunde bis zwanzig Minuten. Den Tab offen lassen und darin nicht weiterklicken.
4. Die Dateien `lexware-sicherung-<Datum>-teil-01.zip`, `…-teil-02.zip` usw. im selben Kasten auswählen und **Hochladen und übernehmen**. Den Fortschritt zeigt Schritt 2.

> [!WARNING]
> Füge in die Konsole nur dieses Skript aus deiner eigenen Haben-Instanz ein, nie Code, den dir jemand schickt. Kein Support fragt dich danach.

Schritt 2 nennt unter „Die Sicherung lässt … aus“, wie viele Entwürfe und sonstige Vorgänge das Skript ausgelassen hat; Buchungen ohne Beleg, deren Art Haben nicht kennt, zählen zu den sonstigen Vorgängen. Belege, die es nicht laden konnte, stehen unter den offenen Punkten beim Abruf.

Lässt du das Skript später noch einmal laufen und lädst die neue Sicherung hoch, holt Haben fehlende Belege und Dateien nach und [zieht neue Zahlungen und inzwischen gebuchte Belege nach](lexoffice.md#weiterer-abruf).

Die Adressen der Web-Oberfläche sind nicht dokumentiert. Sie nennen je Position nur Betrag und Steuersatz; Haben rechnet die Steuer daraus, bei mehreren Positionen kann sie im Cent von Lexware Office abweichen, maßgeblich bleibt der Bruttobetrag des Belegs.

Ändert Lexware die Web-Oberfläche, kann das Skript scheitern oder Felder nicht mehr finden. Prüfe den Abgleich je Jahr deshalb besonders gründlich.

## Buchungen ohne Beleg

In Lexware Office kannst du einen Bankumsatz direkt einer Kategorie zuordnen, ohne Beleg, etwa Kontoführungsgebühren, Privatentnahmen oder eine Zahlung, deren Rechnung fehlt. Solche Buchungen gehen mit ihrer Vorsteuer in die Voranmeldung ein, stehen aber nicht in der Belegliste, und die Public API liefert sie nicht.

Fehlen sie, weicht die Umsatzsteuer je Monat in Haben von der übermittelten Voranmeldung ab. Das Skript findet sie über die Bankumsätze, nicht im Kassenbuch. Haben übernimmt sie so:

- Als Einnahme- bzw. Ausgabebeleg ohne Nummer und ohne Datei, mit dem Namen aus dem Bankumsatz als Kontakt und dem Verwendungszweck in der Notiz „Buchung ohne Beleg“. Bezahlt ist er am Buchungstag des Bankumsatzes.
- Eine Ausgabe bestätigst du in der Belegansicht mit **Buchung ohne Beleg bestätigen** ([Dateistand](umzug-abruf.md#dateistand)). Die Bestätigung ersetzt keinen Eigenbeleg; für den Vorsteuerabzug braucht es die Rechnung.
- Die Steuer rechnet Haben aus Betrag und Satz wie Lexware Office aus dem Bruttobetrag heraus (250,00 € zu 19 % → 39,92 €), außer bei [§ 13b und innergemeinschaftlichem Erwerb](lexoffice-abgleich.md#eingangsbelege-nach--13b-und-eu-erwerbe).
- **Privat und Geldtransit:** Buchungen, deren Kategorien alle „privat“, „Geldtransit“, „Einkommensteuer“, „Kirchensteuer“ oder „Solidaritätszuschlag“ im Namen tragen, sind archiviert, zählen aber weder in Einnahmen und Ausgaben noch in der Umsatzsteuer; der Abgleich weist sie getrennt aus.

    Bei GmbH und UG gilt die [Einordnung bei GmbH und UG](lexoffice-abgleich.md#einordnung-bei-gmbh-und-ug).

Hast du per API umgezogen, fehlen diese Buchungen.

Entferne dann den API-Schlüssel mit **Schlüssel entfernen**, damit Haben den Kasten für die Sicherung zeigt, lass das Skript laufen und lade die Sicherung hoch: Haben übernimmt, was fehlt, etwa die Buchungen ohne Beleg.

## Serienvorlagen neu anlegen

Die Sicherung und die Exporte enthalten keine Serienvorlagen. Hast du sie nicht schon über die [Public API](lexoffice.md#serienvorlagen) übernommen, lege sie vor der Kündigung unter **Rechnungen › Wiederkehrend › Neue Vorlage** an ([Vorlage anlegen](rechnungen-wiederkehrend.md#vorlage-anlegen)) und beende sie in Lexware Office, sonst wird die nächste Rechnung nicht oder doppelt gestellt.

## Nur über die Exporte

Ohne Skript und ohne API:

1. In Lexware Office unter **Einstellungen › Export** je Geschäftsjahr die DATEV-konformen Dateien exportieren und den Buchungsstapel (`EXTF_Buchungsstapel_….csv`) als **DATEV-Buchungsstapel** ablegen.
2. Den IDEA-Export, die ELSTER-Protokolle und die Kontoauszüge ablegen ([Schritt 4](umzug-exporte.md#schritt-4-exporte-ablegen)).
3. Die Belegdateien sichern: Der DATEV-Export „ohne Belegbilder“ enthält keine PDFs.

    Laut Lexware-Hilfe gibt es unter **Einstellungen › Export** auch einen Belegexport als ZIP mit je einem PDF und XML pro Beleg; ob dein Tarif ihn anbietet, siehst du dort. Lege die ZIP je Jahr als **Sonstiges** ab.
4. Kontakte mit dem Kontakt-Export von Lexware Office per [CSV-Import](csv-import-kontakte.md#kontakte) anlegen, offene Posten von Hand.

Die Prüfungen „Belege und Rechnungen per API abgerufen“ und „Jeder Beleg hat eine Datei“ bleiben dann offen; ob alles da ist, entscheidest du selbst.
