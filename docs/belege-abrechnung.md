---
title: "Nebenkosten- und Abschlagsabrechnung buchen"
description: >-
  Abrechnung über einen Zeitraum: Haben bucht nur die Differenz. So gehst du mit Steuersätzen, § 13b, Proben und
  alten Buchungen um.
---

# Abrechnung über einen Zeitraum

Nebenkosten-, Betriebskosten- und Abschlagsabrechnungen stellen die Kosten eines Zeitraums den geleisteten Vorauszahlungen gegenüber. Haben bucht davon nur die **Differenz**: ein Guthaben als Gutschrift über den negativen Betrag, eine Nachzahlung als Beleg über den positiven.

Die Vorauszahlungen sind mit ihren eigenen Belegen schon Aufwand, und ein zweites Mal gebucht zählten sie doppelt. Die Abrechnung ist damit eine Rechnung aus mehreren Dokumenten ([§ 31 Abs. 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html), UStAE 14.1 Abs. 1 Satz 1 i. V. m. § 31 Abs. 1 UStDV).

> [!IMPORTANT]
> Die Versionen 0.19.0 und 0.19.1 rechneten manche Abrechnungen falsch. Prüfe gebuchte Abrechnungen; sind sie falsch, [storniere sie und erfasse sie neu](belege-stornieren.md):
>
> - **Mehrere Steuersätze**, mit einer Minus-Position oder ohne Vorauszahlungen: Aufwand und Vorsteuer können falsch aufgeteilt sein. Meldet **Buchen** nach der Neuerfassung, dass wenige Cent nicht verteilt sind, stell die **Beträge** der Positionen auf **Netto**.
> - **§ 13b und innergemeinschaftlicher Erwerb**, wenn der Beleg keinen Saldo nennt: Die Verbindlichkeit muss Kosten minus Zahlungen sein. Ist sie kleiner, etwa 97,01 € statt 115,44 €, sind auch Aufwand und Steuer falsch; ein Guthaben ist dann zu klein gebucht.
> - **Abrechnung ohne ausgewiesene Umsatzsteuer**, etwa von einem ausländischen Lieferanten, aber mit Vorsteuer gebucht: Haben hat die Steuer aus dem Betrag herausgerechnet und weder § 13b noch Erwerb vorgeschlagen. Die Neuerfassung übernimmt das: Wähle dort die Behandlung unter **Umsatzsteuer** und trag die Kosten ohne Abzug ein.
> - **Privatanteil in Prozent**, wenn die Positionen aus der KI-Auslesung kommen und der Beleg danach gespeichert wurde: Die Entnahme kann zu klein sein, bei 1.190,00 € Kosten, 119,00 € Nachzahlung und 20 % etwa 20,98 € statt 23,80 €. Aufwand und Vorsteuer sind dann zu hoch, bei einem Guthaben zu niedrig.

## Was in den Positionen steht

Die Kostenzeilen bleiben stehen. Sie sind die Aufstellung der Kosten des Zeitraums und tragen Kostenart, Steuersatz und Privatanteil; gebucht wird die Differenz, und nur sie steht in der Buchhaltung und in der EÜR.

Trägt die Aufstellung einen Privatanteil, ist die Entnahme der gemeinsame Anteil an der Differenz, je Steuersatz einmal gerundet, und mindert den Aufwand; bei einem Guthaben wird sie negativ.

## Mehrere Steuersätze

Bei mehreren Steuersätzen teilt Haben die Differenz im Verhältnis ihrer Nettokosten. Eine Minus-Position, etwa eine Gutschrift neben den Kosten, mindert dabei die Kosten ihres Satzes. Fehlt der KI-Auslesung ein Satz, teilt Haben nicht auf, und du trägst die Differenz je Steuersatz ein.

Gehen Vorauszahlungen ab und sind die Kosten eines Satzes zusammen im Minus, die eines anderen im Plus, gibt es kein solches Verhältnis:

