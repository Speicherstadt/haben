---
title: "Umsatzsteuer zahlen und im Bankabgleich zuordnen"
description: >-
  Zahllast und Erstattung als offene Posten, Fälligkeit, schon außerhalb von Haben bezahlt und Zuordnen im
  Bankabgleich mit Säumniszuschlag.
---

# Zahlung an das Finanzamt

Jede abgegebene Voranmeldung, gesendet oder vermerkt, ist ein offener Posten über ihre Zahllast (Kz 83): eine Lastschrift bzw. bei einem Überschuss eine Erstattung, für [bereits außerhalb von Haben bezahlte Anmeldungen](#schon-außerhalb-von-haben-bezahlt) erst bei einer Zahlung mit Bezug.

Der Bereich **Zahlung an das Finanzamt** zeigt Betrag, Fälligkeit, die zugeordneten Zahlungen und was offen ist. Offene Posten stehen außerdem unter [Auswertungen](auswertungen-offene-posten.md) in **Umsatzsteuer gegenüber dem Finanzamt** und in der Übersicht; eine überfällige Zahllast erscheint dort als Aufgabe.

| Fall | Posten | Fällig |
| --- | --- | --- |
| Zahllast (Kz 83 positiv) | Ausgang über Kz 83 | am 10. nach Ablauf des Zeitraums (§ 18 Abs. 1 Satz 4 UStG), mit [Dauerfristverlängerung](umsatzsteuer-dauerfrist.md#dauerfristverlängerung) einen Monat später (§ 46 UStDV), am nächsten Werktag; nicht vor dem Tag der Abgabe, denn vorher tritt keine Säumnis ein (§ 240 Abs. 1 Satz 3 AO) |
| Überschuss (Kz 83 negativ) | Eingang über den Betrag | Die Erstattung kommt erst mit der Zustimmung des Finanzamts (§ 168 Satz 2 AO); angezeigt wird der früheste Tag wie oben |
| Berichtigte Anmeldung | eigener Posten über die Differenz zur berichtigten | wie oben, frühestens am Tag der Berichtigung |
| Letzter Zeitraum des Jahres mit Sondervorauszahlung | Kz 83 nach Abzug von Kz 39, oft ein Überschuss | mit Dauerfristverlängerung am 10. Februar |

Die Sondervorauszahlung selbst ist kein Posten der Voranmeldung (siehe [Buchen](umsatzsteuer-dauerfrist.md#buchen)).

Bei mehreren [Betrieben](buchhaltung-betriebe-steuer.md#umsatzsteuer-je-betrieb) teilt Haben die Zahlungen für die Anlage EÜR auf die Betriebe; eine Zahlung ohne Bezug nur, wenn sie den Posten genau trifft.

## Schon außerhalb von Haben bezahlt

Setze beim Vermerken den Haken **Schon außerhalb von Haben bezahlt**, wenn du die Zahllast schon bezahlt oder die Erstattung erhalten hast und die Zahlung nicht mehr im Bankabgleich zuordnest.

Das gilt beim Wechsel unter dem Jahr ohne Journal ebenso wie beim [Umzug mit Journal](belegimport.md#zahlungen-journal-und-eür).

Die Voranmeldung zählt weiter zum [Vorauszahlungssoll](jahreserklaerung-umsatzsteuer.md#umsatzsteuererklärung). Die Aufgabe „nicht bezahlt“ entfällt und die Anmeldung bleibt auch zum 31.12. aus den [offenen Posten](auswertungen-offene-posten.md#offene-posten). Ordnest du später eine Zahlung mit Bezug zu, zählt der verbleibende Betrag wieder als offen.

Prüfe jede Voranmeldung einzeln. Wird etwa die Zahllast für Dezember erst nach dem [Stichtag](umzug-offene-posten.md#stichtag) abgebucht, lass den Haken frei und ordne die Zahlung im Bankabgleich zu.

Haben schreibt den Haken mit dem Vermerk fest. Er gehört zum Siegel und ist bei einer Berichtigung vorbelegt. Vermerkst du die Berichtigung ohne Haken oder sendest du sie über ERiC, wird die Differenz ein offener Posten.

## Zuordnen im Bankabgleich

Bei einer Lastschrift oder Erstattung des Finanzamts schlägt der Bankabgleich die passende Voranmeldung vor ([Voranmeldung: Zahllast und Erstattung](bank-vorschlaege.md#voranmeldung-zahllast-und-erstattung)); sonst wählst du sie in der Auswahl; steht ein anderer Vorschlag da, öffnet sie **Rechnung oder Beleg wählen** am Pfeil neben dem Hauptknopf.

Mehr als offen ist, lässt sich nicht zuordnen, und nur in der Richtung des Postens.

- **Teilzahlung:** Der Rest bleibt offen, bis die nächste Zahlung kommt.
- **Säumniszuschlag:** Zieht das Finanzamt nach der Fälligkeit mehr ein, schlägt Haben nur die Zahllast vor.

    Der Zuschlag (§ 240 AO, 1 % je angefangenem Monat, nicht bei Zahlung in der Schonfrist von drei Tagen) ist keine Umsatzsteuer, sondern Betriebsausgabe; den Rest ordnest du als [Steuerzahlung](bank-steuern-darlehen.md) zu.
- **Berichtigung nach unten:** Ist die erste Zahllast noch nicht bezahlt, verrechnet Haben die Minderung damit; war sie schon bezahlt, ist die Minderung eine Erstattung.
- **Zahlung ohne Bezug** („Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ ohne Voranmeldung) gleicht einen Posten nur aus, wenn sie ihn genau trifft; sonst Zuordnung aufheben und der Voranmeldung zuordnen.
- **Zurückgegebene Lastschrift:** Ordne den Eingang als „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ ohne Voranmeldung zu, bei einer aufgeteilten Lastschrift mit denselben Teilbeträgen. Dann ist der Posten wieder offen.
- **Aufheben** einer Zuordnung öffnet den Posten wieder.
