---
title: "Umzug bei GmbH und UG: Abschluss und Eröffnung"
description: >-
  Was bei GmbH und UG zu den offenen Posten dazukommt: Abschluss zum Vergleich und Eröffnungsbuchung aus dem
  DATEV-Buchungsstapel.
---

# GmbH und UG

Für eine GmbH oder UG läuft der Umzug genauso. Weil sie bilanziert, kommen zu den offenen Posten die übrigen Bestände zum Stichtag dazu. Liegt der DATEV-Stapel des Vorjahres im Archiv, schlägt Haben die ganze [Eröffnung aus dem Stapel](#eröffnung-aus-dem-datev-stapel-gmbh-und-ug) vor.

Ohne Stapel erfasst du Bank, Stammkapital, Gewinnvortrag und Gesellschafter-Verrechnungskonto als [Eröffnungsbuchung](gmbh-abschluss-eroeffnung.md#saldenvortrag-und-eröffnung-gmbh-und-ug) von Hand gegen 9000, Anlagen über das [Anlagenverzeichnis](anlagen.md); die Werte stehen in der Schlussbilanz des Vorjahres. Den ganzen Ablauf zeigt [GmbH und UG](gmbh.md).

## Abschluss aus dem DATEV-Stapel (GmbH und UG)

Unter **DATEV-Buchungen** rechnet Haben aus dem Stapel eines Jahres Bilanz, GuV, Körperschaft- und Gewerbesteuer wie den [Jahresabschluss](gmbh-abschluss-bilanz.md#jahresabschluss-gmbh-und-ug) aus dem eigenen Journal. So vergleichst du ein altes Jahr mit dem Abschluss der Steuerberatung. Gebucht wird nichts.

- **Steuer:**
  - Auf einem Automatikkonto und mit Steuerschlüssel ist der Betrag brutto und wird auf Erlös-/Aufwandskonto und Umsatz-/Vorsteuer aufgeteilt (19 % oder 7 %: SKR03 1776, 1771, 1576, 1571; SKR04 3806, 3801, 1406, 1401).
  - Bei § 13b und innergemeinschaftlichem Erwerb bleibt der Betrag netto; Vorsteuer und Umsatzsteuer kommen in gleicher Höhe dazu (§ 13b mit 19 %: SKR03 1577 und 1787, SKR04 1407 und 3837).
  - Drei- und vierstellige Schlüssel gelten wie zweistellige (401 wie 9, 5401 als Minderung); Schlüssel 40 hebt die Automatik auf. Gegenüber einem Personenkonto gilt der Schlüssel dem Sachkonto, sonst dem Konto ohne „KU“ (bei beiden dem Erfolgskonto).

      Nicht nachgerechnete Fälle (etwa unbekannte oder nicht abziehbare Schlüssel, Sätze außer 7 und 19 %, § 13a, Dreiecksgeschäfte) bleiben wie gebucht und stehen als Hinweis über der Bilanz.
- **Personenkonten:** Jeder Debitor (erste Ziffer 1–6) und Kreditor (7–9) wird einzeln saldiert und nach seinem Saldo ausgewiesen ([§ 246 Abs. 2 Satz 1 HGB](https://www.gesetze-im-internet.de/hgb/__246.html)): Debitoren mit Sollsaldo auf Forderungen (SKR03 1400, SKR04 1200) und mit Habensaldo auf sonstigen Verbindlichkeiten (SKR03 1700, SKR04 3500).

    Kreditoren stehen mit Habensaldo auf Verbindlichkeiten (SKR03 1600, SKR04 3300) und mit Sollsaldo auf sonstigen Vermögensgegenständen (SKR03 1500, SKR04 1300).
- **Bestände zum Jahresbeginn:** aus den Saldenvortragskonten 9000 bis 9009 des Stapels (Hinweis nur, wenn sie zusammen nicht null ergeben), sonst aus den Stapeln der Vorjahre samt Saldierung der Personenkonten. Fehlt beides, ist die Bilanz unvollständig; GuV und Steuern stimmen trotzdem.
- **Kontenrahmen:** der aus den Firmendaten. Nennt ein Stapel einen anderen, meldet Haben einen Fehler.

Hebesatz und Verlustvorträge trägst du unter **Buchhaltung › Jahresabschluss** für das Jahr ein.

## Eröffnung aus dem DATEV-Stapel (GmbH und UG)

Für das erste Jahr in Haben schlägt Haben die Eröffnungsbuchung aus der Schlussbilanz des letzten archivierten Stapeljahres vor: alle Bestandskonten mit Saldo gegen 9000 am 1. Januar, das Ergebnis als Gewinn- bzw. Verlustvortrag (SKR03 0860/0868, SKR04 2970/2978). Die Eröffnungsbilanz stimmt damit mit der Schlussbilanz des Vorjahres überein ([§ 252 Abs. 1 Nr. 1 HGB](https://www.gesetze-im-internet.de/hgb/__252.html)).

1. **Buchungen › Buchung erfassen** öffnen und **Eröffnungsbuchung** wählen; der Vorschlag steht unter dem Formular.
2. Die Zeilen prüfen und die Bilanzsumme mit der Bilanz der Steuerberatung vergleichen.
3. **Eröffnung buchen** und im Dialog **Buchen**. Die Zeilen lassen sich nicht bearbeiten; korrigiere danach mit einer Umbuchung.

Statt des Knopfs steht der Grund da, wenn

- das Jahr nach dem Stapel noch nicht begonnen hat,
- ein Stapel einen anderen Kontenrahmen hat als die Firmendaten,
- die Schlussbilanz nicht aufgeht (Konto ohne Posten in der Bilanz, Saldenvortragskonten 9000 bis 9009 zusammen nicht null, Aktiva ungleich Passiva),
- es vor dem 1. Januar schon Buchungen in Haben gibt oder schon eine Eröffnung gebucht ist (zuerst stornieren; eine stornierte [Buchung mit vertipptem Jahr](umsatzsteuer-abgeben.md#buchung-mit-vertipptem-jahr) zählt nicht),
- offene Posten oder Anlagen erst nach dem Eröffnungsjahr gegen 9000 übernommen wurden,
- die Kasse in der Schlussbilanz im Minus steht.

Hat sich seit dem Anzeigen etwas geändert, lehnt Haben ab; lade die Seite neu. Bringt der Stapel keine Eröffnungsbuchungen mit und gibt es keinen davor, bucht Haben mit Hinweis (Gründungsjahr); sonst lege zuerst den Stapel des Vorjahres ins Archiv.

| Bereich | Wie Haben die Eröffnung berücksichtigt |
| --- | --- |
| Offene Posten | Schon übernommene Posten rechnet der Vorschlag heraus. Ein später übernommener Posten mit Datum davor bekommt Rechnung bzw. Beleg für den Bankabgleich, aber keine zweite Buchung gegen 9000 |
| Anlagen | Ebenso; die Anlage verweist dann auf die Eröffnung |
| Umsatzsteuer | Die Steuerkonten werden mit ihrem Saldo vorgetragen und zählen nicht in der Voranmeldung, denn sie gehören zu Zeiträumen des Vorjahres ([§ 18 Abs. 1](https://www.gesetze-im-internet.de/ustg_1980/__18.html), [§ 16 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__16.html)). Die Zahllast für Dezember ordnest du im Bankabgleich als **Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)** zu (SKR03 1780, SKR04 3820) |
| Kasse | Der Kassenbestand wird Anfangsbestand im [Kassenbuch](kasse.md), ohne eigene Zeile |

Stornieren lässt sich die Eröffnung wie jede manuelle Buchung, solange nichts ohne eigene Buchung auf ihr aufbaut (später übernommene Posten, Anlagen, ein Kassenbuch, das sonst negativ würde); sonst korrigierst du mit einer Umbuchung.
