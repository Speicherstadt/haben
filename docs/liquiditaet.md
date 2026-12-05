---
title: "Liquiditätsvorschau: Kontostand der nächsten Wochen und Monate"
description: >-
  Erwarteter Kontostand aus offenen Posten, Dauerbelegen, wiederkehrenden Rechnungen, Umsatzsteuer, Vorauszahlungen,
  Darlehensraten und Löhnen samt Lohnsteuer und Beiträgen, mit Tiefpunkt und Sicherheit je Posten.
---

# Liquiditätsvorschau

Die Liquiditätsvorschau (`/auswertungen/liquiditaet`, im Kopf der Auswertungen „Liquidität“) zeigt, wie sich der Kontostand in den nächsten 4 oder 13 Wochen bzw. 6 oder 12 Monaten entwickelt: oben Kontostand heute, Tiefpunkt mit Datum, Stand am Ende und Rücklage, darunter die Kurve je Tag und die Tabelle je Woche (Montag bis Sonntag) bzw. Kalendermonat mit Anfang, Eingängen, Ausgängen, Ende und tiefstem Stand. Der Zeitraum mit dem Tiefpunkt ist hervorgehoben; ein Klick auf einen Zeitraum zeigt seine Posten mit Datum, Sicherheit und Link zur Quelle. Die Vorschau rechnet nur und bucht nichts. Horizont, Schalter und aufgeklappter Zeitraum stehen in der Adresse. Die Steuerberatung sieht die Seite auch; Links auf Seiten, die sie nicht öffnen kann, stehen als Text.

**Start** ist die Summe der Kontostände von Geschäfts-, Steuer- und Zahlungsdienstleisterkonten: der Schlusssaldo des letzten Kontoauszugs oder Abrufs, beim Zahlungsdienstleister die Summe seiner Umsätze. Rücklagekonten stehen nur daneben, private und ausgeschlossene Konten zählen nicht. Ein Hinweis nennt Konten ohne Saldo (etwa Dateien ohne Kontostand), Stände, die älter als drei Tage sind, und noch nicht zugeordnete Umsätze: Deren Rechnung oder Beleg steht sonst noch als offen in der Vorschau.

