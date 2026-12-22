---
title: "REST-API: Belege ändern und buchen"
description: >-
  Belege aus einem eigenen Programm ändern und buchen, mit eigenen Rechten, Buchungsvorschau und Versionsprüfung.
---

# Belege ändern und buchen

Ein Programm, das Belege vorbereitet und prüfen lässt, ändert und bucht sie damit in Haben. Jeder Schritt geht durch dieselben Funktionen wie in der Oberfläche, mit denselben Prüfungen und Sperren; im Änderungsprotokoll steht das Token als Akteur. Jedes Recht vergibst du eigens ([Einrichten](api.md#einrichten)). Adresse und Token stehen wie in den [Beispielen der REST-API](api.md#beispiele) in `HABEN` und `TOKEN`.

1. **Lesen:** `GET /belege/{id}` liefert den Beleg mit `version`, `issues` und den Positionen in `lines`.
2. **Ändern** (`belege:bearbeiten`): `PATCH /belege/{id}` mit `version` und nur den Feldern, die sich ändern. `lines` ersetzt alle Positionen (Kategorie, Beschreibung, Satz, Netto in Cent), `amounts` setzt je Satz die Steuer laut Rechnung und den abziehbaren Anteil. Bei [mehreren Anlagegütern](anlagen.md#mehrere-anlagegüter-auf-einer-rechnung) stehen die weiteren in `furtherAssets`, `assetNumber` je Position ordnet sie zu (1 = `asset`, ab 2 `furtherAssets`). Die Antwort trägt die neue `version`.
3. **Vorschau** (`belege:buchen`): `GET /belege/{id}/buchungsvorschau` zeigt wie „So wird gebucht“ die Buchungszeilen zum gespeicherten Stand (`entries`) oder in `problem`, warum es so nicht geht, dazu mögliche Dubletten (`duplicates`).
4. **Buchen** (`belege:buchen`): `POST /belege/{id}/buchen` mit der `version`, zu der du die Vorschau geprüft hast.

```sh
curl -s -X PATCH "$HABEN/belege/0c9a…" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{ "version": "2026-12-20T10:15:00.123Z", "documentDate": "2026-11-30", "statedGross": 11900,
        "lines": [{ "category": "software", "description": "Server", "taxRate": 1900, "net": 10000 }] }'
curl -s "$HABEN/belege/0c9a…/buchungsvorschau" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$HABEN/belege/0c9a…/buchen" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{ "version": "2026-12-20T10:16:02.481Z" }'
```

- **Version:** Hat sich der Beleg seit dem Lesen geändert, in Haben oder über die API, antwortet Haben mit `409` und schreibt nichts. Lies ihn dann neu und entscheide noch einmal. Die Zeile im Änderungsprotokoll, die den Beleg bucht oder auf den USt-Kurs warten lässt, nennt so die Version, die das Programm freigegeben hat. Sie sichert den Stand des Belegs; Firmendaten, Konten und gesperrte Zeiträume gelten, wie sie beim Buchen sind.
- **Nur, was sich ändern soll:** Ohne `lines` und `amounts` bleiben Positionen und Beträge je Satz, wie sie sind. Ergäbe eine Änderung andere, etwa ein Wechsel der Steuerbehandlung (`reverseCharge`), lehnt Haben mit `422` ab; schick dann `lines` mit. `erstattetBezahltes` und `teilleistungen13b` fallen wie im Formular weg, sobald sie nach der Änderung nicht mehr gelten. `paidAt` („Bezahlt am“) entfällt mit einem anderen Zahlweg als `privat`, und ein anderer `supplierName` ohne `supplierContactId` löst die Verknüpfung zum Kontakt.
- **Nicht ändern** lassen sich über die API Belege in Fremdwährung, Abrechnungen über einen Zeitraum, ein Durchschnittssatz nach § 24 UStG und Vorlagegrundlagen; `lines` nicht, solange eine Position eine Kostenstelle, ein eigenes Konto oder einen Privatanteil mit Bezug hat. Ohne `lines` bleiben diese erhalten. **Nicht buchen** lassen sich Abrechnungen über einen Zeitraum und Vorlagegrundlagen. Belege in Fremdwährung und mit Durchschnittssatz nach § 24 UStG lassen sich buchen, haben über die API aber keine Vorschau: `problem` verweist dann auf die Seite des Belegs.
- **Buchen** prüft wie die Seite des Belegs: Was fehlt, kommt mit `422` und je Feld in `issues`; betrifft der Grund den ganzen Beleg, etwa ein abgeschlossenes Jahr, ist `path` leer. Ein Rest zum Gesamt laut Beleg (`statedGross`) und gelesene Sätze ohne Position (`verworfeneSaetze`) kommen vor allem Übrigen, auch in der Vorschau. Mit eingeschalteten [Sphären](buchhaltung.md#sphären) braucht jede Position mit Aufwand oder Ertrag eine KOST1 mit Sphäre; die wählst du in Haben. Fehlt der USt-Kurs des Monats, wartet der Beleg (`status: "wartend"`); jede Änderung nimmt die Freigabe zurück, und er steht wieder auf `neu`.
- **GbR:** Ist der Beleg privat bezahlt oder hat er einen Privatanteil, gehört `gbrPartnerNumber` dazu, die Nummer des Gesellschafters; ohne sie, mit einer unbekannten Nummer oder bei einem Beleg ohne Privatkonto kommt `422`.
- **Mögliche Dublette:** Gibt es vom selben Lieferanten einen Beleg mit derselben Rechnungsnummer, bucht Haben erst mit `duplicateConfirmed: true`; sonst kommt `409` mit den Belegen in `issues`.
- **Wiederholen:** Ist der Beleg mit dem Stand der `version` schon gebucht oder freigegeben, kommt er mit `bookedNow: false` zurück, ohne zweite Buchung; auch zwei gleichzeitige Aufrufe buchen nur einmal. Ist ein anderer Stand gebucht, etwa nach einer Änderung in Haben, kommt `409`, auch wenn die alte Version schon einmal freigegeben war.
- **Anders als der Buchungsdialog** fragt die API vor dem Buchen eines Belegs mit § 13b für eine EU-Leistung oder mit innergemeinschaftlichem Erwerb die USt-IdNr. des Lieferanten nicht beim BZSt ab, wie auch das [Festschreiben](api.md#festschreiben-und-versenden) über die API nicht.
- **Danach** ist der Beleg festgeschrieben. Storno und Neuerfassung bleiben in Haben.
