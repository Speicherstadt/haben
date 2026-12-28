---
title: "Belege aus dem Ausland: Reverse Charge (§ 13b)"
description: >-
  Rechnungen ohne Umsatzsteuer aus dem Ausland: § 13b wählen, buchen und melden, mit Grenzen. Wegweiser zu Erwerb,
  Einfuhr und Fremdwährung.
---

# Belege aus dem Ausland

| Auf dem Tisch liegt | Seite |
| --- | --- |
| Rechnung ohne Umsatzsteuer für eine Dienstleistung aus dem Ausland oder eine Bauleistung im Inland | [Reverse Charge](#reverse-charge-als-leistungsempfänger--13b) |
| Rechnung ohne Umsatzsteuer für Ware, die aus einem anderen EU-Land kommt | [Erwerb aus der EU](belege-erwerb.md) |
| Einfuhrabgabenbescheid des Zolls | [Einfuhrumsatzsteuer](belege-einfuhr.md) |
| Rechnung in US-Dollar, Pfund oder einer anderen Währung | [Fremdwährung](belege-fremdwaehrung.md) |

- **Reverse Charge:** Unter **Umsatzsteuer** wählst du **§ 13b, EU-Leistung**, **§ 13b, Drittland-Leistung** oder **§ 13b, Bauleistung im Inland**. Software, Cloud und Beratung sind typisch.
- **Erwerb:** Unter **Umsatzsteuer** wählst du **§ 1a, Erwerb aus der EU**.
- **Zoll:** Kategorie **Einfuhrumsatzsteuer (Bescheid des Zolls)**, Zoll als eigene Position oder eigener Beleg mit **Zölle und Einfuhrabgaben**.
- **Währung:** **Währung** unter **Steuer und Währung**.

Was Haben bei § 13b nicht abdeckt, steht unter [Grenzen](#grenzen).

## Reverse Charge als Leistungsempfänger (§ 13b)

Viele Anbieter von Software und Cloud-Diensten aus dem EU-Ausland (Google, Microsoft, AWS, JetBrains, Adobe aus Irland oder den Niederlanden) stellen Unternehmern Rechnungen ohne Umsatzsteuer mit dem Hinweis „Reverse Charge“. Die Steuer schuldest dann du (§ 13b UStG) und ziehst sie im selben Zug als Vorsteuer wieder ab.

Unter **Umsatzsteuer** in den Belegdaten wählst du bei einer Rechnung ohne deutsche Umsatzsteuer, wenn die Steuer bei dir liegt:

| Auswahl | Wann | Kennzahlen |
| --- | --- | --- |
| § 13b, EU-Leistung | sonstige Leistung eines Unternehmers mit Sitz in einem anderen EU-Land | Kz 46 (netto) und 47 (Steuer) |
| § 13b, Drittland-Leistung | Unternehmer ohne Sitz in der EU, etwa aus den USA, ohne deutsche Umsatzsteuer | Kz 84 (netto) und 85 (Steuer) |
| § 13b, Bauleistung im Inland | Bauleistung eines Unternehmers aus Deutschland an dich (siehe unten) | Kz 84 (netto) und 85 (Steuer) |

**Bauleistung im Inland:** Voraussetzung ist, dass du selbst nachhaltig Bauleistungen erbringst ([§ 13b Abs. 2 Nr. 4, Abs. 5 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)). Die Rechnung weist keine Umsatzsteuer aus und nennt die „Steuerschuldnerschaft des Leistungsempfängers“.

Nachweis, dass du selbst nachhaltig Bauleistungen erbringst, ist die Bescheinigung USt 1 TG deines Finanzamts; Haben prüft das nicht.

Ohne Wahl bleibt es bei **Vom Lieferanten ausgewiesen**, mit oder ohne deutsche Umsatzsteuer auf der Rechnung, auch bei der Rechnung eines Kleinunternehmers oder bei 0 %. Die Kennzahlen der Voranmeldung stehen eingeklappt unter **Details zur Voranmeldung**.

- **Netto eintragen,** wie auf der Rechnung, und den deutschen Steuersatz wählen (19 % oder 7 %). Die Summen unter den Positionen zeigen die berechnete Steuer („USt 19 %, von dir geschuldet“).
- **Positionen zu 0 %** stellt Haben auf 19 %, auch beim [Erwerb](belege-erwerb.md). Wählst du vor dem Speichern wieder **Vom Lieferanten ausgewiesen**, stehen sie wieder auf 0 %, außer du hast den Satz inzwischen selbst geändert.
- **Leistungszeitraum** unter **Leistung** eintragen; danach richtet sich der Monat der Meldung (siehe [Wann gemeldet wird](#wann-gemeldet-wird)).
- **Bezahlt wird netto;** der Bankabgleich erwartet den Nettobetrag.
- **Hinweis:** Hat der Lieferant eine USt-IdNr. aus einem anderen EU-Land und steht keine Steuer auf dem Beleg, weist Haben darauf hin.
- **Vorschlag der KI:** Erkennt die [KI-Auslesung](belege-ki.md) einen Reverse-Charge-Hinweis, schlägt sie § 13b oder den Erwerb vor und setzt 19 % statt der ausgewiesenen 0 %.
    - Passt der Vorschlag nicht, wählst du **Vom Lieferanten ausgewiesen** und stellst den Satz selbst wieder auf 0 %. Gebucht wird erst, wenn du bestätigst.

??? info "Vereinigtes Königreich und Nordirland"

    Das Vereinigte Königreich ist seit 2021 Drittland ([§ 1 Abs. 2a UStG](https://www.gesetze-im-internet.de/ustg_1980/__1.html), UStAE 1.10 Abs. 2 Satz 2); Nordirland zählt nur bei Lieferungen und Erwerben von Waren zum Gemeinschaftsgebiet ([§ 30 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__30.html)). Für eine sonstige Leistung eines Unternehmers von dort passt **§ 13b, Drittland-Leistung**.

### Buchung

Gebucht wird (SKR03, SKR04 in Klammern):

- Aufwand netto an Verbindlichkeiten bzw. Privateinlage,
- Vorsteuer nach § 13b auf 1577 (1407) an Umsatzsteuer nach § 13b auf 1787 (3837).

Ein Beleg mit § 13b kann auch [mehrere Kategorien](belege-kategorien.md#mehrere-kategorien-auf-einem-beleg) haben, etwa die Sammelrechnung eines Zahlungsdienstleisters.

- **Aufwand** je Zeile auf dem Konto ihrer Kategorie, mit dem Steuerschlüssel RC13bEU, RC13bDrittland bzw. RC13bInland.
- **Steuer und Vorsteuer** stehen je Satz einmal.
- **Ohne Vorsteuerabzug** fehlt die Vorsteuerzeile; neben jedem Netto steht auf demselben Konto sein Anteil an der Steuer als Aufwand (Steuerschlüssel `keineVSt`).
- **Voranmeldung und EÜR** zählen wie ohne Aufteilung.

??? info "Beispiel: Sammelrechnung aus dem EU-Ausland mit vier Kategorien"

    Alles zu 19 % (SKR04 in Klammern):

    | Konto | Soll | Haben |
    | --- | ---: | ---: |
    | 4970 (6855) Kontoführung und Gebühren | 120,00 | |
    | 3100 (5900) Fremdleistungen | 60,00 | |
    | 4900 (6300) Sonstiger Aufwand | 20,00 | |
    | 4600 (6600) Werbung | 50,00 | |
    | 1577 (1407) Vorsteuer nach § 13b | 47,50 | |
    | 1787 (3837) Umsatzsteuer nach § 13b | | 47,50 |
    | 1600 (3300) Verbindlichkeiten | | 250,00 |

    Ohne Vorsteuerabzug stehen im Beispiel 22,80 €, 11,40 €, 3,80 € und 9,50 € Steuer als Aufwand auf den vier Konten.

### Wann gemeldet wird

Gebucht und gemeldet wird im Monat, in dem die Steuer entsteht:

- **EU-Leistung:** im Monat der Leistung.
- **Drittland und Bauleistung:** mit der Rechnung, spätestens im Monat nach der Leistung.
- **EU-Leistung mit Entgelt je Monat** (Abo oder Wartung mit Monatspreis): Ist für eine EU-Leistung über mehrere Monate ein Entgelt je Monat vereinbart, setzt du unter **Steuer und Währung** das Häkchen **Teilleistungen je Monat**; Haben meldet dann je Monat seinen Teil.

Regeln, Parkkonten und Ausnahmen stehen unter [§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger).

### Voranmeldung und EÜR

- **Voranmeldung:** Steuer und Vorsteuer heben sich auf.
- **Ohne Vorsteuerabzug** schuldest du die Steuer trotzdem, ziehst aber nichts ab: Sie wird Teil des Aufwands und ist mit der Voranmeldung zu zahlen.
- **EÜR:** Es zählt der gezahlte Nettobetrag; die Steuer an das Finanzamt erscheint dort, wenn sie gezahlt wird.

??? info "Mit Privatanteil"

    Mit Privatanteil ist die Steuer wie beim Erwerb voll geschuldet. Abziehbar ist nur der betriebliche Teil. Beachte bei Gegenständen die [Mindestnutzung](belege-privatanteil.md#mindestnutzung-für-den-vorsteuerabzug). Den privaten Teil der Steuer zahlt der Betrieb mit der Voranmeldung, er ist aber keine Betriebsausgabe: Die EÜR zählt ihn mit der Zahlung des Belegs in Zeile 17 („Vereinnahmte Umsatzsteuer sowie Umsatzsteuer auf unentgeltliche Wertabgaben“).

    Beispiel: 1.000,00 € netto, 190,00 € Steuer, Privatanteil 30 %: 700,00 € Ausgabe, 57,00 € in Zeile 17; mit der Voranmeldung gehen 57,00 € ans Finanzamt (190,00 € Steuer, 133,00 € Vorsteuer).

    Im Journal steht der private Teil des Nettos mit dem Steuerschlüssel des § 13b auf den Entnahmen, die private Steuer ohne Schlüssel; so trägt das Journal die volle Bemessungsgrundlage wie die Voranmeldung (Kz 46/84, beim Erwerb Kz 89/93).

## USt-IdNr. des Lieferanten

Bei § 13b für eine EU-Leistung prüft Haben beim Buchen die [USt-IdNr. des Lieferanten](belege-erwerb.md#ust-idnr-des-lieferanten-bestätigen).

## Grenzen

- **Bar oder privat bezahlt** mit [DATEV-Personenkonten](exporte.md#personenkonten) und ohne Lieferanten aus den Kontakten: § 13b und Erwerb zählen nach Belegdatum, auch wenn die Steuer früher entstanden ist ([Zahlung zum Beleg](buchhaltung-buchungssaetze.md#zahlung-zum-beleg)).
- **Teilleistungen je Monat** nur für EU-Leistungen in Euro, nicht an einer Gutschrift, für ganze Monate ab **Leistung von**, gleichmäßig verteilt, höchstens 60.
    - Andere Teilleistungen erfasst du je Teilleistung als eigenen Beleg.
    - In einer Bilanz (GmbH, UG) stehen Aufwand und Verbindlichkeit spätestens zum Ende des Monats, in dem die erste Teilleistung endet.
- **Zahlung vor der Leistung** bei § 13b aus dem Drittland, bei einer Bauleistung oder bei einer EU-Leistung im oder vor dem Belegmonat ohne **Teilleistungen je Monat**:
    - Die Steuer entsteht insoweit schon mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2 UStG); Haben bucht zu dem Tag, an dem sie ohne die Zahlung entstünde.
- **Gutschrift nach § 13b vor der Ausführung:** Haben mindert Kz 46/47 schon im Monat der Gutschrift, obwohl die Steuer erst mit der Leistung aus dem geminderten Entgelt entsteht (§ 13b Abs. 1, § 17 Abs. 1 UStG).
    - Die Steuer der Rechnung meldet Haben mit ihrer Umbuchung voll. Bei vollem Vorsteuerabzug ändert das die Zahllast nicht (Kz 47 = Kz 67).
    - [Verrechnest](belege-verrechnen.md) du die Gutschrift im Monat ihres Datums mit der Rechnung, heben sich beide in diesem Monat auf, und mit der Ausführung kommt nur der Rest.
- **Dauerleistung über mehr als ein Jahr** ohne Teilentgelte: Die Steuer spätestens mit Ablauf jedes Kalenderjahres (§ 13b Abs. 3 UStG) rechnet Haben nicht.
    - Bei einer EU-Leistung meldet es sie mit Ablauf des Monats, in dem der Leistungszeitraum endet, bei Zahlung über die Bank vorher mit der Zahlung.
- **§ 13b** nur für sonstige Leistungen ausländischer Unternehmer (Kz 46/47 und 84/85) und für Bauleistungen von Unternehmern im Inland (Kz 84/85).
    - Nicht für Gebäudereinigung, Gold, Metalle oder Mobilfunkgeräte, nicht bei Anlagegütern und nicht für „Wareneinkauf (Handelsware)“.
    - Waren aus dem EU-Ausland sind ein [innergemeinschaftlicher Erwerb](belege-erwerb.md).
