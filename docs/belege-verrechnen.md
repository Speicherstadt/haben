---
title: "Belege verrechnen: Gutschrift oder Guthaben"
description: >-
  Rechnungen ohne Zahlung erledigen: gegen eine Gutschrift des Lieferanten oder ein aufgeladenes Guthaben
  verrechnen, samt Folgen.
---

# Verrechnen ohne Zahlung

Manche Rechnungen werden nie bezahlt, sondern gegen eine Gutschrift des Lieferanten aufgerechnet. Typisch sind Abschläge und Jahresabrechnungen: Der Versorger schreibt ein Guthaben gut und verrechnet es in den Folgemonaten, abgebucht wird nichts mehr. Bis dahin blieben Rechnung und Gutschrift offen.

## Mit einem Beleg verrechnen

Auf der Belegseite eines gebuchten Belegs steht dafür unter **Verrechnung**, wie viel noch offen ist, und der Knopf **Mit einem Beleg verrechnen**. Dort wählst du:

- **Gegenbeleg:** die Gutschrift desselben Lieferanten.
- **Betrag:** vorgeschlagen wird der kleinere der beiden offenen Beträge. Bei Teilverrechnung bleibt der Rest offen und lässt sich später mit einer weiteren Rechnung ausgleichen.
- **Tag der Aufrechnung** und **Grund**, beide Pflicht, weil die Verrechnung steuerlich an diesem Tag wirkt. Das Datum darf nicht vor dem jüngeren der beiden Belege liegen und nicht in der Zukunft; vorbelegt ist heute.

Haben verrechnet nur, was zusammenpasst:

- Beide Belege sind gebucht, laufen über die Bank und sind nicht storniert.
- Sie gehören demselben Lieferanten und zeigen in verschiedene Richtungen, also eine Rechnung und eine Gutschrift.
- Der Betrag überschreitet keinen der beiden offenen Reste.

Danach:

- **Kein Geld bewegt sich:** Es entsteht kein Bankumsatz, kein Kassenstand ändert sich, und die Buchungen beider Belege bleiben, wie sie sind.
- **Beide Belege sind erledigt;** die Verrechnung steht bei beiden mit Datum, Gegenbeleg und Grund.
- **In den Auswertungen** zählt die Verrechnung wie eine Zahlung am Tag der Aufrechnung. In der EÜR fließen der Aufwand der Rechnung und die Minderung aus der Gutschrift in den Zeitraum, in dem aufgerechnet wird, nicht in den des Rechnungsdatums.

**Aufheben** setzt eine Verrechnung zurück, wie bei den Ausbuchungen mit einer Gegenzeile, damit die Spur erhalten bleibt. Dabei gibst du den Tag der Aufhebung an: Die Gegenzeile wirkt an diesem Tag, nicht rückwirkend auf den Tag der Verrechnung. Ein bereits gemeldetes Jahr bleibt damit unverändert.

??? info "Rechtsgrundlage und Buchung"

    Die Aufrechnung mit einer fälligen Gegenforderung ist eine Leistung im Sinne des § 11 Abs. 2 EStG (H 11 EStH „Aufrechnung“, BFH vom 19.04.1977, BStBl II S. 601). Gebucht wird je Beleg Verbindlichkeiten gegen das Verrechnungskonto (SKR03 1590, SKR04 1370), zusammen steht es auf null.

Im Monat der Aufrechnung wirkt der verrechnete Anteil auch auf geparkte Steuer:

- **Gutschrift mit Erstattet bereits Bezahltes:** Die Vorsteuer mindert sich (§ 17 Abs. 1 Satz 2 UStG, [Gutschrift für schon Bezahltes](belege-buchen.md#gutschrift-für-schon-bezahltes)).
- **Rechnung mit Leistung nach dem Belegdatum:** Die Vorsteuer wird abziehbar ([Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)).
- **§ 13b aus dem EU-Ausland mit Leistung nach dem Belegmonat:** Die Steuer entsteht ([§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger)).

## Mit einer Aufladung verrechnen

Hast du beim Anbieter [Guthaben aufgeladen](bank-ueberzahlung.md#aufladung-eines-guthabens), verbraucht seine spätere Rechnung dieses Guthaben. Du buchst sie als Beleg mit der Bezahlung **Über das Geschäftskonto**. Danach klickst du auf der Belegseite unter **Verrechnung** auf **Mit einer Aufladung verrechnen**; gibt es auch eine Gutschrift des Lieferanten, heißt der Knopf **Mit Beleg oder Aufladung verrechnen**.

- **Aufladung** (mit Gutschrift **Verrechnen mit**): jede als „Aufladung Guthaben“ gebuchte Zahlung mit übrigem Guthaben, die anderer Anbieter in einer eigenen Gruppe.
- **Betrag:** höchstens, was am Beleg offen und von der Aufladung übrig ist. Reicht das Guthaben nicht, verrechnest du den Rest mit einer weiteren Aufladung oder ordnest ihm eine Zahlung zu.
- **Tag der Aufrechnung:** vorbelegt ist der spätere Tag von Beleg und Aufladung. Früher geht nicht, in der Zukunft auch nicht; nach einer Aufhebung beginnt es mit deren Tag. Ist die EÜR für dieses Jahr schon abgegeben, wähle einen Tag im laufenden Jahr.
- **Grund:** hier optional.

Der Aufwand zählt damit einmal, im Jahr der Aufladung, auch wenn die Rechnung erst im nächsten Jahr kommt.

- **Privatanteil:** Trägt der Beleg einen [Privatanteil](belege-privatanteil.md), steht im Jahr der Aufladung trotzdem der volle Betrag; gekürzt wird erst mit der Verrechnung.
- **Vorsteuer und Kostenstelle** kommen aus der Rechnung; bis dahin steht die Aufladung unter **Ohne Kostenstelle**.
- **Aufheben** geht wie oben; die Aufladung aufheben oder den Beleg stornieren kannst du erst danach.
- **Restguthaben:** Wie viel bleibt, zeigt der [Kontakt des Anbieters](kontakte-rechnungen.md#restguthaben-beim-anbieter).

Nicht möglich ist das für Belege mit einem Anlagegut, auch mit Hardware bis 800 € (GWG), weil ihre Kosten nicht mit der Zahlung zählen, und wenn du bilanzierst (GmbH, UG, [Einzelunternehmen mit Bilanz](einzelunternehmen-bilanz.md)).

??? info "Rechtsgrundlage und Buchung"

    Gebucht wird Verbindlichkeiten (SKR03 1600, SKR04 3300) an das Aufwandskonto der Aufladung, brutto und ohne Umsatzsteuer. Abgeflossen ist die Ausgabe mit der Aufladung (§ 11 Abs. 2 Satz 1 EStG), die Rechnung ändert daran nichts. Bei einem Anlagegut gilt § 4 Abs. 3 Satz 3 EStG, bei einem geringwertigen mit § 6 Abs. 2 Satz 1 EStG.

    Beispiel SKR03: Aufladung 90,00 € im Dezember, Rechnung über 30,00 € (25,21 € und 4,79 € Umsatzsteuer) im Januar. Im Dezember stehen 90,00 € auf 4920 Telefon. Im Januar kommen 25,21 € dazu und gehen 30,00 € ab, es bleiben −4,79 €. Dazu kommen 4,79 € Vorsteuer: In der EÜR des neuen Jahres ergibt das zusammen 0,00 €.
