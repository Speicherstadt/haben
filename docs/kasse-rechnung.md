---
title: "Kasse: Rechnung bar bezahlt"
description: >-
  Eine Ausgangsrechnung bar kassieren: Teilzahlung, Zahlung vor der Rechnung, Trinkgeld, Skonto und Storno.
---

# Rechnung bar bezahlt

Bezahlt ein Kunde eine Rechnung bar, wählst du unter **Eintragen** die Art **Rechnung bar bezahlt**, dann die Rechnung, das Datum und den Betrag. Zur Auswahl stehen festgeschriebene Rechnungen in Euro mit offenem Betrag; der Betrag ist mit dem offenen vorbelegt.

Auf der Seite einer offenen Rechnung führt **Barzahlung in der Kasse erfassen** unter **Zahlungen** direkt hierher, mit der Rechnung schon gewählt, solange die Kasse [eingeblendet](einrichtung-fragen.md#bereiche-ausblenden) ist.

## Wie gebucht wird

- **Gebucht wie eine Zahlung im Bankabgleich**, nur Kasse statt Bank: Kasse an Forderungen.

    Bei **Ist-Versteuerung** wird die Umsatzsteuer mit der Bareinnahme fällig und steht in der Voranmeldung des Monats, in dem du das Geld bekommen hast (§ 13 Abs. 1 Nr. 1 Buchst. b UStG).

    Das gilt bei einer Teilzahlung anteilig je Steuersatz wie im [Bankabgleich](bank.md).

    Bei **Soll-Versteuerung** ist die Steuer schon mit der Rechnung angemeldet. In der [Anlage EÜR](jahreserklaerung-euer.md) zählt die Bareinnahme am Tag der Bareinnahme.
- **Teilzahlung:** Ein kleinerer Betrag lässt den Rest offen; die Rechnung ist dann teilbezahlt und bleibt in den [offenen Posten](auswertungen-offene-posten.md), im [Mahnwesen](rechnungen-mahnen.md#mahnen) und im Bankabgleich mit dem Rest. Gibt der Kunde mehr als offen, teilt Haben auf (siehe **Aufteilen**).

## Sonderfälle

- **Vor dem Rechnungsdatum:** Hat der Kunde schon bar bezahlt, bevor du die Rechnung schreibst, trägst du die Bareinnahme mit ihrem tatsächlichen Datum ein, sobald die Rechnung festgeschrieben ist; es gelten dieselben Regeln wie oben (EÜR: § 11 Abs. 1 EStG).

    Ist die Voranmeldung dieses Monats schon gesendet, weist die Seite des Monats bei Ist-Versteuerung darauf hin (siehe [Berichtigte Anmeldung](umsatzsteuer-abgeben.md#berichtigte-anmeldung)).
- **Aufteilen, etwa mit Trinkgeld:** Gibt der Kunde mehr als offen, etwa 50,00 € für 45,00 €, trägst du den ganzen Betrag ein. Der Rest wird eine **weitere Einnahme** mit eigener Zeile, gebucht wie eine [Bareinnahme ohne Rechnung](kasse-bareinnahme.md).

    Unter **Umsatzsteuer** (mit Sphären **Einnahme und Umsatzsteuer**) wählst du ihre Behandlung, dazu eine Notiz wie „Trinkgeld“ und wie dort KOST1 und KOST2.

    Trinkgeld an den Unternehmer selbst gehört zum Entgelt und wird wie die Leistung besteuert (§ 10 Abs. 1 Satz 2 UStG). Nicht zusammen mit Skonto.
- **Skonto:** Ist der Rest Skonto, buchst du ihn mit **Rest als Skonto ausbuchen** aus, am Datum der Bareinnahme und gebucht wie [Ausbuchen](rechnungen-ausbuchen.md#rest-ausbuchen).

    Zahlt der Kunde in der Frist genau den Betrag mit Skonto, ist das Häkchen schon gesetzt; die Fristen der Rechnung stehen mit **Betrag mit Skonto übernehmen** unter dem Betrag.

    Hat sich der Rest inzwischen geändert, etwa weil jemand eine andere Zahlung aufgehoben hat, bucht Haben nichts und nennt den neuen.
- **Skonto bei offener Korrektur** kannst du nach der [Bareinnahme](rechnungen-verrechnen.md#zahlung-bei-offener-korrektur) an der Rechnung ausbuchen, wenn die Korrektur nur Steuersätze der Rechnung enthält.

    Bei einem neuen Steuersatz oder für beides in einem Schritt [verrechne](rechnungen-verrechnen.md#verrechnen-ohne-zahlung) zuerst die Korrektur an der Rechnung. Dann erscheint das Häkchen wieder und du setzt es selbst.

## Nach dem Eintragen

- **Auf der Rechnung** steht die Zahlung unter **Zahlungen** als „bar“ mit der Nummer im Kassenbuch; die Rechnung ist bezahlt, sobald nichts mehr offen ist.
- **Storno:** **Stornieren** in der Liste schreibt eine Gegenzeile mit neuer Nummer und heutigem Datum und bucht gegen (Forderungen an Kasse, bei Ist die Umsatzsteuer zurück auf „nicht fällig“).

    Die Rechnung ist danach wieder offen, ein mit der Bareinnahme ausgebuchtes Skonto wird mit aufgehoben. Auch hier darf der Kassenbestand nicht negativ werden.

Eine Bareinnahme gehört zu genau einer Rechnung. Bezahlt ein Kunde mehrere Rechnungen auf einmal bar, trägst du je Rechnung eine Zeile ein.
