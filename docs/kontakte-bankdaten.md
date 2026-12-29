---
title: "Bankverbindungen und SEPA-Mandate am Kontakt"
description: >-
  IBANs von Kunden und Lieferanten am Kontakt verwalten und SEPA-Lastschriftmandate anlegen, widerrufen und vor dem Verfall prüfen.
---

# Bankverbindungen und Mandate

So hinterlegst du am [Kontakt](kontakte.md) die Konten und die Einzugsermächtigungen.

## Bankverbindungen

Hat ein Lieferant oder Kunde mehrere Konten, trägst du sie auf seiner Detailseite in der Karte **Bankverbindungen** ein, höchstens 10: IBAN und, wenn nötig, Bezeichnung, Kontoinhaber und BIC. Genau eine ist **bevorzugt**.

- **Bevorzugt:** An sie gehen die [Überweisungen](belege-ueberweisen.md#überweisen-sepa-datei) aus Haben. Für einen einzelnen Beleg wählst du dort unter **Zum Überweisen** eine andere.
- **Bekannt** sind alle aktiven: Eine [E-Rechnung](belege-iban.md#abweichende-iban-in-der-e-rechnung) mit einer davon wird nicht gesperrt, und der [Bankabgleich](bank-vorschlaege.md) wertet Zahlungen von und an jede als „IBAN bekannt vom Kontakt“ oder „IBAN des Lieferanten“.
- **Kontoinhaber:** nur, wenn das Konto auf einen anderen Namen läuft. Er steht dann statt des Lieferanten vom Beleg in SEPA-Datei und GiroCode, und die Liste der Überweisungen nennt ihn als Empfänger.
- **Neue IBANs** kommen nie still dazu. Nennt eine E-Rechnung eine unbekannte oder zahlt ein Kunde von einer, speicherst du sie nach der Prüfung mit **Im Kontakt speichern** am Beleg oder an der Zahlung.

    Einzige Ausnahme ist die [erste Zahlung](bank-zuordnen.md#teilzahlungen-und-mehrere-zuordnungen) eines Kunden ohne jede Bankverbindung. Sie steht dort als **nicht geprüft**: Der Bankabgleich kennt sie, überwiesen wird erst dorthin, wenn du sie mit **Ändern** prüfst und speicherst.
- **Deaktivieren** lässt eine alte Bankverbindung stehen, sie zählt aber nicht mehr als bekannt. Die bevorzugte erst, wenn keine andere aktiv ist; sonst bevorzuge vorher eine andere.
- **Löschen** fragt nach und geht nur, solange keine Überweisung aus Haben dorthin ging. Für die bevorzugte gilt dasselbe wie beim Deaktivieren.

## SEPA-Lastschriftmandate

Ziehst du Rechnungen per Lastschrift ein, hinterlegst du das Mandat des Kunden, seine Einzugsermächtigung, auf seiner Detailseite unter **SEPA-Lastschriftmandate**. Dafür braucht es zuerst die Gläubiger-ID in den [Firmendaten](einrichtung-firmendaten.md#firmendaten). Mandate gibt es nur von Kunden.

| Feld | Hinweis |
| --- | --- |
| Mandatsreferenz | Wie auf dem Mandat; bis 35 Zeichen, jede nur einmal. Haben lehnt Zeichen ab, die eine Lastschriftdatei nicht erlaubt ([DFÜ-Abkommen](https://www.ebics.de/de/datenformate/gueltige-version)). |
| Unterschrieben am | Datum der Unterschrift; nicht in der Zukunft. |
| Verfahren | Basislastschrift (CORE) oder Firmenlastschrift (B2B). Eine Firmenlastschrift setzt voraus, dass der Kunde kein Verbraucher ist und das Mandat auch seiner Bank vorliegt. |
| Kontoinhaber, IBAN, BIC | Das Konto, von dem eingezogen wird; vorbelegt mit Name und IBAN des Kontakts. Die IBAN muss aus dem EWR sein. Die BIC ist optional. |
| Schon eingezogen | Für ein Mandat, auf das vor Haben schon Lastschriften liefen: Der nächste Einzug ist dann eine Folgelastschrift. Mit dem Tag des letzten Einzugs rechnet Haben den Verfall richtig. |

## Verfall nach 36 Monaten

Ein Mandat, auf das 36 Monate lang keine Lastschrift eingereicht wurde, darf nicht mehr genutzt werden, gezählt ab dem letzten Einzug, auch wenn er zurückgegeben wurde ([SDD Core Rulebook](https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2026-09/EPC016-06%202025%20SDD%20Core%20Rulebook%20version%201.2.pdf), [SDD B2B Rulebook](https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2026-09/EPC222-07%202025%20SDD%20B2B%20Rulebook%20version%201.2.pdf)).

Als Einzug zählt der letzte Einzug vor Haben und jede nicht stornierte Rechnung per [Lastschrift](rechnungen-lastschrift.md#lastschrift) mit ihrem Fälligkeitstag; ohne Einzug zählt Haben ab der Unterschrift.

Der Status neben jedem Mandat zeigt, bis wann es gilt oder seit wann es abgelaufen ist; für einen neuen Einzug braucht es dann ein neues Mandat.

## Mandat ändern oder widerrufen

> [!IMPORTANT]
> Nichts wird überschrieben.

Mandate, ihre PDFs und Widerrufe lassen sich nur anlegen, nicht ändern oder löschen; jede Änderung steht im Änderungsprotokoll.

Ändert sich etwas am Mandat, etwa die Bankverbindung, legst du ein neues an.

**PDF hinterlegen** speichert das unterschriebene Mandat; ein späteres PDF ersetzt es in der Anzeige, das frühere bleibt gespeichert.

**Widerrufen** beendet ein Mandat ab heute, nach einer Rückfrage.

Ein eigenes System, etwa eine Abo-Plattform, legt Mandate über die [REST-API](api-kontakte.md#lastschriftmandate) an, liest sie mit Status und widerruft sie.
