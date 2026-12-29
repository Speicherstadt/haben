---
title: "Buchungssätze für Bankumsätze ohne Beleg"
description: >-
  Gegenkonten in SKR03 und SKR04 für Privat, Steuern, Gebühren, Zinsen, Darlehen, Lohn und Kategorien, dazu
  was davon in die EÜR zählt.
---

# Bankumsätze ohne Rechnung oder Beleg

Im [Bankabgleich](bank.md) lassen sich Umsätze ohne Rechnung oder Beleg einer dieser Arten zuordnen. Was Haben bei anderen Vorgängen bucht, steht unter [Buchungssätze](buchhaltung-buchungssaetze.md).

## So wird gebucht

Gebucht wird Bank gegen ein Gegenkonto, auf den Buchungstag. Bei einem Ausgang (negativer Betrag) steht die Bank im Haben, bei einem Eingang im Soll.

Die drei Lohnzahlungen gehen nur über das, was eine festgeschriebene [Lohnabrechnung](buchhaltung-buchungssaetze-lohn.md) als Verbindlichkeit gebucht hat und noch offen ist. Ein Eingang geht nur, soweit überzahlt.

Auf einem Konto mit dem Zweck **privat** bucht die Umsatzsteuer gegen die Privatentnahme bzw. die Einlage statt gegen die Bank ([Bank](bank-vorschlaege.md#voranmeldung-zahllast-und-erstattung)).

## Gegenkonten

| Art | Gegenkonto SKR03 | Gegenkonto SKR04 | Ausgang | Eingang |
| --- | --- | --- | --- | --- |
| Privat | 1800 Privatentnahmen bzw. 1890 Privateinlagen | 2100 Privatentnahmen bzw. 2180 Privateinlagen | Entnahme an Bank | Bank an Einlage |
| Geldtransit (eigenes Konto) | 1360 | 1460 | Geldtransit an Bank | Bank an Geldtransit |
| Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung) | 1780 | 3820 | Vorauszahlung an Bank | Bank an Vorauszahlung (Erstattung) |
| Sondervorauszahlung bei Dauerfristverlängerung (Zahlung oder Erstattung) | 1781 | 3830 | Sondervorauszahlung an Bank | Bank an Sondervorauszahlung (Erstattung) |
| Kapitalertragsteuer an das Finanzamt (Ausschüttung, nur GmbH und UG) | 1746 | 3760 | Verbindlichkeit an Bank | Bank an Verbindlichkeit |
| Kontoführung und Bankgebühren | 4970 | 6855 | Gebühren an Bank | Bank an Gebühren |
| Mahngebühren und Verzugszinsen | 2650 Sonstige Zinsen und ähnliche Erträge | 7100 | – | Bank an Zinserträge, ohne Umsatzsteuer |
| Mahngebühren an Lieferanten (gezahlt) | 4900 Sonstige betriebliche Aufwendungen | 6300 | Aufwand an Bank, ohne Vorsteuer | Bank an Aufwand (Erstattung) |
| Verzugszinsen an Lieferanten (gezahlt) | 2110 Zinsaufwendungen für kurzfristige Verbindlichkeiten | 7310 | Zinsaufwand an Bank, ohne Vorsteuer | Bank an Zinsaufwand (Erstattung) |
| Zinserträge (Guthabenzinsen auf ein betriebliches Konto) | 2650 Sonstige Zinsen und ähnliche Erträge | 7100 | – | Bank an Zinserträge, ohne Umsatzsteuer |
| Steuerzahlung oder Erstattung | nach Steuerart, Bezugsjahr und Teil, siehe [Steuerzahlungen](bank-steuern-darlehen.md) | ebenso | Steuerkonto an Bank | Bank an Steuerkonto |
| Einnahme oder Ausgabe (Kategorie, Steuersatz) | [siehe unten](#einnahme-oder-ausgabe-mit-kategorie) | ebenso | Aufwand an Bank (ohne Vorsteuer), Erlösminderung | [siehe unten](#einnahme-oder-ausgabe-mit-kategorie) |
| Aufladung Guthaben (Aufwand ohne Vorsteuer) | Konto der gewählten Ausgabekategorie, siehe [Aufladung eines Guthabens](bank-ueberzahlung.md#aufladung-eines-guthabens); die Verrechnung mit der späteren Rechnung bucht [Verbindlichkeiten an dieses Konto](belege-verrechnen.md#mit-einer-aufladung-verrechnen) | Konto der Kategorie | Aufwand an Bank | – |
| Überzahlung eines Kunden und ihre Rückzahlung, siehe [Überzahlung eines Kunden](bank-ueberzahlung.md#überzahlung-eines-kunden) | 1590 Verrechnungskonto (durchlaufende Posten) | 1370 | Verrechnungskonto an Bank (Rückzahlung) | Bank an Verrechnungskonto, ohne Umsatzsteuer |
| Darlehen: Auszahlung, Tilgung, Zinsen, Gebühren | Darlehenskonto (0630–0650, 1705–1708), Zinsen 2110/2120/2126, Gebühren 2141, siehe [Darlehen](bank-darlehen.md) | 3150–3170, 3560–3567, 7310/7320/7326, 7355 | Tilgung, Zinsen, Gebühren an Bank | Bank an Darlehen (Auszahlung) |
| Lohn/Gehalt an Mitarbeiter | 1740 Verbindlichkeiten aus Lohn und Gehalt | 3720 | Verbindlichkeit an Bank | Bank an Verbindlichkeit (Rückzahlung) |
| Lohnsteuer-Anmeldung (Zahlung oder Erstattung) | 1741 Verbindlichkeiten aus Lohn- und Kirchensteuer | 3730 | Verbindlichkeit an Bank | Bank an Verbindlichkeit (Erstattung) |
| SV-Beiträge an Krankenkasse oder Minijob-Zentrale | 1742 Verbindlichkeiten im Rahmen der sozialen Sicherheit | 3740 | Verbindlichkeit an Bank | Bank an Verbindlichkeit (Erstattung) |

### Einnahme oder Ausgabe mit Kategorie

Die Kategorien beschreibt [Auf eine Kategorie buchen](bank-kategorie.md).

| Vorgang | SKR03 | SKR04 |
| --- | --- | --- |
| Erlöse mit Umsatzsteuer | 8400/8300 mit 1776/1771 | 4400/4300 mit 3806/3801 |
| Kleinunternehmer | 8192 | 4184 |
| Sonstige betriebliche Erträge, mit Umsatzsteuer | 8603 | 4830 |
| Nicht steuerbare Einnahme | 2742 | 4970 |
| Karten-Cashback, erhaltene Spende und Zuschuss | 8603 | 4830 |
| Ausgaben | Konto der Kategorie | Konto der Kategorie |

Eine **Ausgabe** bucht Aufwand an Bank (ohne Vorsteuer) oder mindert den Erlös.

Ein **Eingang** wird gebucht als „Bank an“:

- Erlöse bzw. Sonstige betriebliche Erträge und Umsatzsteuer,
- Versicherungsentschädigungen und Schadenersatzleistungen (nicht steuerbare Einnahme),
- bei Karten-Cashback, Spende und Zuschuss: Sonstige betriebliche Erträge (ohne Umsatzsteuer).

## Beispiel Bankgebühr

Beispiel Bankgebühr von 9,90 € in SKR03:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| 4970 Nebenkosten des Geldverkehrs | 6855 Nebenkosten des Geldverkehrs | 9,90 | |
| 1200 Bank | 1800 Bank | | 9,90 |

## Steuerzahlungen

Eine Steuerzahlung trägt Steuerart, Bezugsjahr und Teil: Steuer, Zinsen nach § 233a AO, §§ 234, 237 AO oder § 235 AO, Säumnis- oder Verspätungszuschlag.

Die drei Angaben sind mit der Zuordnung gesperrt und versiegelt, eine Aufhebung übernimmt sie in die Gegenzeile.

Kontierung und EÜR folgen daraus. Die Buchungszeilen tragen keinen Steuerschlüssel: Eine Steuerzahlung erzeugt weder Umsatz noch Vorsteuer.

### In der EÜR

In der EÜR (Einzelunternehmen, nach Zahlung) zählt:

- die Umsatzsteuer früherer Jahre als gezahlte bzw. erstattete Umsatzsteuer,
- Zinsen und Zuschläge zur Umsatzsteuer als übrige Betriebsausgaben,
- Erstattungszinsen zur Umsatz- und Gewerbesteuer als Einnahme (BFH, Urteil vom 26.09.2025, IV R 16/23),
- Gewerbesteuer samt Nachzahlungszinsen und Zuschlägen mindert den Gewinn nicht (§ 4 Abs. 5b EStG) und steht wie Hinterziehungszinsen (§ 4 Abs. 5 Satz 1 Nr. 8a EStG) nur nachrichtlich da,
- private Steuern sind Entnahmen.
