---
title: "DATEV-Buchungsstapel ins Journal buchen"
description: >-
  Jahre aus einem DATEV-Buchungsstapel der Kanzlei oder eines anderen Programms als Buchungen
  übernehmen: Vorschau mit Ergebnis, Bilanz und Umsatzsteuer, § 13b, Grenzen und Belege.
---

# DATEV-Buchungsstapel ins Journal buchen

Ein Buchungsstapel im DATEV-Format (EXTF, SKR03 oder SKR04) wird auf Wunsch zu Buchungen in deinem [Journal](buchhaltung.md#die-seite-buchungen), gleich ob er aus der Kanzlei, sevDesk, FastBill, Accountable oder BuchhaltungsButler kommt.

1. Lege den Stapel [ins Archiv](umzug.md#schritt-4-exporte-ablegen). Stapel aus einem Umzug liegen schon dort.
2. Wähle unter **Archiv › DATEV-Buchungen** bei **Ins Journal buchen** die Geschäftsjahre, alle Stapel eines Jahres gehören zusammen. Beginne mit dem ältesten Jahr oder buche mehrere auf einmal, damit die Bestände ins Folgejahr mitgehen.
3. **Zahlen berechnen** zeigt, bevor etwas geschrieben wird, je Geschäftsjahr Ergebnis, Aktiva und Passiva, je Kalenderjahr die Umsatzsteuer und Hinweise. Vergleiche sie mit Jahresabschluss oder EÜR und der Umsatzsteuererklärung.
4. Prüfe die Fälle nach § 13b und bestätige **Ins Journal buchen**.

Bei BuchhaltungsButler geht beides [in einem Schritt](buchhaltungsbutler.md#ins-journal-buchen).

**Endgültig:** Die Buchungen werden festgeschrieben, samt deiner Auswahl bei § 13b. Einen Fehler korrigierst du mit einer [manuellen Buchung](buchhaltung.md#manuelle-und-freie-buchungen).

**Bank:** Rufe Umsätze erst ab dem Tag nach dem letzten gebuchten ab ([Stichtag](umzug.md#stichtag)). Ältere stehen schon im Journal, und jede Zuordnung im Bankabgleich buchte sie noch einmal.

**Belege:** Eine Buchung verlinkt ihren Beleg im Archiv, wenn der Beleglink ihn nennt oder die Belegnummer dort nur einmal vorkommt und Betrag oder Datum stimmen.

## Fälle nach § 13b

Für jede Rechnung, für die du die Steuer schuldest ([§ 13b](umsatzsteuer.md#-13b-als-leistungsempfänger)), wählst du den Fall:

- **EU-Dienstleistung** (Kz 46/47): Der Anbieter sitzt in einem anderen EU-Land, etwa bei Software oder Werbung.
- **Drittland** (Kz 84/85): Der Anbieter sitzt außerhalb der EU, oder er liefert aus dem EU-Ausland Ware und baut sie hier ein.
- **Bau und andere Fälle** (Kz 84/85): Der Anbieter sitzt in Deutschland, etwa bei Bauleistungen oder Gebäudereinigung.

Haben schlägt den Fall aus dem Steuerschlüssel oder dem Konto vor. Der Vorschlag kann falsch sein, etwa bei einem irischen Anbieter unter 511: Vergleiche ihn mit der Rechnung. Ohne Vorschlag musst du wählen. Nach einer Änderung rechnest du neu.

## Was Haben nicht bucht

Haben bucht alle gewählten Jahre oder nichts, sonst stimmten Ergebnis und Umsatzsteuer nicht. Was nicht geht, steht zusammen in der Vorschau, mit Buchung, Grund und Abhilfe:

| Im Stapel | Warum | Was du tun kannst |
| --- | --- | --- |
| Steuerschlüssel unbekannt oder nicht eindeutig | Die Steuer steht nicht fest | Vor dem Archivieren die Steuerberatung fragen und neu exportieren lassen, sonst Jahr nur archivieren |
| § 13b bei Grundstücken (521, 522) | Kz 73/74 meldet Haben nicht | Jahr nur archivieren |
| Steuer vom 01.07. bis 31.12.2020 | Es galten 16 und 5 %, Haben rechnet mit 19 und 7 % | Jahr nur archivieren |
| Andere Währung als Euro, Personenkonto mit mehr als fünf Stellen, anderer Kontenrahmen als in den Firmendaten | Haben kennt sie nicht | Vor dem Archivieren passend exportieren lassen |
| Generalumkehr ohne die aufgehobene Buchung | Als Gegenbuchung bucht Haben sie nur, wenn im selben Jahr eine Buchung mit gleichem Datum, Betrag, Beleg und Text steht | Jahr nur archivieren |
| Saldenvorträge (9000 bis 9009) im ersten Jahr | Sonst stünden sie mit der Eröffnung doppelt | In GmbH und UG zuerst die [Eröffnungsbuchung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) erfassen; danach und in Folgejahren lässt Haben sie weg. Liegt das Vorjahr im Archiv, stattdessen dazuwählen |

Ein archivierter Stapel lässt sich nicht gegen einen korrigierten tauschen. Bleibt ein Jahr deshalb im Archiv, beginnen GmbH und UG in Haben mit der [Eröffnung aus dem DATEV-Stapel](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) im Jahr danach.

Weggelassen werden Buchungen mit Betrag 0. Kostenstellen bleiben nur im Herkunftsnachweis. Beides steht in den Hinweisen.

Außerdem bucht Haben nichts, wenn

- bei **Ist-Versteuerung** Umsätze über Debitorenkonten laufen: Der Stapel sagt nicht, welche Zahlung zu welchem Umsatz gehört, und in der Voranmeldung fehlte der Umsatz,
- eine Buchung in einen gemeldeten Monat, ein abgeschlossenes Jahr oder ein Jahr davor fällt; ältere Jahre änderten über den Vortrag die abgeschlossene Bilanz,
- eine Buchung vor der Eröffnung in Haben liegt,
- du Kleinunternehmer bist, der Stapel aber Umsatz- oder Vorsteuer bucht; das gilt auch für § 13b, dessen Steuer du ohne Vorsteuerabzug schuldest,
- [offene Posten](umzug.md#schritt-3-offene-posten-übernehmen) desselben Jahres schon einzeln übernommen sind und der Stapel sie ebenfalls enthält; umgekehrt sperrt ein gebuchter Stapel ihre Übernahme,
- eine Anlage aus dem Stapel in Haben schon [mit dem Restbuchwert übernommen](anlagen.md#übernahme-aus-einer-anderen-buchhaltung) und ihre erste AfA gebucht ist,
- im Einzelunternehmen oder in der GbR ein Erfolgskonto [keine Zeile in der EÜR](belegimport.md#zahlungen-journal-und-eür) hat,
- die Kasse nach dem Buchen im Minus stünde,
- die Auswahl mehr als 10.000 Buchungen oder 20 Jahre umfasst.

**Nichts doppelt:** Haben erkennt schon gebuchte Buchungen wieder, auch aus einer anderen Datei oder Quelle, an Datum, Konten, Betrag, Belegfeld 1 und Text. Dann bucht es nicht und nennt sie. Zwei gleiche Buchungen in einem Stapel, etwa zweimal dieselbe Gebühr an einem Tag, bleiben zwei.
