---
title: "Zeiteinträge abrechnen mit Stundennachweis"
description: >-
  Aus offenen Zeiteinträgen Rechnungsentwürfe machen, auch für mehrere Kunden auf einmal, mit Stundennachweis und Schutz vor doppeltem Abrechnen.
---

# Zeit abrechnen

So werden aus [Zeiteinträgen](leistungen.md) Rechnungen.

## Abrechnen

Bei eingeschaltetem **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung-fragen.md#bereiche-ausblenden) macht **Abrechnen** aus den offenen Einträgen eines Kunden einen Rechnungsentwurf:

1. Wähle **Abrechnen**, dann im Filter der Liste den Kunden (ohne Kunden: [mehrere auf einmal](#mehrere-kunden-auf-einmal)) und, wenn du willst, Zeitraum, Projekt oder Tätigkeit. Der Stand steht dabei fest auf „Offen“.

    Die Liste zeigt dann genau die Einträge, die zur Wahl stehen, jeder mit einem Kästchen.
2. Alle sind angehakt. Nimm heraus, was nicht in diesen Entwurf soll; das Kästchen über der Liste wählt alle ab oder an.

    Ändert sich der Filter, sind wieder alle angehakt.
3. Haben zeigt vorab, wie viele Einträge angehakt sind, wie viele Stunden und welche Summe netto herauskommt, und wie die Positionen aussehen.
4. **Rechnungsentwurf anlegen** öffnet den Entwurf. Prüfe ihn wie jeden Entwurf, ergänze ihn und schreibe ihn fest.

    Die nicht angehakten Einträge bleiben offen.

Was in den Entwurf kommt:

- Die angehakten Einträge des Kunden. Sie müssen **abrechenbar** und noch **offen** sein: Nicht abrechenbare Einträge und solche, die schon auf einer Rechnung stehen, bietet Haben nicht an.

    Wurde einer inzwischen anderweitig abgerechnet, legt Haben nichts an und bittet, die Liste neu zu laden.
- Der [Ansprechpartner](kontakte-ansprechpartner.md#ansprechpartner), den auch eine neue Rechnung an den Kunden vorauswählt, und seine [Lieferanschrift](kontakte-ansprechpartner.md#lieferanschriften) aus der Vorgabe.
- Kopf- und Fußtext aus dem [Standard-Textbaustein für Rechnungen](rechnungen-texte.md#standard-je-belegart), wenn es einen gibt.
- **Je Artikel eine Position** mit Bezeichnung, Beschreibung (in der Sprache der Rechnung), Artikelnummer, Steuersatz sowie Kennzeichen und Arbeitsanteil für § 35a EStG des Artikels. Hat der Kunde einen Rabatt auf den Artikel, steht er als Positionsrabatt dabei.
- Für Einträge ohne Artikel **eine Position je Stundensatz**, „Leistungen“ in Std.
- Jede Position nennt darunter die Projekte mit dem Verweis auf den [Stundennachweis](#stundennachweis) als Anlage; den Text kannst du ändern.

    In die E-Rechnung kommt der Stundennachweis nur mit **Anhänge in die E-Rechnung** ([Anhänge in der E-Rechnung](rechnungen-versenden.md#anhänge-in-der-e-rechnung)).
- **Leistungszeitraum** vom ersten bis zum letzten Arbeitstag der Einträge, Rechnungsdatum heute, ohne Artikel der Steuersatz wie bei einem neuen Entwurf.

    Format (bei einer Leitweg-ID XRechnung), Sprache, [Zahlungsziel](rechnungen-zahlung.md#zahlungsziel-vom-kunden), Skonto und die [Umsatzsteuer](rechnungen-umsatzsteuer.md#umsatzsteuer-vom-kunden) übernimmt Haben vom Kunden, wie im Rechnungseditor; bei § 13b stehen die Positionen dann auf 0 %.
- Fehlt bei einem Eintrag der Stundensatz, legt Haben nichts an: Trage ihn am Eintrag oder im Kontakt ein.

In Haben zeigen der Entwurf und die festgeschriebene Rechnung unter **Enthaltene Leistungen**, aus welchen Einträgen sie entstanden ist.

### Mehrere Kunden auf einmal

Ohne Kunden im Filter zeigt **Abrechnen** je Kunde mit offenen, abrechenbaren Einträgen im Filter eine Zeile mit Anzahl, Stunden und Summe netto; fehlt bei einem Eintrag der Stundensatz, steht das darunter.

Ein archivierter Kontakt oder einer, der kein Kunde mehr ist, steht mit seinen offenen Einträgen in der Liste, lässt sich aber nicht abrechnen. **Vormonat** setzt den Zeitraum auf den Vormonat.

Alle Kunden sind angehakt. **Entwürfe anlegen** macht je angehaktem Kunden einen Entwurf aus seinen Einträgen im Filter, genau wie das Abrechnen dieses einen Kunden. Danach steht jeder Kunde mit einem Link auf seinen Entwurf da.

Geht es bei einem nicht, etwa weil ein Stundensatz fehlt oder die Einträge inzwischen abgerechnet sind, steht er mit dem Grund dabei; die übrigen Entwürfe sind trotzdem angelegt.

Festschreiben und Versenden bleibt je Entwurf ein eigener Schritt.

### Stundennachweis

Beim Festschreiben hängt Haben den Stundennachweis als PDF an die Rechnung (`Stundennachweis-<Rechnungsnummer>.pdf`, auf Englisch `Timesheet-…`). Je Eintrag stehen darin:

- Datum, bei Von/Bis die Uhrzeit daneben (`9:00–10:30`),
- Projekt, Tätigkeit und abrechenbare Dauer; berechnest du weniger als erfasst, ist sie kürzer als die Uhrzeit.

Darunter steht die Summe in Stunden und Minuten und als Menge wie in der Position; bei mehreren Positionen auch die Summe je Position mit Satz und gegebenenfalls Artikel; bei verschiedenen Stundensätzen steht der Satz auch je Eintrag.

Kopf mit Rechnungsnummer, Kunde und Leistungszeitraum, in der Sprache der Rechnung. Logo, Schrift, Farbe und Fußzeile kommen aus der [Beleggestaltung](beleggestaltung.md), Briefpapier und Layout der Rechnung nicht.

Er steht danach unter **Anhänge**, gesperrt wie die Rechnung, und beim Versand wählst du wie bei jedem [Anhang](rechnungen-versenden.md#zusätzliche-anhänge), ob er mitgeht.

Vorher öffnet **Stundennachweis ansehen** unter **Enthaltene Leistungen** im Entwurf denselben Nachweis aus den Einträgen und dem gespeicherten Stand des Entwurfs in einem eigenen Tab.

Statt der Nummer steht im Kopf „Entwurf vom …“ mit dem Rechnungsdatum, über jeder Seite **ENTWURF** wie beim [Entwurf als PDF](rechnungen-entwurf.md#entwurf-als-pdf); gespeichert wird dabei nichts.

Festschreiben geht nicht,

- solange Stunden oder Satz einer Position nicht mehr zu den Einträgen passen, etwa nach einer Änderung im Entwurf (teilen sich mehrere Positionen einen Satz, zählt bei Artikeln auch die Bezeichnung),
- oder wenn schon zehn Anhänge an der Rechnung hängen.

Eine Rechnungskorrektur übernimmt den Nachweis mit den übrigen Anhängen.

### Nicht zweimal abrechnen

- Ein Eintrag auf einer Rechnung ist mit ihr verknüpft; in der Liste steht die Rechnungsnummer als Link. Er lässt sich nicht noch einmal abrechnen.
- Solange die Rechnung ein **Entwurf** ist, lässt sich der Eintrag nicht ändern oder löschen. **Lösche den Entwurf**, dann ist er wieder offen.
- Der Entwurf bleibt beim Kunden der Einträge: Einen anderen Kunden lehnt Haben beim Speichern ab, und festschreiben lässt er sich nur, wenn alle Einträge dem Kunden der Rechnung gehören.

    Für einen anderen Kunden den Entwurf löschen, an den Einträgen den Kunden ändern und neu abrechnen.
- Mit der **festgeschriebenen** Rechnung ist er gesperrt: Dauer, Uhrzeit, Artikel, Satz, Kunde, Tag, Text und die Verknüpfung ändern sich nicht mehr, auch nicht über die API.
- Ein **Storno** der Rechnung macht die Einträge wieder offen und änderbar; sie lassen sich auf eine neue Rechnung abrechnen. Eine **Korrektur** gibt sie nicht frei.
- Schickt eine Zeiterfassung einen schon abgerechneten Eintrag erneut, ändert sich nichts.
