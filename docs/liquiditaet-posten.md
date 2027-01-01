---
title: "Liquidität: was die Vorschau einrechnet"
description: >-
  Jeder Posten der Liquiditätsvorschau mit Termin und Sicherheit, von offenen Rechnungen bis zum Rest des
  Plans.
---

# Was die Vorschau einrechnet

| Posten | Termin | Sicherheit |
| --- | --- | --- |
| Offene Rechnungen, bei GmbH und UG auch [Anforderungen vor der Leistung](buchhaltung-anzahlungen.md) und zu erstattende Anzahlungen | Fälligkeit, mit [Zahlungsverhalten](liquiditaet-szenarien.md#zahlungsverhalten) der Tag, an dem der Kunde erfahrungsgemäß zahlt; überfällige frühestens am nächsten Werktag, überfällige Eingänge per Schalter ausblendbar | erwartet, überfällige geschätzt |
| Offene Belege mit Zahlung „Bank“ | Fälligkeit, ohne sie das Belegdatum; mit dem Schalter [Skonto](liquiditaet-abschlaege.md#skonto) der letzte Tag der Skontofrist | fest |
| Abschläge aus dem [Zahlungsplan](angebote-positionen.md#zahlungsplan) angenommener Angebote, noch nicht festgeschrieben | siehe [Abschläge](liquiditaet-abschlaege.md#abschläge-aus-zahlungsplänen) | Entwurf erwartet, ohne Rechnung geschätzt |
| Abgegebene Voranmeldungen | Fälligkeit wie unter [Offene Posten](auswertungen-offene-posten.md#offene-posten) | Zahllast fest, Erstattung erwartet |
| Aktive [Dauerbelege](belege-dauerbelege.md) mit Zahlung „Bank“ | jeder Termin ab dem nächsten, plus Zahlungsziel | erwartet |
| Aktive [wiederkehrende Rechnungen](rechnungen-wiederkehrend.md#wiederkehrende-rechnungen) | jeder Termin ab dem nächsten, plus Zahlungsziel, mit [Zahlungsverhalten](liquiditaet-szenarien.md#zahlungsverhalten) der erwartete Zahltag | erwartet |
| Umsatzsteuer der noch nicht abgegebenen Zeiträume | [Fälligkeit](umsatzsteuer-abgeben.md#fälligkeit) des Zeitraums | geschätzt |
| Sondervorauszahlung bei Dauerfrist und monatlicher Abgabe | Termin wie unter [Fristen](fristen.md#welche-fristen), auch vor der eingestellten [ersten Voranmeldung aus Haben](fristen.md#beginn-nach-einem-umzug) | angemeldet fest, sonst geschätzt wie im Vorjahr |
| Vorauszahlungen zu Einkommensteuer, Soli und Kirchensteuer | wie unter [Fristen](fristen.md#welche-fristen) | wie zuletzt gezahlt erwartet |
| Vorauszahlungen zu Körperschaftsteuer und Soli | 10. März, Juni, September, Dezember (§ 31 Abs. 1 KStG) | wie zuletzt gezahlt erwartet |
| Gewerbesteuer-Vorauszahlung | 15. Februar, Mai, August, November (§ 19 Abs. 1 GewStG) | wie zuletzt gezahlt erwartet |
| Nachzahlung oder Erstattung der beiden Vorjahre: Umsatzsteuer, bei GmbH und UG auch Körperschaftsteuer mit Soli und Gewerbesteuer | siehe [Nachzahlung](liquiditaet-nachzahlung.md#nachzahlung-der-vorjahre) | Umsatzsteuer nach der Abgabe fest, Erstattung erwartet; Körperschaftsteuer nach dem Bescheid erwartet; sonst geschätzt |
| Raten der [Darlehen](bank-darlehen.md) | im Rhythmus der letzten Raten | wie zuletzt gezahlt erwartet, nach nur einer Rate geschätzt |
| Auszahlung der [Löhne](lohn.md), je Zahltag eine Summe ohne Namen | Zahltag der Abrechnung, sonst wie bei den letzten Läufen | festgeschrieben fest, Entwurf und aus den Stammdaten gerechnet erwartet, fortgeschrieben geschätzt |
| Lohnsteuer mit Soli und Kirchensteuer, je [Anmeldungszeitraum](lohn-steueranmeldung.md#anmeldungszeitraum) eine Summe | Frist der Lohnsteuer-Anmeldung | wie die Löhne |
| Beiträge zur Sozialversicherung, je Monat und Einzugsstelle eine Summe | drittletzter Bankarbeitstag des Monats, wie im [SV-Meldeportal](lohn-sv.md#beitragsnachweis) | wie die Löhne |
| Eigene [Planposten](liquiditaet-planposten.md#planposten), etwa Privatentnahmen oder eine Anschaffung | die eingetragenen Tage, auch am Wochenende | wählst du selbst |
| [Rest des Plans](liquiditaet-planrest.md#rest-des-plans) je Kostenart, wenn es für das Jahr einen gibt | letzter Werktag des Monats | geschätzt |

## Sicherheit und Termine

- **Fest:** Betrag und Termin stehen.
- **Erwartet:** Der Betrag steht, aber ob und wann er fließt, ist offen.
- **Geschätzt:** Der Betrag ist gerechnet oder bei einem [Planposten](liquiditaet-planposten.md) von dir geschätzt.

Steuertermine verschieben sich wie unter [Fristen](fristen.md#welche-fristen) auf den nächsten Werktag.

Was überfällig ist, steht heute, Forderungen am nächsten Werktag, mit dem Status „Überfällig“ und dem eigentlichen Termin.

## Mehr zu einzelnen Posten

[Abschläge und Skonto](liquiditaet-abschlaege.md), [Steuern](liquiditaet-steuern.md), [Darlehen und Löhne](liquiditaet-loehne.md), [Rest des Plans](liquiditaet-planrest.md).
