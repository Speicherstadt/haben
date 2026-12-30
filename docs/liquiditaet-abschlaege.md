---
title: "Liquidität: Abschläge und Skonto"
description: >-
  Wann Abschläge aus Zahlungsplänen in der Vorschau stehen und wie der Schalter für Skonto deine
  Verbindlichkeiten verschiebt.
---

# Abschläge aus Zahlungsplänen

Hat ein angenommenes, festgeschriebenes Angebot einen Zahlungsplan, stehen seine Abschläge in der Vorschau, solange sie nicht festgeschrieben sind; festgeschriebene stehen als offene Rechnung bzw. Anforderung.

## Welchen Termin Haben schätzt

Der Plan nennt nur einen Text wie „bei Lieferung“. Haben rechnet so:

- Ein Entwurf der Abschlagsrechnung steht zu seiner Fälligkeit, liegt sie vor heute, heute plus sein Zahlungsziel.
- Die erste Zeile des Plans (die Anzahlung) steht, solange sie ohne Rechnung ist, zur Annahme plus Zahlungsziel des Kunden (ohne [eigenes](rechnungen-zahlung.md#zahlungsziel-vom-kunden) das aus den Firmendaten), frühestens heute plus Zahlungsziel. Ist sie abgerechnet, rückt keine andere Zeile nach.
- Jede weitere Zeile ohne Rechnung steht zum Ende des Leistungszeitraums des Angebots plus Zahlungsziel, ebenfalls frühestens heute plus Zahlungsziel. Nennt das Angebot keinen Leistungszeitraum, fehlen sie, und ein Hinweis oben nennt das Angebot.

Mit [Zahlungsverhalten](liquiditaet-szenarien.md#zahlungsverhalten) steht ein Abschlag am Tag, an dem der Kunde erfahrungsgemäß zahlt, außer bei Lastschrift. Der Posten verlinkt auf das Angebot; die Steuerberatung sieht nur den Text.

## Was nicht in der Vorschau steht

- die letzte Zeile (Rest), die die Schlussrechnung abrechnet,
- ein Entwurf mit Zahlung „bereits bezahlt“,
- ein Angebot, das als Ganzes, mit der Schlussrechnung oder über eine [Auftragsbestätigung](auftragsbestaetigungen.md#rechnungen-zur-auftragsbestätigung) abgerechnet wird,
- ein Angebot in fremder Währung; solange ein Abschlag davon fehlt, nennt es ein Hinweis.

## Skonto

Der Schalter „Verbindlichkeiten zum Skonto-Termin“ oben ist ab Werk aus und steht eingeschaltet in der Adresse (`skonto=true`). Eingeschaltet gilt:

- Ein offener Beleg mit Skonto steht am letzten Tag der höchsten noch laufenden Stufe, um das Skonto gekürzt; die Liste nennt dazu Fälligkeit, Satz und Abzug.
- Stufen und Voraussetzungen sind die der [Überweisungen](belege-ueberweisen.md#skonto).
- Das Skonto mindert die Vorsteuer (§ 17 Abs. 1 Satz 2 UStG); die geschätzte Umsatzsteuer steigt um ihren Anteil, bei Ist- wie bei Sollversteuerung.
- Die Warnung vor dem Mindestbestand in Übersicht und Fristen-Mail rechnet ohne Skonto.