| Meldung | Was du tust |
| --- | --- |
| Beim Speichern: „Bei einem Steuersatz sind die Kosten zusammen im Minus, bei einem anderen im Plus“ | Netto und Steuersatz der Positionen prüfen; sonst wie unten |
| Nach der Auslesung: „… bei einem Satz sind die Kosten im Minus, bei einem anderen im Plus“ | Je Steuersatz eine Position mit seinem Teil der Differenz anlegen |

- **Beim Speichern:** Steht es so auf dem Beleg, wähle **Mit KI neu auslesen** im Menü **⋯** und mach wie nach der Auslesung weiter.
- **Nach der Auslesung:** Der Beleg trägt nur die Differenz als Gesamt. Bis die Positionen angelegt sind, hält **Buchen** an.

## § 13b und Erwerb

Bei § 13b und innergemeinschaftlichem Erwerb weist die Abrechnung keine Umsatzsteuer aus: Kosten, Zahlungen und Saldo sind netto. Haben bucht die Differenz als Verbindlichkeit und rechnet die Steuer, die du schuldest, darauf ([§ 13b Abs. 5](https://www.gesetze-im-internet.de/ustg_1980/__13b.html), [§ 13a Abs. 1 Nr. 2](https://www.gesetze-im-internet.de/ustg_1980/__13a.html) und [§ 10 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__10.html), UStAE 13b.13 Abs. 1).

**Beispiel:** 9.500,00 € Bauleistung abzüglich 5.000,00 € Abschlag ergeben 4.500,00 € Verbindlichkeit und 855,00 € Steuer zu 19 %. Die 950,00 € auf den Abschlag stehen an dessen eigenem Beleg: Erfasse jede Vorauszahlung mit derselben Steuerbehandlung, sonst fehlt ihre Steuer.

Ergeben die Positionen bei § 13b oder Erwerb erst mit der Steuer die Kosten des Zeitraums, hält **Buchen** an:

- **Keine Umsatzsteuer ausgewiesen:** Trag die Kosten ohne Abzug ein.
- **Ausgewiesen, aber weder § 13b noch Erwerb:** Ändere die Auswahl unter **Umsatzsteuer**.
- **Sonst:** Verlange vom Lieferanten eine berichtigte Rechnung ohne Umsatzsteuer (bei § 13b: [§ 14c Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14c.html), UStAE 13b.14 Abs. 1).

Erkennt die KI-Auslesung § 13b oder Erwerb nicht, kann sie Steuer aus einem Betrag herausrechnen, der keine enthält, und **Buchen** hält nicht an. Zeigt die Abrechnung Vorsteuer, die der Beleg nicht ausweist, wähle die Behandlung selbst und trag die Kosten ohne Abzug ein.

## Proben und Buchung

Geprüft wird zweimal, jede Probe gegen ihre eigene Zahl: die Positionen gegen die **Kosten des Zeitraums**, der Betrag gegen den **Saldo**. Weicht eine ab, hält **Buchen** an und nennt beide Zahlen.

Nennt der Beleg keinen Saldo, entfällt die Probe des Betrags; bei § 13b und Erwerb hält **Buchen** auch dann an, wenn der gespeicherte Betrag nicht die Differenz ist. Der Betrag gehört nie auf die Kostensumme.

Gebucht wird die Differenz auf die Kontierung (Kategorie, eigenes Konto, Kostenstelle) der Positionen.

- **Privatanteil:** Einer an einer Kostenposition, nach Fläche oder als Entnahme, gilt für die Differenz; der Betrag des Belegs bleibt der Saldo, und die Vorsteuer trägt nur der betriebliche Teil ([Entscheidung](adr/abrechnung-privatanteil.md)).
- **Nur eine Kontierung:** Bei mehreren Kontierungen oder verschiedenen Privatanteilen hält Haben an. Die Differenz bucht auf eine Kontierung und einen Anteil, für jede weitere gehört ein eigener Beleg.
- **Rundung:** Rundungscents zählen nicht als verschiedene Anteile, und bei Positionen von wenigen Euro kann Haben nahe Prozentsätze wie 20 % und 21 % nicht auseinanderhalten.
- **Fremdwährung:** Eine Abrechnung in Fremdwährung gibt es nicht.
