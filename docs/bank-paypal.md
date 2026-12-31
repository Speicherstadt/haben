---
title: "PayPal-Umsätze abrufen und Gebühren buchen"
description: >-
  PayPal in Haben: Aktivitäten als CSV importieren oder über die API abrufen, Gebühren automatisch buchen und Lastschriften über die Referenz abgleichen.
---

# PayPal

PayPal-Umsätze kommen als CSV-Export der Aktivitäten oder [über die API](#paypal-umsätze-über-die-api) in ein eigenes Konto. [Konto anlegen](bank-zahlungsdienstleister.md#konto-anlegen-und-importieren) und [Zahlungen zuordnen](bank-gebuehren.md) gehen wie bei den anderen Dienstleistern.

## Aktivitätenexport importieren

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen. Hast du den Zeitraum schon abgerufen, importiere ihn nicht noch einmal.

Nimm den Export mit der Spalte „Auswirkung auf Guthaben“ (englisch „Balance Impact“), sonst bleiben Vormerkungen wie die „Allgemeine Autorisierung“ stehen und die Bankgutschrift zur Lastschrift fehlt. Mit der Spalte lässt Haben weg, was kein Geld bewegt, auch vorübergehende Einbehaltungen.

Schon importierte Vormerkungen entfernt ein erneuter Import nicht; stehen Vormerkung und Rückbuchung beide im Konto, [verrechnest du sie](bank-aufheben.md#gegenläufige-umsätze-verrechnen).

### Ausstehende Zeilen, die Haben übernimmt

Haben übernimmt sie, obwohl PayPal sie nicht als abgeschlossen führt:

- **„Bankgutschrift auf PayPal-Konto“:** das Gegenstück der Lastschrift auf dem Bankkonto ([Auszahlungen](bank-auszahlungen.md#auszahlungen)).
- **„Allgemeine Abbuchung“** mit Wirkung „Soll“: Damit überweist PayPal eine Erstattung aufs Bankkonto zurück.
- **„Von Nutzer eingeleitete Abbuchung“** mit Wirkung „Soll“: die Sofortabbuchung aufs Bankkonto, die dauerhaft auf „Wird bearbeitet“ steht.

Die Sofortabbuchung erkennt Haben im englischen Export noch nicht.

## PayPal-Umsätze über die API

Statt des Aktivitätenexports (CSV) kann Haben die Umsätze von PayPal selbst abrufen: nach Zeitplan und mit **Jetzt abrufen**. Der Export bleibt der Weg für Zeiträume vor dem ersten Abruf, nur fehlende [Bankgutschriften](#bankgutschriften-nachholen) holt Haben auch dort nach.

### Einrichten

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen. Hast du Exporte importiert, stelle **Abruf ab** auf den Tag nach dem letzten Tag des Exports, sonst entstehen [mögliche Dubletten](bank-dubletten.md#dubletten).

1. **Bei PayPal (einmalig):** Im [Developer Dashboard](https://developer.paypal.com/dashboard/applications/live) unter **Apps & Credentials** eine App für die **Live**-Umgebung anlegen (für Tests eine in der **Sandbox**).

    In ihren Features **Transaction Search** einschalten. Haben braucht nur lesenden Zugriff. Fehlt das Recht, nennt Haben an der Verbindung „Transaction Search“.

2. **In Haben:** Eine [Verbindung](bank-verbindungen-api.md) mit Anbieter **PayPal** anlegen: Client-ID und Secret eintragen, die **Umgebung** (Live oder Sandbox) und die **Zeitzone des PayPal-Kontos** wählen, später **Abruf ab**.

PayPal liefert Transaktionen der letzten drei Jahre; einen älteren **Abruf ab** lehnt Haben ab. Live und Sandbox haben verschiedene Zugangsdaten.

> [!WARNING]
> Eine ausstehende Zahlung holt Haben höchstens 45 Tage zurück nach. Bleibt sie länger offen, fehlt sie im Konto, ohne dass der Abruf es meldet. Für sie bleibt der Aktivitätenexport.

### Was im Konto ankommt

- **Zahlungen** brutto und ihre Gebühr als eigene Zeile, Erstattungen und Rückbuchungen mit Bezug auf die Zahlung, Abbuchungen auf das Bankkonto als Geldtransit.
- **Zurückgebuchte Zahlung:** Eine später zurückgebuchte Zahlung bleibt gebucht; die Rückbuchung ist ein eigener Umsatz.
- **Ausstehend oder abgelehnt:** keine Umsätze, die Meldung des Abrufs nennt sie. Reservierungen im Guthaben lässt Haben aus.
- **Trotzdem übernommen,** auch wenn PayPal sie noch als ausstehend meldet: die Bankgutschrift zu einer Lastschrift, die Allgemeine Abbuchung zu einer Erstattung und die Sofortabbuchung aufs Bankkonto (Ereigniscode T0403, Status R), die PayPal nie abschließt.

### Bankgutschriften nachholen

Fehlt im PayPal-Konto die Bankgutschrift zu einer Lastschrift, etwa weil ein Export sie nicht enthielt, holst du sie unter **Einstellungen › Bank** an der PayPal-Verbindung nach: **⋯ › Bankgutschriften nachholen …**, **Von** und **Bis** wählen, **Nachholen**. Die Meldung danach nennt, wie viele Haben übernommen hat.

- **Zeitraum:** bis zum Tag vor dem letzten Abruf, auch vor **Abruf ab**. Wo der nächste Abruf beginnt, ändert sich nicht.
- **Schon im Konto:** Eine Gutschrift mit derselben PayPal-Kennung und demselben Betrag lässt Haben aus, auch wenn sie aus einem Export stammt.
- **Ohne die Zahlungen dazu** erhöht eine Gutschrift nur das Guthaben, und übernommene Umsätze lassen sich nicht löschen. Fehlen auch die Zahlungen, importiere stattdessen den Aktivitätenexport.
- **Alles andere,** etwa Abbuchungen aufs Bankkonto oder die Rückbuchung einer geplatzten Lastschrift, holt Haben hier nicht nach.
- **Von Hand eingetragen:** Wie bei jedem [Quellenwechsel](bank-von-hand.md#quellenwechsel) kommen nur Gutschriften nach dem letzten eingetragenen Tag dazu.
- **Der Menüpunkt fehlt,** solange kein Abruf Umsätze übernommen hat, wenn der letzte fehlgeschlagen ist und bei einem stillgelegten oder ausgeschlossenen Konto.

### Zeitzone

Haben bildet den Buchungstag in der Zeitzone, die du beim Verbinden einstellst (Standard `Europe/Berlin`); sie sollte der Spalte „Zeitzone“ deines Exports entsprechen. Ändere sie nicht nachträglich: Derselbe Umsatz mit anderem Tag wäre ein Konflikt, der den Abruf anhält.

### Grenzen

- **CSV und Abruf:** Bei Überschneidungen zeigt Haben Umsätze mit derselben PayPal-Kennung und demselben Betrag als [mögliche Dubletten](bank-dubletten.md#dubletten).
- **Tag:** Der Export nennt den Tag der Fertigstellung, der Abruf den Beginn der Transaktion; bei verzögerten Zahlungen wie einer Lastschrift weichen sie ab.
- **Nur Euro:** Andere Währungen meldet Haben und übernimmt sie nicht.
- **Kein Saldo:** Was vor **Abruf ab** im Guthaben lag, trägst du als Anfangsbestand ein ([Saldo und Anfangsbestand](bank-auszahlungen.md#saldo-und-anfangsbestand)).
- **Livebetrieb:** Der Abruf ist noch nicht an einem Konto im Livebetrieb geprüft, auch nicht das Nachholen der Bankgutschriften.

## PayPal-Gebühren automatisch buchen

Unter [**Name und Zweck …**](bank-konto-einstellungen.md#name-und-zweck) schaltest du am PayPal-Konto **PayPal-Gebühren automatisch buchen** ein; ohne den Haken bleibt jede Gebühr offen.

Nach jedem Abruf mit neuen Umsätzen und einmal je Stunde bucht Haben dann jede offene Gebühr wie **Kontoführung und Bankgebühren** im Abgleich: auf die Nebenkosten des Geldverkehrs (SKR03 4970, SKR04 6855), ohne Umsatzsteuer, eine erstattete Gebühr als Minderung. Das gilt auch für Gebühren, die beim Einschalten schon offen waren.

Gebucht wird nur die Gebühr, die PayPal beim [Abruf über die API](#paypal-umsätze-über-die-api) zu einer Transaktion nennt. Offen bleiben:

- eigenständige Gebühren wie eine Monats- oder Konfliktgebühr;
- Gebühren, die nur aus einem Aktivitätenexport stammen;
- Gebühren mit offenem [Dublettenverdacht](bank-dubletten.md#dubletten) oder ungeklärtem Konflikt des Abrufs;
- Gebühren in einem schon gemeldeten Zeitraum (Voranmeldung, Jahreserklärung, abgeschlossenes Jahr); die [Überwachung](installation-ueberwachung.md) meldet sie einmal;
- Gebühren, deren Zuordnung du aufgehoben hast;
- Gebühren auf einem [stillgelegten Konto](bank-konto-entfernen.md#konto-stilllegen).

Buchst du die Gebühren auf eine [Sammelrechnung](bank-gebuehren.md#sammelrechnung-der-gebühren) von PayPal, lass den Haken aus. Die Buchung steht in der Liste als **automatisch zugeordnet**, im [Änderungsprotokoll](buchhaltung-unveraenderbar.md#änderungsprotokoll) unter `system:bank-zuordnung`, und lässt sich [aufheben](bank-aufheben.md).

## Abgleich über die Referenz

PayPal nennt beim [Abruf über die API](#paypal-umsätze-über-die-api) zu einer Bankgutschrift die Kennung, unter der deine Bank die Lastschrift führt. Auf dem Kontoauszug steht sie als EndToEndId, als Kundenreferenz oder im Verwendungszweck hinter `EREF:`.

Nennen beide Umsätze dieselbe Kennung, schlägt Haben genau dieses Paar vor. So bekommt von mehreren gleich hohen Lastschriften jede ihr eigenes Gegenstück, auch mehr als fünf Tage auseinander und auch, wenn auf der Bank der Händler steht.

- **Bedingungen:** Gegenbetrag und Währung stimmen, beide Umsätze sind ganz offen und ohne offenen [Dublettenverdacht](bank-dubletten.md#dubletten), und auf jeder Seite passt nur einer. Nennen zwei Bankumsätze dieselbe Kennung, entscheidet die Referenz nichts.
- **Wo der Vorschlag steht:** gleich am Umsatz und in der Liste, im Bankkonto als „Geldtransit mit PayPal“, im PayPal-Konto mit dem Namen des Bankkontos.

    Mehrere [bestätigst du gemeinsam](bank-umsatzliste.md#vorschläge-bestätigen). Liegt der Bankumsatz auf einem Privatkonto, steht der Vorschlag nur am Umsatz im PayPal-Konto.

- **Beleg zum Einkauf:** Den ordnest du der Zahlung im PayPal-Konto zu; dort schlägt Haben ihn vor, auch wenn sein Datum besser zur Lastschrift passt.

    Am Bankumsatz schlägt Haben weder Beleg noch Dauerbeleg oder eine gelernte Kategorie vor, sonst zählte der Aufwand doppelt; von Hand bleiben sie wählbar.

- **Ohne gemeinsame Kennung** bleibt es beim Vorschlag über Betrag und Datum. Ein Gegenstück, das nach seiner Kennung zu einem anderen offenen Umsatz gehört, lässt er aus.
- **Ohne Kennung sind** Umsätze aus dem Aktivitätenexport, der sie nicht nennt, und solche, die Haben abgerufen hat, bevor es die Kennung speicherte. Einen Transaktionscode hinter `TXID` im Verwendungszweck wertet Haben nicht aus.

Geprüft ist das an einer Lastschrift auf einem Konto einer Bank. Bei Auszahlungen aufs Bankkonto hat die Kennung auf beiden Seiten dieselbe Form; einzeln verglichen ist sie noch nicht.

## Danach

- [Was jeder Import übernimmt](bank-zahlungsdienstleister.md#was-der-import-übernimmt) (nur abgeschlossene Zeilen in Euro)
- [Zahlungen und Gebühren zuordnen](bank-gebuehren.md)
- [Auszahlungen und Saldo](bank-auszahlungen.md)