| Posten | Termin | Sicherheit |
| --- | --- | --- |
| Offene Rechnungen, bei GmbH und UG auch [Anforderungen vor der Leistung](buchhaltung.md#anzahlungen-vor-leistung) und zu erstattende Anzahlungen | Fälligkeit; überfällige am nächsten Werktag, überfällige Eingänge per Schalter ausblendbar | erwartet, überfällige geschätzt |
| Offene Belege mit Zahlung „Bank“ | Fälligkeit, ohne sie das Belegdatum | fest |
| Abgegebene Voranmeldungen | Fälligkeit wie unter [Offene Posten](auswertungen.md#offene-posten) | Zahllast fest, Erstattung erwartet |
| Aktive [Dauerbelege](belege.md#dauerbelege) mit Zahlung „Bank“ | jeder Termin ab dem nächsten, plus Zahlungsziel | erwartet |
| Aktive [wiederkehrende Rechnungen](rechnungen.md#wiederkehrende-rechnungen) | jeder Termin ab dem nächsten, plus Zahlungsziel | erwartet |
| Umsatzsteuer der noch nicht abgegebenen Zeiträume | [Fälligkeit](umsatzsteuer.md#fälligkeit) des Zeitraums | geschätzt |
| Sondervorauszahlung bei Dauerfrist und monatlicher Abgabe | wie unter [Fristen](fristen.md#welche-fristen) | angemeldet fest, sonst geschätzt wie im Vorjahr |
| Vorauszahlungen zu Einkommensteuer, Soli und Kirchensteuer | wie unter [Fristen](fristen.md#welche-fristen) | wie zuletzt gezahlt erwartet, aus der Prognose geschätzt |
| Vorauszahlungen zu Körperschaftsteuer und Soli | 10. März, Juni, September, Dezember (§ 31 Abs. 1 KStG) | wie zuletzt gezahlt erwartet |
| Gewerbesteuer-Vorauszahlung | 15. Februar, Mai, August, November (§ 19 Abs. 1 GewStG) | wie zuletzt gezahlt erwartet |
| Raten der [Darlehen](bank-steuern-darlehen.md#darlehen) | im Rhythmus der letzten Raten | wie zuletzt gezahlt erwartet, nach nur einer Rate geschätzt |
| Auszahlung der [Löhne](lohn.md), je Zahltag eine Summe ohne Namen | Zahltag der Abrechnung, sonst wie bei den letzten Läufen | festgeschrieben fest, Entwurf und aus den Stammdaten gerechnet erwartet, fortgeschrieben geschätzt |
| Lohnsteuer mit Soli und Kirchensteuer, je [Anmeldungszeitraum](lohn.md#anmeldungszeitraum) eine Summe | Frist der Lohnsteuer-Anmeldung | wie die Löhne |
| Beiträge zur Sozialversicherung, je Monat und Einzugsstelle eine Summe | drittletzter Bankarbeitstag des Monats, wie im [SV-Meldeportal](lohn.md#beitragsnachweis) | wie die Löhne |

**Fest** heißt, Betrag und Termin stehen; **erwartet**, der Betrag kommt aus Rechnung, Voranmeldung, Vorlage, Lohnabrechnung, den Stammdaten der Mitarbeiter oder letzter Zahlung, ob und wann er fließt, ist offen; **geschätzt**, Haben hat den Betrag gerechnet. Steuertermine verschieben sich wie unter [Fristen](fristen.md#welche-fristen) auf den nächsten Werktag. Was überfällig ist, steht heute, Forderungen am nächsten Werktag, und trägt den Status „Überfällig“ mit dem eigentlichen Termin („fällig 10.02.2027“).

**Umsatzsteuer:** Für jeden Zeitraum ohne abgegebene Voranmeldung ab dem ersten Buchungsmonat wie bei den [Fristen](fristen.md#welche-fristen), auch einen künftigen, nimmt Haben die Werte, die seine Voranmeldung heute hätte (im letzten Zeitraum des Jahres abzüglich der Sondervorauszahlung); bei Sollversteuerung steckt darin schon die Steuer gestellter Rechnungen für spätere Leistungen. Dazu zählt die Steuer der Posten, die im Zeitraum entsteht: bei Istversteuerung die Umsatzsteuer offener und wiederkehrender Rechnungen am erwarteten Zahlungseingang, bei Sollversteuerung die wiederkehrender Rechnungen im Monat der Leistung (Leistungszeitraum der Vorlage), dazu die Vorsteuer aus Dauerbelegen mit ausgewiesener Steuer oder als Kleinbetragsrechnung am Belegdatum, so wie die Buchung sie abziehen wird: ohne den Privatanteil, bei einem Bescheid über Einfuhrumsatzsteuer der ganze Betrag. Kleinunternehmer haben keine; mit der Vorgabe „Ohne Vorsteuerabzug“ in den Firmendaten fällt die Vorsteuer weg.

**Vorauszahlungen:** Die Beträge aus den Bescheiden kennt Haben nicht. Es schreibt je Steuerart die letzte im Bankabgleich zugeordnete Zahlung fort, die als Steuer für das Jahr der Zahlung erfasst ist und höchstens 400 Tage zurückliegt; Nachzahlungen für frühere Jahre zählen nicht. Ein Termin bis 30 Tage nach dieser Zahlung gilt als bezahlt. Ist weder Einkommensteuer noch Soli oder Kirchensteuer so gezahlt, steht ein Viertel der [Steuerprognose](finanzamt.md#steuerprognose) samt Soli und Kirchensteuer, im Einzelunternehmen, sobald persönliche Angaben hinterlegt sind; mit „Keine Einkommensteuer-Vorauszahlungen festgesetzt“ gar nichts. Im Einzelunternehmen tragen Einkommensteuer, Soli und Kirchensteuer den Vermerk „privat“ (§ 12 Nr. 3 EStG); sie stehen trotzdem in der Vorschau, weil sie meist vom Geschäftskonto gehen.

**Überfällige Steuertermine:** Ein Termin vor heute, der nicht gezahlt ist, bleibt mit seiner Sicherheit in der Vorschau: die angemeldete Sondervorauszahlung, bis eine Zahlung als Sondervorauszahlung zugeordnet ist, und eine Vorauszahlung, deren Termin mehr als 30 Tage nach der letzten Zahlung liegt. Umsatzsteuer nicht abgegebener Zeiträume und offener Voranmeldungen steht ohnehin, bis sie gezahlt ist. Ob gezahlt ist, sieht Haben nur an den Bankumsätzen. Deshalb zählt ein Termin nur, wenn er nach dem ersten Umsatz der Konten im Bestand liegt (dieselben Konten wie beim Start); ohne Bankumsätze zählt keiner. So steht im ersten Jahr mit Haben keine längst gezahlte Rate als offen da, nur weil die Auszüge später beginnen. Ohne frühere Zahlung bleiben Vorauszahlungen aus der Prognose und die nur aus dem Vorjahr geschätzte Sondervorauszahlung nach ihrem Termin weg: Ob sie überhaupt festgesetzt bzw. angemeldet sind, weiß Haben dann nicht. Der Schalter „Überfällige Forderungen einrechnen“ betrifft Steuertermine nicht.

**Darlehen:** Rate und Intervall kennt Haben am Darlehen nicht. Es schreibt fort, was du im Bankabgleich als Tilgung und Zinsen zugeordnet hast; Gebühren nicht. Dabei gilt:

- Tilgung und Zinsen laufen je für sich, weil die Bank sie oft getrennt einzieht; was an einem Tag fällig wird, steht als eine Rate.
- Eine Abbuchung, die nicht zum Tag der übrigen passt, ist eine Sondertilgung und zählt nicht.
- Der Betrag ist je Teil der häufigste der letzten drei Abbuchungen, sonst der mittlere; eine Sondertilgung am Tag einer Rate geht so nicht in die Vorschau ein.
- Der Abstand der letzten Abbuchungen, gerundet auf 1, 3, 6 oder 12 Monate, gibt den Rhythmus, der Tag im Monat, zu dem die letzten drei Abbuchungen passen, den Termin. Bucht die Bank wegen eines Wochenendes oder Feiertags später ab, bleibt der Termin, wo er war; eine bis zu drei Tage frühere Abbuchung gehört zu ihm. Ein Monatsende bleibt Monatsende, künftige Termine an einem Wochenende oder Feiertag stehen am nächsten Werktag.
- Nach nur einer Abbuchung nimmt Haben monatlich an.
- Die Tilgungen enden mit dem Bestand, die letzte Rate heißt „Schlussrate“, Zinsen danach stehen nicht.
- Kam zwei Intervalle und 30 Tage lang keine Tilgung oder keine Zinszahlung, ruht dieser Teil und steht nicht in der Vorschau.
- Eine fällige, nicht zugeordnete Rate bleibt überfällig stehen, wie die Steuertermine nur nach dem ersten Bankumsatz.
- Hat ein Darlehen Bestand, aber noch keine Rate, nennt der Hinweis oben es.
- Legst du die Rate zusätzlich als Dauerbeleg an, zählt sie doppelt; ordne sie im Bankabgleich dem Darlehen zu.

**Löhne:** Unten auf der Seite stellst du unter **Lohn in der Vorschau** ein, ob Löhne zählen: **Automatisch** heißt an, sobald eine Abrechnung in Haben festgeschrieben und nicht storniert ist, **An** oder **Aus** gilt immer. Rechnest du den Lohn extern ab und buchst ihn als Beleg, stell Aus ein, sonst zählt er doppelt. Die Karte steht da, sobald es Mitarbeiter gibt oder der Schalter gesetzt ist; ändern kann ihn nur der Inhaber. Es zählt die Auszahlung an die Beschäftigten (SKR03 1740, SKR04 3720). Dabei gilt:

- Für einen Monat mit Abrechnung zählt ihr Betrag. Ohne Abrechnung rechnet Haben den Monat aus den Stammdaten; geht das nicht, etwa weil die Werte des neuen Jahres noch fehlen, schreibt es die letzte Abrechnung mit dem Monatsgehalt fort.
- Der Zahltag ist der des Lohnlaufs im Monat, ohne Lauf der nach dem Muster der letzten: derselbe Abstand zum Monat wie im letzten Lauf und der Tag, zu dem die meisten der letzten drei Läufe passen. Ein Lauf am Werktag vor einem Wochenende passt auch zu den freien Tagen danach, im nächsten Monat mit einem Monat mehr Abstand (Lohn zum 1. am 30.10., weil der 01.11. ein Sonntag ist), einer am letzten Werktag auch zum Monatsende; bei Gleichstand gilt das Monatsende, sonst der Tag des letzten Laufs. Fällt der Zahltag auf ein Wochenende oder einen Feiertag, gilt der Werktag davor. Ohne einen Lauf kennt Haben keinen Zahltag und zeigt nichts.
- Was schon bezahlt ist, sieht Haben am Saldo der Lohnverbindlichkeit: Er gehört den jüngsten gebuchten Abrechnungen. Liegt ihr Zahltag vor heute, steht der offene Teil überfällig, wie die Steuertermine nur nach dem ersten Bankumsatz. Was der Saldo darüber hinaus offen hat, etwa aus der Eröffnung, steht als „Löhne aus früheren Zeiträumen“ heute. Ist das Konto überzahlt, steht nichts.
- Ein Monat ohne Abrechnung, dessen Zahltag vorbei ist, fällt weg.
- Ein Eintritt oder Austritt im Lauf eines Monats und ein Monat, den Haben weder rechnen noch fortschreiben kann, stehen als Hinweis oben statt als Posten.
- Sonderzahlungen zählen erst, wenn sie abgerechnet sind. Gab es im selben Monat des Vorjahres eine (mehr als das Monatsgehalt), nennt ein Hinweis oben den Monat.
- Der Posten verlinkt in den Monat der Abrechnungen unter [Lohn](lohn.md); die Steuerberatung sieht nur den Text.

**Lohnsteuer und Beiträge** folgen demselben Schalter und denselben Beträgen wie die Löhne, mit eigenen Terminen:

- Lohnsteuer, Soli und Kirchensteuer gehören nach dem Zahltag in den Anmeldungszeitraum, den die Lohnsteuer-Anmeldung für das Jahr des Zahltags nimmt, und sind zu ihrer Frist fällig; der Dezember mit Zahltag im Januar zählt also zum Januar. Die Pauschsteuer im Minijob steht nicht hier.
- Die Beiträge stehen je Monat der Beschäftigung und Einzugsstelle, etwa „Sozialversicherung Dezember 2026 an Techniker Krankenkasse“, am drittletzten Bankarbeitstag dieses Monats, oft vor dem Zahltag. Den Sitz der Kasse kennt Haben nicht; es zählt die Feiertage aller Länder und nimmt so den frühesten Termin. Beim Minijob gehen Beiträge, Umlagen und Pauschsteuer zusammen an die Minijob-Zentrale. Ein Gesellschafter-Geschäftsführer ohne Sozialversicherung hat keine Beiträge.
- Bezahlt ist, was der Saldo der Konten sagt (Lohnsteuer SKR03 1741, SKR04 3730; Beiträge 1742 bzw. 3740), wie bei den Löhnen. Was darüber hinaus offen ist, steht als „Lohnsteuer aus früheren Zeiträumen“ bzw. „Beiträge aus früheren Zeiträumen“ heute.
- Liegt der Termin vor heute, steht nur der offene Teil gebuchter Abrechnungen, überfällig und nur nach dem ersten Bankumsatz, wie bei den Löhnen; sonst fällt er weg.
- Der Posten verlinkt in die Lohnsteuer-Anmeldung des Zeitraums bzw. den Monat im SV-Meldeportal; die Steuerberatung sieht nur den Text.

**Mindestbestand:** Unten auf der Seite trägst du ein, wie viel mindestens auf den Konten bleiben soll; leer heißt keine Warnung, 0 € warnt vor einem Minus. Die Kurve zeigt ihn als gestrichelte Linie. Fällt der erwartete Stand am Ende eines Tages darunter, nennt ein Hinweis über den Kennzahlen den ersten solchen Tag mit Stand und Fehlbetrag, im gewählten Horizont. Die Meldung nach dem Speichern nennt diesen Tag ebenfalls oder sagt, dass der Stand darüber bleibt. Unabhängig davon prüft Haben die nächsten 13 Wochen mit überfälligen Forderungen, wie die Seite ohne Auswahl: Liegt der Stand dort an einem Tag darunter, steht unter **Zu erledigen** in der [Übersicht](einrichtung.md#die-übersicht) „Kontostand unterschreitet Mindestbestand am …“ mit Stand und Fehlbetrag, und jede [Fristen-Mail](fristen.md#erinnerungen-per-e-mail) nennt es. Kennt Haben für kein Geschäfts-, Steuer- oder Zahlungsdienstleisterkonto einen Kontostand (beim Zahlungsdienstleister: noch keine Umsätze), warnt der Mindestbestand nirgends, weil die Vorschau dann bei 0 € beginnt; der Hinweis oben nennt die Konten ohne Saldo. Die Steuerberatung sieht Linie und Hinweis, ändern kann den Mindestbestand nur der Inhaber.

Ein KI-Assistent liest dieselbe Vorschau samt Warnung über das Werkzeug `liquiditaet` ([KI-Assistenten](ki-assistenten.md#werkzeuge)).

Grenzen:

- Beiträge zur Berufsgenossenschaft, Erstattungen aus U1 und U2, Privatentnahmen, Zahlungspläne aus Angeboten und das Zahlungsverhalten je Kunde fehlen noch.
- Gewerbesteuer ohne frühere Zahlung fehlt bei jeder Rechtsform, Körperschaftsteuer ohne frühere Zahlung bei GmbH und UG; für sie gibt es keine Prognose des laufenden Jahres.
- Eine Steuerzahlung, die noch nicht im Bankabgleich zugeordnet ist, lässt ihren Termin überfällig erscheinen, ebenso Löhne, Lohnsteuer und Beiträge, solange ihre Zahlung nicht im Saldo des Kontos steht.
- Bei Sollversteuerung steht die Steuer einer Anforderung im Zeitraum der Leistung, nicht im Monat des Zahlungseingangs, in dem sie schon entsteht (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG); die Summe stimmt, nur der Monat kann abweichen.
- Ein Beleg aus einem Dauerbeleg, der noch „Zu prüfen“ ist, fehlt, bis er gebucht ist.
- Bei einer wiederkehrenden Rechnung im Modus „Entwurf“ fehlt der angelegte Entwurf, bis er festgeschrieben ist; sein Termin zählt schon nicht mehr als wiederkehrend.
