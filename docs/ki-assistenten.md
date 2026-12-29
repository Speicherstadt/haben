---
title: "KI-Assistenten per MCP: Buchhaltung im Gespräch abfragen"
description: >-
  Haben per MCP mit Claude oder einem lokalen Modell verbinden: was der Zugang darf, was an den Anbieter geht
  und wie du ihn einrichtest.
---

# KI-Assistenten (MCP)

Haben lässt sich im Gespräch mit einem KI-Assistenten abfragen, etwa mit Claude Code, Claude Desktop oder einem lokalen Modell: „Welche Rechnungen sind überfällig?“, „Wie viel Umsatzsteuer zahle ich im Oktober?“, „Was fehlt noch für die Jahreserklärung 2025?“, „Welche Kunden kaufen nicht mehr?“.

Der Assistent arbeitet dabei über Werkzeuge, die Haben nach dem [Model Context Protocol (MCP)](https://modelcontextprotocol.io) anbietet.

Ab Werk kann der Zugang **nur lesen**. Mit dem Recht `haben:entwuerfe` legt der Assistent auch [Entwürfe für Rechnungen und Angebote](ki-assistenten-aufgaben.md#entwürfe-für-rechnungen-und-angebote) an, mit `haben:bankabruf` holt er [neue Bankumsätze](ki-assistenten-aufgaben.md#bankabgleich-im-gespräch).

Buchen, Festschreiben, Stornieren, Löschen, Mails versenden und alles, was an ELSTER geht, machst du immer selbst in Haben. Die Antworten der Werkzeuge enthalten dafür Links auf die passende Seite.

## Datenschutz

Was der Assistent über die Werkzeuge liest, geht an den Anbieter des Modells.

Bei Claude sind das die Server von Anthropic, **auch wenn Haben nur im Heimnetz läuft und der Client auf deinem Rechner**: Lokal heißt nur, dass Haben selbst nicht aus dem Internet erreichbar sein muss.

Ganz lokal bleibt es nur mit einem lokalen Modell (etwa LM Studio oder Open WebUI mit Ollama).

- Der Zugang ist standardmäßig aus und wird ausdrücklich eingeschaltet.
- Kein Werkzeug gibt ELSTER-Zertifikat, PIN, Passwörter, API-Schlüssel oder die Steuer-ID heraus.
- `kontakte` gibt Name und Anschrift deiner Kunden und Lieferanten heraus, auch von Privatpersonen. E-Mail, Telefon, IBAN und Ansprechpartner liefert es nicht.
- `kunden` nennt deine Kunden mit Namen, auch Privatpersonen, dazu je Kunde Umsatz mit Anteil und Vorjahr, Zahl der Rechnungen, Status, letzte Rechnung, Zahlungsdauer, Mahnungen, ausgebuchte Beträge und den Link zum Kontakt.
- `lohn`, `sv_meldungen`, `fristen` und `uebersicht` nennen deine Mitarbeiter mit Namen:
    - `lohn` gibt je Mitarbeiter Name, Personalnummer und den Stand der Abrechnung heraus, `sv_meldungen`, `fristen` und `uebersicht` im Titel einer Meldung zur Sozialversicherung den Namen und Beginn oder Ende der Beschäftigung.
    - Beträge je Mitarbeiter, Steuer-ID, Versicherungsnummer, Geburtsdatum, Anschrift, IBAN, Krankenkasse, Steuerklasse, Kirchensteuermerkmal und Kinder geben `lohn` und `sv_meldungen` nicht heraus.
    - Beträge nennt `lohn` nur als Summen der Firma. Daraus lässt sich trotzdem der Betrag einer Person ablesen, etwa wenn nur sie Lohnsteuer zahlt (Geschäftsführer neben Minijobs), wenn nur ihr Lohn noch offen ist oder wenn sie dazukommt oder geht.
- `fristen` nennt bei Vertragsfristen den Namen des Vertrags und den Lieferanten oder Kunden, auch Privatpersonen.
- `liquiditaet` gibt den Text deiner [Planposten](liquiditaet-planposten.md#planposten) heraus, auch der privaten.
- `artikel` gibt die interne Notiz eines Artikels und Kundenrabatte nicht heraus.
- `beleg` nennt bei einer Bewirtung Anlass, Ort, Tag und die Zahl der Einträge unter Teilnehmer, nicht die Namen. Anlass und Ort gehen so an den Assistenten, wie du sie eingetragen hast.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-rocket-launch-outline: **[Einrichten](ki-assistenten-einrichten.md)**

    Claude Code, Desktop, claude.ai, Handy.

- :material-shield-check-outline: **[Fremde Texte](ki-assistenten-sicherheit.md)**

    Schutz vor Prompt-Injection.

- :material-book-open-variant: **[Werkzeuge](ki-assistenten-werkzeuge.md)**

    Was der Assistent lesen kann.

- :material-file-document-edit-outline: **[Entwürfe und Bankabgleich](ki-assistenten-aufgaben.md)**

    Auch Voranmeldungen aus Lexware Office.

</div>

## Die Doku für Assistenten

Damit ein Assistent Fragen zur Bedienung aus dieser Doku beantwortet: In `llms.txt` direkt unter der Adresse dieser Doku stehen alle Seiten mit einer kurzen Beschreibung. Jede Seite gibt es auch als Markdown, mit `.md` statt `.html` in der Adresse.

## Protokoll und Grenzen

Unter **Letzte Aufrufe** steht, welcher Assistent wann welches Werkzeug benutzt hat und ob es geklappt hat, ohne Eingaben und Ergebnisse. Haben hebt das 90 Tage auf.

Ein Bankabruf steht außerdem im [Abrufprotokoll](bank-konten.md#verbindungen), dort als „Von Hand“. Je Token sind 120 Anfragen pro Minute erlaubt, zusammen mit Aufrufen der REST-API; schickt ein Client mehrere Nachrichten in einer Anfrage (Batch), zählt jede einzeln.

Was ein Assistent anlegt oder ändert, steht im Änderungsprotokoll mit seinem Token als Akteur (`api:<Token-ID>:<Name>`).

Dort stehen auch das Ein- und Ausschalten des Zugangs und wer ein Token angelegt, übernommen, widerrufen oder deaktiviert oder einen Connector verbunden hat. Das Token selbst und sein Hash sind Zugangsdaten wie die Passkeys und stehen nicht darin.

Jedes Token hat einen verantwortlichen Inhaber; wird er [gesperrt oder entfernt](steuerberatung.md#sperren-und-entfernen) oder verliert er im SSO-Modus die Inhaberrolle, deaktiviert Haben seine Tokens, siehe [Tokens nach Gruppenentzug](installation-sso.md#tokens-nach-gruppenentzug).
