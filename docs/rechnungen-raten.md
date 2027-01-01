---
title: "Offene Rechnungen senden und Ratenzahlung"
description: >-
  Dem Kunden alle offenen Rechnungen auf einem Blatt schicken oder Raten für eine Rechnung vereinbaren, mit Folgen für Mahnung und Umsatzsteuer.
---

# Offene Posten und Raten

Hat ein Kunde noch etwas offen, schickst du ihm eine Übersicht oder vereinbarst Raten.

## Offene Rechnungen senden

Fragt ein Kunde, was noch offen ist, schickst du ihm alles auf einem Blatt: Auf der Seite des [Kontakts](kontakte.md) öffnet **Offene Rechnungen senden** die Übersicht mit dem Stand von heute.

Den Knopf gibt es, sobald eine Rechnung des Kunden offen ist, auch vor der Fälligkeit.

Bei einem [Sammelkontakt](rechnungen-fremdsystem-kunden.md#buchung-und-mahnung) entfallen die Übersicht und der Link **Gesendete Übersichten**, weil das Blatt Rechnungen verschiedener Kunden mischen könnte. Nimmst du den Haken bei **Sammelkontakt** heraus, gilt das weiter, solange ein offener Posten einen eigenen Empfänger trägt.

- **Inhalt:** je Rechnung Nummer, Datum, Fälligkeit, Betrag, was schon beglichen ist, und der offene Rest; Überfälliges ist gekennzeichnet.

    Darunter steht die Summe; in Euro entspricht sie den offenen Beträgen der Rechnungsliste. Entwürfe und Ausgebuchtes fehlen, eine nicht verrechnete Korrektur oder Erstattung steht mit Minus darin.
- **Zahlung:** Ist etwas zu überweisen, nennt das Blatt das [Zahlungskonto](rechnungen-zahlungswege.md#zahlungskonto), das auf den Rechnungen steht, bei übernommenen den Standard vom Tag der Übernahme.

    Haben sie verschiedene, steht es bei jeder Rechnung; ebenso, wenn der Kunde in einer Währung nach Abzug der Korrekturen nichts schuldet. Deren Rechnungen nennen dann keines.

    Bei Lastschrift, „Bereits bezahlt“ und einer Rechnung mit abweichendem Zahlungsempfänger sagt ein Hinweis, wie sie gezahlt wird.
- **Fremdwährung:** Beträge in der Währung der Rechnung, je Währung mit eigener Summe.

    Nach einer Teilzahlung rechnet Haben den Rest zum Kurs der Rechnung um, weil die Bank nur den Euro-Betrag bucht. Er kann deshalb von dem abweichen, was der Kunde noch schuldet; Seite und Blatt weisen darauf hin.
- **Aussehen:** Briefbogen aus dem [Markenprofil](beleggestaltung-marken.md#markenprofile) und Sprache des Kontakts. Eigene Vorlagen für Rechnung und Mahnung gelten hier nicht.
- **Herunterladen** speichert das PDF, **Jetzt senden** schickt es mit der Vorlage „Übersicht offener Rechnungen“ an die Adresse, an die auch Mahnungen gehen ([Per E-Mail versenden](rechnungen-versenden.md#per-e-mail-versenden)).

    Unter **Rechnungen mitsenden** wählst du, welche Rechnungen mitgehen, höchstens 50. Kommt nach dem Öffnen eine Zahlung dazu oder beginnt ein neuer Tag, sendet Haben nicht und bittet dich, die Seite neu zu laden.

Die Übersicht ist eine Auskunft: keine Belegnummer, keine Umsatzsteuer, keine Buchung, und die Mahnstufe bleibt, wie sie ist.

Haben speichert das Blatt nicht; wann es an wen ging, steht auf derselben Seite unter **Per E-Mail**. Ist nichts mehr offen, führt am Kontakt **Gesendete Übersichten** dorthin.

## Ratenzahlung

Kann ein Kunde eine offene Rechnung nicht auf einmal zahlen, vereinbarst du Raten: auf der Seite der Rechnung unter **Zahlungen** mit **Ratenzahlung vereinbaren**.

Du gibst die Zahl der Raten oder den Betrag je Rate, den ersten Termin und den Abstand an. Haben rechnet die Raten aus, der Rest steht in der letzten; jeder Termin und jeder Betrag lässt sich ändern.

Fällt ein Termin auf ein Wochenende oder einen Feiertag, gilt wie bei der [Fälligkeit](rechnungen-zahlung.md#fälligkeit) der nächste Werktag. Zusammen ergeben sie den offenen Betrag, es sind 2 bis 60 Raten zu mindestens einem Cent. Eine offene Rechnungskorrektur verrechnest du vorher.

### Was sich dadurch ändert

- **Unverändert bleiben** die Rechnung, ihre Buchung und die Umsatzsteuer. Bei Sollversteuerung entsteht die Steuer schon mit Ablauf des Voranmeldungszeitraums der Leistung ([§ 13 Abs. 1 Nr. 1 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)), auch wenn der Kunde später zahlt.
- **Fällig wird nur die verpasste Rate**, am Tag nach ihrem Termin. Zahlungen füllen die Raten der Reihe nach, egal wie viel auf einmal kommt; Skonto, Ausbuchung und Verrechnung zählen mit. Rechnungsliste, [Mahnwesen](rechnungen-mahnen.md), [offene Posten](auswertungen-offene-posten.md#offene-posten) und [Liquiditätsvorschau](liquiditaet.md) rechnen mit den Raten.

    Die [Übersicht offener Rechnungen](#offene-rechnungen-senden) nennt den Termin der ersten offenen Rate, aber den ganzen offenen Betrag.
- **Schreiben:** Haben legt die Vereinbarung als PDF im Briefbogen ab, in der Sprache der Rechnung. Du findest es unter **Ratenzahlung** und schickst es dort **per E-Mail**.

    Es nennt Rechnung, offenen Betrag, Termine und Bankverbindung, aber keine Zinsen und nicht, was bei Verzug gilt. Willst du das vereinbaren, brauchst du ein eigenes Schreiben.
- **Rest fällig stellen** macht alle späteren Raten heute fällig, ab morgen lassen sie sich mahnen. Von selbst passiert das nie. Ob du es verlangen darfst, hängt von eurer Vereinbarung ab.
- **Aufheben:** Danach gilt wieder die Fälligkeit der Rechnung für alles, was offen ist, und frühere Mahnungen zählen wieder: Dran ist die Stufe nach der höchsten.

    Für andere Termine oder Beträge hebst du auf und vereinbarst neu; das alte Schreiben bleibt gespeichert.

Nicht möglich ist das bei Rechnungen in Fremdwährung, per [Lastschrift](rechnungen-lastschrift.md), mit [abweichendem Zahlungsempfänger](rechnungen-zahlungswege.md#abweichender-zahlungsempfänger) und mit dem Vermerk [Bereits bezahlt](rechnungen-zahlungswege.md#bereits-bezahlt). Ersetzt du eine Rechnung, gilt die Vereinbarung nicht für die neue.
