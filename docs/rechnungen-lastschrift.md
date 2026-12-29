---
title: "Rechnungen per SEPA-Lastschrift einziehen"
description: >-
  Lastschrift auf der Rechnung wählen, Vorabankündigung, Prüfungen vor dem Festschreiben und die Sammeldatei pain.008 für deine Bank erzeugen.
---

# Lastschrift

Mit einer SEPA-Lastschrift ziehst du den Betrag einer [Rechnung](rechnungen.md) selbst vom Konto deines Kunden ein.

## Lastschrift einrichten

Dafür braucht es die Gläubiger-ID in den [Firmendaten](einrichtung-firmendaten.md#firmendaten) und ein gültiges [Mandat des Kunden](kontakte-bankdaten.md#sepa-lastschriftmandate), seine Einzugsermächtigung.

Im Rechnungseditor stellst du die **Zahlungsart** auf **SEPA-Lastschrift**; das jüngste gültige Mandat des Kunden ist vorgewählt. Hat der Kunde keins, führt ein Link zu den Mandaten beim Kontakt. Eingezogen wird am Fälligkeitstag, also Rechnungsdatum plus Zahlungsziel.

### Hinweis auf der Rechnung

Statt der Bitte um Überweisung steht unter der Summe: „Den Betrag von … ziehen wir am … per SEPA-Lastschrift von Ihrem Konto … ein (Mandatsreferenz …, Gläubiger-ID …).“

Das ist die Vorabankündigung, die vor jedem Einzug nötig ist ([SDD Core Rulebook](https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2026-09/EPC016-06%202025%20SDD%20Core%20Rulebook%20version%201.2.pdf)).

Ohne andere Absprache muss sie spätestens 14 Kalendertage vor dem Einzug beim Kunden sein; ein kürzeres Zahlungsziel setzt eine Absprache voraus, etwa im Mandat.

Einen GiroCode gibt es dann nicht, damit der Kunde nicht doppelt zahlt.

**In der E-Rechnung** stehen Lastschrift, Mandatsreferenz, Gläubiger-ID und IBAN des Kunden und derselbe Hinweis wie im PDF.

### Prüfung vor dem Festschreiben

Vor dem Festschreiben prüft Haben: Gläubiger-ID vorhanden, Mandat des Kunden der Rechnung, Mandat am Einzugstag gültig ([nicht widerrufen, nicht verfallen](kontakte-bankdaten.md#sepa-lastschriftmandate)), Rechnung in Euro und ohne Skonto, denn eingezogen wird der volle Betrag.

Storno und Rechnungskorrektur werden nie eingezogen; sie bekommen die Zahlungsart Überweisung.

### Wiederkehrende Rechnungen

Wiederkehrende Rechnungen haben dieselbe Zahlungsart; jede Rechnung nimmt das jüngste am Fälligkeitstag gültige Mandat. Gibt es keins, entsteht keine Rechnung, und die Vorlage zeigt den Grund; der nächste Lauf holt den Termin nach, sobald ein Mandat da ist.

Passe dann Rechnungsdatum und Zahlungsziel vor dem Festschreiben an, denn eingezogen wird erst nach der Vorabankündigung.

## Sammeldatei für die Bank

Unter **Verkauf › Lastschriften** stehen alle festgeschriebenen, offenen Rechnungen mit Zahlungsart Lastschrift, die in keiner Datei stehen (nach einer [Rücklastschrift](bank-lastschriften.md#lastschriften-aus-haben) wieder).

Du wählst das **Konto, auf das das Geld kommt** (Gläubigerkonto), und die Rechnungen und lädst mit **Lastschriftdatei erzeugen** eine oder mehrere SEPA-Dateien (pain.008, nach dem [DFÜ-Abkommen](https://www.ebics.de/de/datenformate/gueltige-version) der Deutschen Kreditwirtschaft) herunter, die du alle im Online-Banking hochlädst.

> [!WARNING]
> Datei und Lastschriften lassen sich nach dem Erzeugen nicht ändern oder löschen.

Vor dem Erzeugen fragt Haben nach und nennt Zahl und Summe der Lastschriften, das Konto und die Zahl der Dateien.

### Termine und Dateien

- **Einzugstag** ist die Fälligkeit der Rechnung, frühestens der zweite Bankgeschäftstag (TARGET) nach heute.

    Hat deine Bank eine frühere Annahmeschlusszeit, lade die Datei entsprechend früher hoch.
- **Frühestens 14 Kalendertage vor Fälligkeit** lässt sich eine Lastschrift einreichen; spätere Rechnungen stehen mit dem Tag in der Liste, ab dem sie gehen.
- **Gutschrift:** Die Bank schreibt jeden Sammler als eine Summe gut; der Bankabgleich teilt sie auf die Rechnungen auf. Im Verwendungszweck steht „Rechnung“ und die Nummer.
- **Filtern:** Die Liste lässt sich nach Einzugstag und Verfahren filtern. **Alle auswählen** nimmt nur die gezeigten Rechnungen, und nur sie gehen in die Datei.
- **Getrennte Dateien:** Basis- und Firmenlastschriften (CORE und B2B) kommen in getrennte Dateien, ebenso je höchstens 500 Lastschriften.

    Manche Banken nehmen nicht mehr an (etwa die [Deutsche Bank über HBCI/FinTS](https://www.deutsche-bank.de/pk/konto-und-karte/services/hbci-fints.html); die [Commerzbank beim Hochladen](https://www.commerzbank.de/hilfe/online-banking-login-zugang/online-banking-sepa-datei-hochladen/) nimmt 999). Auf einmal gehen bis zu 10.000 Rechnungen.
- **Mandat:** Das Mandat muss am Einzugstag gelten. Jede Lastschrift zählt als Einzug für den [Verfall nach 36 Monaten](kontakte-bankdaten.md#sepa-lastschriftmandate), auch wenn sie zurückkommt.
- **EWR:** Lastschriften gehen nur von Konten im EWR.

### Nach dem Erzeugen

Gebucht wird beim Erzeugen nichts. Die Rechnung bleibt offen, bis der Bankabgleich die Gutschrift zuordnet. Unter **Erzeugte Dateien** lädst du jede Datei erneut herunter.
