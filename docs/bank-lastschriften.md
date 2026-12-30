---
title: "Überweisungen, Lastschriften und Rücklastschriften"
description: >-
  Zahlungen aus SEPA-Dateien von Haben im Bankabgleich: Sammelgutschrift aufteilen und Rücklastschrift von Hand oder
  automatisch buchen.
---

# Überweisungen und Lastschriften aus Haben

Hier steht, wie der Bankabgleich Zahlungen zu SEPA-Dateien aus Haben zuordnet und was bei einer Rücklastschrift passiert.

## Überweisungen aus Haben

Jede Überweisung einer [SEPA-Datei aus Haben](belege-ueberweisen.md#überweisen-sepa-datei) trägt eine eigene Referenz (`HABEN-…`). Taucht die eines Belegs in der Referenz oder im Verwendungszweck der Abbuchung wieder auf, schlägt Haben den Beleg mit „Überweisung aus Haben (HABEN-…)“ vor, auch wenn der Betrag nach Skonto nicht mehr stimmt oder die Bank den Verwendungszweck kürzt.

Wurde mit Skonto überwiesen, bleibt nach **Zuordnen** der Skontobetrag offen; ihn buchst du mit **Rest … als erhaltenes Skonto** aus, bei einer [Anzahlung](belege-ueberweisen.md#anzahlung-in-der-e-rechnung) erst nach deren Zuordnung. [Lohnzahlungen](lohn-buchung.md#zahlungen-vorbereiten) ordnest du von Hand zu.

## Lastschriften aus Haben

Für Rechnungen mit Zahlungsart [Lastschrift](rechnungen-lastschrift.md#lastschrift) erzeugt Haben [Sammeldateien](rechnungen-lastschrift.md#sammeldatei-für-die-bank). Jede Lastschrift darin trägt eine eigene Referenz (`HABEN-…`).

**Sammelgutschrift.** Die Bank schreibt jeden Sammler als eine Summe gut. Mit Einzelangaben (CAMT.053) zerlegt der Import sie in Einzelumsätze. Bleibt es eine Summe, etwa im CSV-Export der DKB, erkennt Haben sie am Betrag und zeigt **Sammler einer Lastschriftdatei**; **Auf … Rechnungen aufteilen** bucht jede Rechnung als [Aufteilung](bank-zuordnen.md#aufteilen-splitbuchung).

Nennt der Umsatz die Kennung eines Sammlers, im Verwendungszweck, in der Referenz oder in CAMT.053 als `PmtInfId`, kommt nur er in Frage, allein oder mit den übrigen Sammlern seines Einzugstags aus derselben Datei. Ohne Kennung nimmt Haben bei gleichen Summen den ersten passenden; prüfe dann, ob die Bank alle Dateien angenommen hat.

## Rücklastschrift

Gibt die Bank des Kunden eine Lastschrift zurück (etwa mangels Deckung oder nach einem Widerspruch innerhalb von acht Wochen), bucht deine Bank den Betrag zurück, oft mit einem Entgelt. Erkennt Haben die Lastschrift eindeutig, steht rechts **Rücklastschrift** mit Rechnung, Grund und Entgelt; sonst ordnest du von Hand zu.

**Rechnung wieder öffnen** bucht den Betrag als negative Zahlung auf die Rechnung und das Entgelt als Kontoführung und Bankgebühren; beides ist eine Aufteilung. Beispiel 297,50 € auf eine Rechnung zu 19 % mit 3,00 € Entgelt:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1400 Forderungen | 1200 Forderungen | 297,50 | |
| 1200 Bank | 1800 Bank | | 297,50 |
| 4970 Nebenkosten Geldverkehr | 6855 Nebenkosten Geldverkehr | 3,00 | |
| 1200 Bank | 1800 Bank | | 3,00 |

Bei **Ist-Versteuerung** geht die Umsatzsteuer zurück auf „nicht fällig“ (SKR03 1776 an 1766, SKR04 3806 an 3816, hier 47,50 €) und wird mit der erneuten Zahlung wieder fällig; bei Soll bleibt sie. Es gilt das Verfahren des Rechnungsjahres ([Wechsel zwischen Ist und Soll](buchhaltung-versteuerung.md)). Eine tatsächliche Uneinbringlichkeit ist ein Forderungsausfall ([§ 17 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)).

Die Sammelgutschrift davor hebst du erst auf, wenn die Rücklastschrift aufgehoben ist; sonst stünde die Rechnung doppelt offen. Die Rechnung steht danach unter **Lastschriften** zum erneuten Einzug, solange das Mandat gilt. Ob du das Entgelt beim Kunden einforderst, entscheidest du; dafür gibt es die [Mahnung](rechnungen-mahnen.md#mahnen) mit Gebühr.

## Rücklastschrift automatisch zuordnen

Ist am Bankkonto [**Eindeutige Zahlungseingänge und Rücklastschriften automatisch zuordnen**](bank-automatik.md#eindeutige-zahlungseingänge-automatisch-zuordnen) eingeschaltet, bucht Haben eine Rücklastschrift nach dem Abruf oder Import und im stündlichen Lauf ohne Klick, genau wie **Rechnung wieder öffnen**. Dafür muss alles zutreffen:

- Die Bank nennt den Abgang eine Rückgabe: im Buchungstext, mit einem Grund wie `AM04` oder im Verwendungszweck mit „Rücklastschrift“, „Rückbelastung“, „Return“ oder „Reject“ neben der Referenz.

    Ein solches Wort allein im Verwendungszweck reicht nicht, weil auch eigene Erstattungen so heißen. Nennt der Buchungstext eine Überweisung, bucht Haben den Abgang nicht.
- Er nennt genau eine Lastschrift aus Haben, mit ihrer Referenz (`HABEN-…`) oder, steht auch im Verwendungszweck eine Rückgabe, mit „Rechnung“ und der ganzen Nummer, und ist nicht vor ihrem Einzug gebucht.

    - Eine zweite Referenz, etwa aus einem anderen Programm, schließt ihn aus.
    - Die Mandatsreferenz allein reicht nicht, weil jede Lastschrift des Mandats sie trägt.
- Als Gegenkonto steht das Konto des Kunden aus dem Mandat, ein eigenes oder keines da. Eine fremde IBAN kann eine Abbuchung mit nachgeahmtem Text sein. Fehlt die IBAN, erkennt Haben das nicht; sieh dir automatisch zugeordnete Rücklastschriften deshalb an.
- Die Gutschrift der Lastschrift ist der Rechnung schon zugeordnet: als aufgeteilte Sammelgutschrift oder als einzelner Eingang mit der Referenz.

    - Eine Sammelgutschrift teilst du also vorher auf.
    - Hat der Kunde selbst überwiesen oder kann noch ein anderer Eingang die Gutschrift sein, der nicht auf Rechnungen gebucht ist, bucht Haben die Rückgabe nicht.
- Über die Lastschrift hinaus gehen höchstens 20,00 € ab. Bei mehr bucht Haben auch die Rückgabe nicht.
- Kein zweiter offener Abgang auf deinen Bankkonten kann dieselbe Lastschrift meinen, und es besteht kein [Dublettenverdacht](bank-dubletten.md#dubletten).
- Für Währung, externe Quelle, stillgelegtes Konto, schon gemeldeten Zeitraum und aufgehobene Zuordnungen gilt dasselbe wie bei den Zahlungseingängen.

Sonst bucht Haben nichts ohne Klick. Kennzeichen, Änderungsprotokoll und Aufheben sind wie bei den Zahlungseingängen; an angebundene Dienste meldet Haben [`rechnung.zahlung`](webhooks.md).
