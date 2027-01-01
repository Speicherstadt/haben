---
title: "Liquidität: Darlehen, Löhne und Beiträge"
description: >-
  Wie Darlehensraten, Löhne, Lohnsteuer und Sozialversicherung in die Liquiditätsvorschau kommen und was du
  dabei beachtest.
---

# Darlehen und Löhne

## Darlehen

Rate und Intervall kennt Haben am Darlehen nicht. Dabei gilt:

- Haben schreibt Tilgung und Zinsen im Rhythmus fort, den du im Bankabgleich zugeordnet hast; die Tilgungen enden mit dem Bestand.
- Sondertilgungen und Gebühren zählen nicht.
- Legst du die Rate zusätzlich als Dauerbeleg an, zählt sie doppelt; ordne sie im Bankabgleich dem Darlehen zu.

## Löhne in der Vorschau einschalten

Unten auf der Seite stellst du unter **Lohn in der Vorschau** ein, ob Löhne zählen: **Automatisch** heißt an, sobald eine Abrechnung in Haben festgeschrieben ist, **An** oder **Aus** gilt immer.

Rechnest du den Lohn extern ab und buchst ihn als Beleg, stell **Aus** ein, sonst zählt er doppelt; ändern kann den Schalter nur der Inhaber.

## Auszahlung der Löhne

Es zählt die Auszahlung an die Beschäftigten (SKR03 1740, SKR04 3720).

- **Geschäftsführer und Minijobs:** Es zählt der Betrag der Abrechnung. Fehlt sie, rechnet Haben aus den Stammdaten. Geht das nicht, etwa weil die Werte des neuen Jahres noch fehlen, schreibt Haben die letzte passende Abrechnung mit dem Monatsgehalt fort.
- **Sozialversicherungspflichtig Beschäftigte:** Es zählen nur frühere Festschreibungen. Haben schreibt diese Beträge nicht fort.
- **Zahltag:** der des Lohnlaufs im Monat, sonst der nach dem Muster der letzten drei Läufe, an einem Wochenende oder Feiertag der Werktag davor. Ohne einen Lauf kennt Haben keinen Zahltag und zeigt nichts.
- **Schon Bezahltes** sieht Haben am Saldo der Lohnverbindlichkeit. Ist ein Zahltag vorbei, steht der offene Teil überfällig (nur nach dem ersten Bankumsatz).

    Älteres Offenes, etwa aus der Eröffnung, steht als „Löhne aus früheren Zeiträumen“ heute.
- Ein Monat ohne Abrechnung, dessen Zahltag vorbei ist, fällt weg.
- Ein Eintritt oder Austritt im Lauf eines Monats und ein Monat, den Haben weder rechnen noch fortschreiben kann, stehen als Hinweis oben statt als Posten.
- Sonderzahlungen zählen erst, wenn sie abgerechnet sind. Gab es im selben Monat des Vorjahres eine (mehr Barlohn als das Monatsgehalt; der Sachbezug Dienstwagen zählt nicht mit), nennt ein Hinweis oben den Monat.
- Der Posten verlinkt in den Monat der Abrechnungen unter [Lohn](lohn.md); die Steuerberatung sieht nur den Text.

## Lohnsteuer und Beiträge

Lohnsteuer und Beiträge folgen demselben Schalter und denselben Beträgen wie die Löhne, mit eigenen Terminen.

- **Lohnsteuer, Soli und Kirchensteuer** gehören nach dem Zahltag in den Anmeldungszeitraum, den die Lohnsteuer-Anmeldung für das Jahr des Zahltags nimmt, und sind zu ihrer Frist fällig; der Dezember mit Zahltag im Januar zählt also zum Januar.

    Die Pauschsteuer im Minijob steht nicht hier.
- **Beiträge** stehen je Monat der Beschäftigung und Einzugsstelle am drittletzten Bankarbeitstag dieses Monats, oft vor dem Zahltag; Haben nimmt dafür die Feiertage aller Länder.

    Beim Minijob gehen Beiträge, Umlagen und Pauschsteuer zusammen an die Minijob-Zentrale. Ein Gesellschafter-Geschäftsführer ohne Sozialversicherung hat keine Beiträge.
- **Bezahlt** ist, was der Saldo der Konten sagt (Lohnsteuer SKR03 1741, SKR04 3730; Beiträge 1742 bzw. 3740), wie bei den Löhnen. Was darüber hinaus offen ist, steht als „Lohnsteuer aus früheren Zeiträumen“ bzw. „Beiträge aus früheren Zeiträumen“ heute.
- **Termin vor heute:** Dann steht nur der offene Teil gebuchter Abrechnungen, überfällig und nur nach dem ersten Bankumsatz, wie bei den Löhnen; sonst fällt er weg.
- Der Posten verlinkt in die Lohnsteuer-Anmeldung des Zeitraums bzw. den Monat im SV-Meldeportal; die Steuerberatung sieht nur den Text.
