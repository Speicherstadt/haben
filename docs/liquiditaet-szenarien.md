---
title: "Zahlungsverhalten und Szenarien"
description: >-
  Wann Kunden erfahrungsgemäß zahlen und was passiert, wenn sie später zahlen oder ein Planposten entfällt.
---

# Zahlungsverhalten und Szenarien

Die Vorschau kann berücksichtigen, wie pünktlich Kunden zahlen, und du kannst durchspielen, was bei Verspätungen passiert.

## Zahlungsverhalten

Der Schalter „Zahlungsverhalten einrechnen“ unten auf der Seite ist ab Werk an; ändern darf ihn die Inhaberin oder der Inhaber.

Haben nimmt je Kunde den Median der Tage über Fälligkeit aus den Rechnungen, die er in den letzten 12 Monaten ganz bezahlt hat (Rechnung wie unter [Auswertungen › Kunden](auswertungen-kunden.md#kunden)), ab drei Rechnungen.

Offene Rechnungen und kommende Termine wiederkehrender Rechnungen stehen dann an Fälligkeit plus Median. Ein negativer Median (Skonto) rückt den Termin nach vorn, aber nicht vor heute; überfällige stehen frühestens am nächsten Werktag.

Die Liste nennt beide Termine: „fällig 27.02.2026, Kunde zahlt im Schnitt 12 Tage später“.

- Lastschriften, [vereinbarte Raten](rechnungen-raten.md#ratenzahlung), Erstattungen und Kunden mit weniger als drei bezahlten Rechnungen bleiben bei der Fälligkeit.
- Bei Istversteuerung wandert die Umsatzsteuer einer Forderung mit dem Termin; bei Sollversteuerung bleibt sie.
- Ist der Schalter aus, rechnet die Vorschau wie zuvor mit der Fälligkeit.

## Szenario: Kunde zahlt später

Unter **Szenario: Kunde zahlt später** wählst du über der Kurve einen Kunden oder alle und dazu die Tage, 1 bis 365 (Vorschlag 14, 30 oder 60).

Die Tage kommen auf den Termin der Vorschau obendrauf, auch auf den erwarteten Zahltag aus dem Zahlungsverhalten; fällt der neue Termin auf ein Wochenende oder einen Feiertag, gilt der nächste Werktag.

Verschoben werden offene und wiederkehrende Rechnungen und Abschläge, Lastschriften nicht. Bei Istversteuerung wandert die Umsatzsteuer mit, bei Sollversteuerung bleibt sie, außer bei Abschlägen: Dort wandert sie höchstens bis zum Ende der Leistung.

### Was die Ansicht zeigt

Die Kurve zeigt beide Verläufe, Tiefpunkt und Stand am Ende stehen ohne und mit Szenario untereinander, die Tabelle zeigt den Verlauf im Szenario.

Rutscht ein Eingang über das Ende des Horizonts hinaus, steht die Summe über der Kurve. Der Stand am Ende sinkt um weniger, wenn mit dem Eingang auch Umsatzsteuer hinter das Ende rutscht.

Haben speichert das Szenario nicht: Es steht in der Adresse, ein Link öffnet dieselbe Ansicht. Die Warnung vor dem [Mindestbestand](liquiditaet-mindestbestand.md) in der Übersicht und der Fristen-Mail rechnet immer ohne Szenario.

## Szenario ohne Planposten

Unter **Szenario: ohne Planposten** lässt du über der Kurve einen [Planposten](liquiditaet-planposten.md) weg oder alle: „Was, wenn ich den Laptop nicht kaufe?“ Die Auswahl steht da, sobald ein Planposten im gewählten Horizont einen Termin hat.

Sie lässt sich mit „Kunde zahlt später“ verbinden, zeigt beide Verläufe ebenso und steht auch nur in der Adresse; der Planposten bleibt eingetragen.
