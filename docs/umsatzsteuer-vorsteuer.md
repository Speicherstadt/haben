---
title: "Vorsteuer, § 13b und Erwerb aus der EU"
description: >-
  In welchem Monat Vorsteuer aus Belegen abziehbar ist und wie Leistungen nach § 13b und
  innergemeinschaftliche Erwerbe gemeldet werden.
---

# Vorsteuer und § 13b

## Vorsteuer (Kz 66)

Die Vorsteuer kommt aus gebuchten [Belegen](belege.md), bei Ist- wie bei Soll-Versteuerung, auch zu einem [eigenen Satz](belege-betraege.md#eigener-steuersatz). Bei [anteiligem Vorsteuerabzug](belege-buchen.md#anteiliger-vorsteuerabzug) zählt nur der abziehbare Teil, bei [Privatanteil](belege-privatanteil.md) höchstens der betriebliche. Unterhalb der [Mindestnutzung](belege-privatanteil.md#mindestnutzung-für-den-vorsteuerabzug) entfällt der Abzug. In welchem Monat sie zählt:

| Fall | Monat des Abzugs | Vorschrift |
| --- | --- | --- |
| Leistung bis zum Belegdatum ausgeführt | Belegdatum | § 15 Abs. 1 Satz 1 Nr. 1 UStG |
| Leistung erst nach dem Belegdatum (Rechnung im Voraus, Abschlag; **Leistung von/bis** am Beleg) | Monat der Ausführung, auch wenn erst später oder nie bezahlt wird; bis dahin steht sie auf dem Zwischenkonto SKR03 1548 / SKR04 1434 | § 15 Abs. 1 Satz 1 Nr. 1 UStG |
| Vorher über die Bank gezahlt oder verrechnet | der bezahlte Teil im Monat der Zahlung, frühestens im Monat der Rechnung | § 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG, UStAE 15.3 Abs. 1 |
| Bar bezahlt oder privat ohne abweichendes „Bezahlt am“ | Belegdatum | |
| Privat bezahlt mit abweichendem „Bezahlt am“ vor der Ausführung | Monat der Zahlung („Bezahlt am“), frühestens im Monat der Rechnung | § 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG, UStAE 15.3 Abs. 1 |
| Erhaltenes Skonto | mindert im Monat der Ausbuchung | § 17 Abs. 1 UStG |
| Gutschrift mit **erstattet bereits Bezahltes** | mindert erst, wenn das Geld zurückkommt oder verrechnet wird, anteilig je Vorgang ([Gutschrift für schon Bezahltes](belege-buchen.md#gutschrift-für-schon-bezahltes)) | § 17 Abs. 1 Satz 2 und 8 UStG, UStAE 17.1 Abs. 2 Satz 3 |
| andere Gutschrift | Belegdatum | |

In der EÜR bleibt die Vorsteuer Betriebsausgabe im Jahr der Zahlung (§ 11 Abs. 2 EStG). Bei Teilleistungen (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 3 UStG) ist jede ein eigener Beleg mit eigenem Zeitraum; Abschlags- und Schlussrechnungen zu einer Teilleistung tragen deren Zeitraum, die Endrechnung zählt nur den Rest (UStAE 15.3 Abs. 5).

Eine Kursdifferenz vor der Ausführung ändert die Vorsteuer nicht (§ 16 Abs. 6 UStG), ein [Nachlass eines Dritten](bank-skonto.md#nachlass-eines-dritten) ebenso wenig (UStAE 17.2 Abs. 7). Hebst du vor der Ausführung eine Zahlung auf, gilt sie bis zu diesem Tag; ordnest du dafür eine andere zu, die vor diesem Tag gezahlt ist, zählt die Vorsteuer weiter nur einmal, ab dem Monat der früheren. Vom Zwischenkonto bucht Haben die Vorsteuer zum Leistungsdatum um; liegt es in einem späteren Jahr, erst an diesem Tag.

§ 13b, innergemeinschaftlicher Erwerb und Einfuhrumsatzsteuer haben eigene Zeitpunkte ([§ 13b](#-13b-als-leistungsempfänger), [Erwerb](#innergemeinschaftlicher-erwerb), [Einfuhr](belege-einfuhr.md)).

## § 13b als Leistungsempfänger

Aus [Belegen mit § 13b](belege-ausland.md#reverse-charge-als-leistungsempfänger--13b) im Monat, in dem die Steuer entsteht, bei Ist- wie bei Soll-Versteuerung:

| Leistung | Monat | Beispiel |
| --- | --- | --- |
| eines Unternehmers aus dem EU-Ausland | Monat der Leistung, auch wenn die Rechnung später kommt ([§ 13b Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)) | Cloud-Dienst für Oktober, Rechnung vom 03.11.: Oktober |
| aus dem Drittland, Bauleistung eines Unternehmers im Inland | Monat der Rechnung, spätestens der Monat nach der Leistung (§ 13b Abs. 2 Nr. 1 und 4 UStG, UStAE 13b.12 Abs. 1 Nr. 2) | Leistung im Oktober, Rechnung vom 15.01.: November |
| ohne Leistungszeitraum am Beleg | Belegdatum | |

Bei einem [importierten Kanzleijournal](belegimport.md) erkennt Haben auch die DATEV-Konten für § 13b ohne Satz (SKR03 1578/1785, SKR04 1408/3835). Beispiel für eine vollständig bezahlte Leistung, die im Journal als EU-Leistung nach § 13b gekennzeichnet ist: Bei 200 € netto, 7 % Steuer und 25 % Privatanteil meldet Haben 200 € in Kz 46 und 14 € in Kz 47.

Ist der betriebliche Anteil voll vorsteuerabzugsberechtigt, stehen 10,50 € in Kz 67. Die übrigen 3,50 € zählen in der EÜR als Umsatzsteuer auf die Entnahme.

**Vorauszahlung an einen EU-Unternehmer** (Leistung in einem Monat nach dem Belegmonat, etwa Jahresabo oder Rechnung vorab):

- Die Steuer entsteht im Monat der Leistung; der vorher über die Bank gezahlte Teil im Monat der Zahlung, auch vor dem Rechnungsdatum (§ 13b Abs. 4 Satz 2 UStG, UStAE 13b.12 Abs. 3).

    Bar bezahlt oder privat ohne abweichendes „Bezahlt am“ zählt der Belegmonat; mit einem „Bezahlt am“ vor der Entstehung zählt der gezahlte Teil im Monat dieses Tags.
- Beispiel: Rechnung vom 20.11. für Dezember, am 25.11. halb bezahlt: Voranmeldung November und Dezember je zur Hälfte.
- Ist das Jahr der Ausführung abgeschlossen, meldet Haben die Steuer erst mit der Zahlung. Bei vollem Vorsteuerabzug ändert das die Zahllast nicht (Kz 47 = Kz 67), sonst klär die Berichtigung mit der Steuerberatung.

**Teilleistungen je Monat** (Abo oder Wartung eines EU-Unternehmers mit Monatspreis, am Beleg so markiert):

- Je Teilleistung entsteht die Steuer mit Ablauf des Monats, in dem sie endet, auch wenn die Rechnung später kommt; vorher Gezahltes zählt mit (§ 13b Abs. 4 mit § 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG, UStAE 13.4).

    Eine einmalige Leistung in Raten ist keine Teilleistung.
- Die Monate zählen ab **Leistung von**; **Leistung bis** muss einen ganzen Monat abschließen. Netto und Steuer verteilt Haben gleichmäßig, den Restcent auf die letzte.
- Beispiel: Abo Januar bis März, 300,00 € netto, Rechnung vom 05.04.: Januar, Februar und März je 100,00 € in Kz 46 und 19,00 € in Kz 47 und 67.
- Fremdwährung geht nicht: Erfasse dann jede Teilleistung als eigenen Beleg (§ 16 Abs. 6 UStG, [Grenzen](belege-ausland.md#grenzen)).

Eine Gutschrift berichtigt im Monat ihres Datums (§ 17 Abs. 1 UStG). Lässt sich am Tag der Entstehung nicht buchen (etwa abgeschlossenes Jahr), bucht Haben zum Belegdatum.

Ist der Monat schon gemeldet, zeigt der [Abgleich im Journal](buchhaltung-abgleich.md) die Voranmeldung als abweichend; dann ist eine [berichtigte Anmeldung](umsatzsteuer-abgeben.md#berichtigte-anmeldung) fällig.

| Kz | Inhalt |
| --- | --- |
| 46 / 47 | Sonstige Leistungen eines Unternehmers aus dem EU-Ausland (§ 13b Abs. 1): Netto in vollen Euro, Steuer centgenau |
| 84 / 85 | Leistungen nach § 13b Abs. 2, hier von Unternehmern aus dem Drittland (Nr. 1) und Bauleistungen von Unternehmern im Inland (Nr. 4): Netto in vollen Euro, Steuer centgenau |
| 67 | Vorsteuer aus diesen Leistungen, bei Privatanteil nur der betriebliche Teil, bei anteiligem Abzug nur der abziehbare Teil; ohne Vorsteuerabzug 0 |

Die Zeilen erscheinen nur, wenn es solche Belege gibt oder du die Werte von Hand überschreibst.

## Innergemeinschaftlicher Erwerb

Aus [Belegen mit innergemeinschaftlichem Erwerb](belege-erwerb.md) im Monat, in dem die Erwerbsteuer entsteht, bei Ist wie bei Soll: mit der Rechnung, spätestens mit Ablauf des Monats nach dem Erwerb ([§ 13 Abs. 1 Nr. 6 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)), nicht mit der Zahlung.

Beispiel: Lieferung am 20.10., Rechnung vom 10.01.: Voranmeldung November. Ohne Lieferdatum am Beleg zählt das Belegdatum.

| Kz | Inhalt |
| --- | --- |
| 89 | Steuerpflichtige innergemeinschaftliche Erwerbe zu 19 %: Netto in vollen Euro, die Steuer rechnet das Formular daraus wie bei Kz 81 |
| 93 | Steuerpflichtige innergemeinschaftliche Erwerbe zu 7 %: ebenso |
| 61 | Vorsteuer aus dem innergemeinschaftlichen Erwerb (§ 15 Abs. 1 Satz 1 Nr. 3 UStG), centgenau; bei Privatanteil nur der betriebliche Teil, bei anteiligem Abzug nur der abziehbare Teil, [als Kleinunternehmer](belege-erwerb.md#als-kleinunternehmer) nichts |

Bei vollem Vorsteuerabzug heben sich Erwerbsteuer und Kz 61 auf, bis auf die Rundung.
