---
title: "REST-API: Übersicht und offene Posten"
description: >-
  Den Stand auf einen Blick und die offenen Rechnungen und Belege aus Haben in einem eigenen Programm anzeigen,
  nur lesend mit dem Recht uebersicht:lesen.
---

# Übersicht und offene Posten

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten). `HABEN`, `TOKEN` sowie Ändern und Löschen: [Beispiele](api-beispiele.md#beispiele).

Ein eigenes Programm, etwa eine Praxis- oder Auftragssoftware, zeigt damit, was in Haben offen ist, ohne dass du Haben öffnest. Beide Endpunkte lesen nur und brauchen das Recht `uebersicht:lesen`.

```sh
curl -s "$HABEN/uebersicht" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/offene-posten?limit=50" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/offene-posten?contactId=7d1e…" -H "Authorization: Bearer $TOKEN"
```

- **`GET /uebersicht`** nennt den Stand von heute, mit denselben Zahlen wie die Übersicht in Haben:
    - `invoices`: Summe und Anzahl der offenen Rechnungen, davon überfällig, Entwürfe, Umsatz netto im laufenden Monat und im Vormonat (Erlöskonten nach Buchungsdatum).
    - `documentsToReview`: Belege mit dem Stand „Zu prüfen“.
    - `unmatchedBankTransactions`: Bankumsätze ohne Zuordnung als Anzahl je Konto. Einzelne Umsätze liest [`GET /bankumsaetze`](api-bankumsaetze.md) mit `bank:lesen`.
    - `vatReturn`: die aktuelle Umsatzsteuer-Voranmeldung mit Fälligkeit, Stand (`sent`, `draft`, `missing`) und Zahllast; `null` bei Kleinunternehmern, die in diesem Zeitraum keine Umsatzsteuer [selbst schulden](umsatzsteuer-zeitraum.md#voranmeldung-als-kleinunternehmer). `vatPeriod` nennt den Zeitraum immer.
    - `pendingDepreciation`, `appealDeadlines`, `elsterCertificateValidUntil` und `nextDeadlines` (die nächsten fünf offenen Fristen ohne [Vertragsfristen](fristen.md#vertragsfristen), mit `url` zur Seite in Haben).
    - `companyIssues`: Sätze zu fehlenden Firmendaten, leer, wenn alles da ist.
- **`GET /offene-posten`** listet `receivables` (festgeschriebene Rechnungen, die noch nicht bezahlt sind; bei Bilanzierern mit Anzahlungen auch noch nicht abgerechnete Leistungen) und `payables` (gebuchte Belege, die per Bank zu zahlen sind) nach Fälligkeit, je mit `sum`, `overdueSum`, `total` und einer Seite `data`.
    - `limit` und `offset` gelten für beide Listen und stehen einmal in der Antwort; `total` steht je Liste; die Summen sind von `limit` und `offset` unabhängig.
    - Jeder Posten nennt seine `contactId` (`null` ohne Kontakt, etwa bei einem frei eingetragenen Lieferanten).
    - Mit `contactId` stehen in beiden Listen nur die Posten dieses Kontakts, und `sum`, `overdueSum` und `total` zählen nur sie. Die Posten eines [Sammelkontakts](rechnungen-fremdsystem-kunden.md#sammelkontakt-für-privatkunden) lassen sich nicht nach Käufern trennen. Ein unbekannter Kontakt ergibt leere Listen.
    - `daysOverdue` ist 0, solange ein Posten nicht überfällig ist.
    - Eine Rechnung mit [Ratenzahlung](rechnungen-raten.md#ratenzahlung) steht je offener Rate einmal in der Liste, `installment` nennt Nummer und Anzahl; `gross` und `open` sind dann die Beträge der Rate.
    - `open` ist negativ bei einer Erstattung, etwa aus dem Storno einer bezahlten Rechnung.
    - Nicht in den Listen: Anzahlungsanforderungen, Erstattungen von Anzahlungen und offene Posten beim Finanzamt; sie stehen in Haben unter Auswertungen.
    - Die `id` einer Forderung ist die ID der Rechnung, die einer Verbindlichkeit die des Belegs; den Zahlungsstand einer Rechnung im Einzelnen liest `GET /rechnungen/{id}`.

Über [MCP](ki-assistenten.md) liefern die Werkzeuge `uebersicht` und `offene_posten` dieselben Summen für KI-Assistenten, dort in Euro; noch nicht abgerechnete Leistungen stehen dort nur in der Summe, nicht als einzelne Posten.

## Was das Recht `uebersicht:lesen` sieht

Nur den Firmennamen und Hinweise auf fehlende Firmendaten, Summen, die Namen der Bankkonten mit der Anzahl offener Umsätze, Fristen mit dem Namen des Bescheids, das Ablaufdatum des ELSTER-Zertifikats und die einzelnen offenen Rechnungen und Belege mit Kunde oder Lieferant samt Kontakt-ID, Nummer und Betrag.

Keine PDFs und keine einzelnen Bankumsätze. Wie du ein Token anlegst und was für alle Tokens gilt, steht unter [REST-API](api.md#einrichten) und [Sicherheit](api-grundlagen.md#sicherheit).

[Zurück zur REST-API](api.md)
