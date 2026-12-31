---
title: "Kontoauszug als CSV oder CAMT importieren"
description: >-
  Umsätze aus einer Datei in Haben importieren: Schritt für Schritt, unterstützte Bankformate und was beim Lesen der
  Datei gilt.
---

# Datei importieren

Hier liest du die Umsätze eines Kontos aus der Exportdatei deiner Bank ein.

## So gehst du vor

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen. Hast du den Zeitraum schon über eine Spaltenzuordnung oder den Abruf im Konto, lies zuerst [Dubletten](bank-dubletten.md#dubletten) und [Datei und Abruf mischen](bank-dubletten.md#datei-und-abruf-mischen).

1. Bei deiner Bank die Umsätze in einem [unterstützten Format](#unterstützte-formate) exportieren.
2. Das Konto unter **Verbindungen › Konten hinzufügen › Bank hinzufügen › Kontoauszüge als Datei** anlegen.

    Unter **Bank** das Konto wählen und oben rechts auf **Datei importieren** klicken (bis 50 Dateien auf einmal, je Datei bis 20 MB und 100.000 Umsätze; eine größere nach Zeiträumen aufteilen). Unter **Alle Konten** fragt **Datei importieren …** zuerst nach dem Konto.
    - Eine gespeicherte [Spaltenzuordnung](bank-spaltenzuordnung.md) gilt für dieses Konto.
    - Nennt die Datei eine andere IBAN als das gewählte Konto, bricht der Import ab; eine Kreditkarte ohne IBAN nimmt die [easybank-Datei](bank-kreditkarte.md#easybank-kreditkarte-excel) an und übernimmt deren IBAN.

        Dateien ohne IBAN (etwa N26, C24 oder Consorsbank) landen ebenfalls im gewählten Konto. Den Export eines Zahlungsdienstleisters importierst du in dessen [Konto](bank-zahlungsdienstleister.md).
3. Haben meldet je Datei „… neue Umsätze für …“ und wie viele schon vorhanden waren, dazu Hinweise und eine eventuelle Lücke. Beim [ersten Import](bank-dubletten.md#erster-import-eines-kontos) eines Kontos vergleichst du die Eckdaten mit deiner Bank. Kennt Haben die Bank nicht, ordnest du die Spalten einmal zu ([Andere Banken](bank-spaltenzuordnung.md)).
4. Links die offenen Umsätze durchgehen, rechts zuordnen.

## Unterstützte Formate

| Format | Was du beachten musst | Eigene IBAN in der Datei | Salden |
| --- | --- | --- | --- |
| DKB-CSV | aktuelles Format und Export bis 2023 | ja | aus dem Kontostand im Dateikopf, wenn sein Datum passt |
| N26-CSV | Konto vorher anlegen | nein | nein |
| Swan-CSV | – | ja | aus dem Kopfblock |
| BW-Bank-CSV ([Baden-Württembergische Bank](https://www.bw-bank.de/)) | nur der Export **Excel (CSV-CAMT V8)**; andere Exporte lehnt Haben mit der Bitte um einen neuen ab | ja | nein |
| Commerzbank-CSV | im Online-Banking bei den Umsätzen **PDF / CSV**, Format CSV ([Commerzbank-Hilfe](https://www.commerzbank.de/service/wie-kann-ich-meine-umsaetze-exportieren/)); Gegen-IBAN nur bei Ausgängen | ja | nein |
| ING-CSV | Umsatzanzeige als CSV; ein exportiertes Suchergebnis bringt keine Salden; keine Gegen-IBAN | ja | aus der Spalte „Saldo“, wenn sie lückenlos aufgeht |
| C24-CSV | `Transaktionen.csv` je Konto oder Pocket; Konto vorher anlegen | nein | nein |
| Consorsbank-CSV | Konto vorher anlegen | nein | aus dem Kopfblock |
| Volks- und Raiffeisenbank (CSV) | – | ja | aus der Spalte „Saldo nach Buchung“, wenn sie lückenlos aufgeht |
| easybank-Kreditkarte (Excel, `Umsätze.xlsx`) | nur in eine [Kreditkarte](bank-kreditkarte.md#easybank-kreditkarte-excel) | ja | Endsaldo aus Verfügungsrahmen und Kreditrahmen |
| Deutsche Bank, Norisbank und Postbank (CSV) | Norisbank: **Finanzübersicht**, Konto, Drei-Punkte-Menü, **Als CSV exportieren**; Export bis Anfang 2024: Konto vorher anlegen; noch ältere über die [Spaltenzuordnung](bank-spaltenzuordnung.md) | ja (bis Anfang 2024 nein) | Anfangs- und Endstand, wenn die Summe aufgeht |
| CAMT.053 (XML) | nur der Tagesauszug; CAMT.052 und CAMT.054 lehnt Haben ab | ja | Anfangs- und Endsaldo des Auszugs |
| PayPal, Stripe, Shopify Payments, eBay, Etsy, Amazon | Export des Anbieters in das Konto des [Zahlungsdienstleisters](bank-zahlungsdienstleister.md) | nein | Anfangsbestand plus Umsätze |
| ING Business (CSV) | **Umsatzübersicht**, Export für DATEV; Zuordnung vorbelegt, Konto wählen ([ING Business](bank-spaltenzuordnung.md#ing-business)) | nein (der Export nennt sie, Haben liest sie nicht) | nein |
| Andere Bank (CSV) | Spalten einmal selbst zuordnen ([Andere Banken](bank-spaltenzuordnung.md)) | nein | nein |

## Beim Lesen gilt

Bank und Format erkennt Haben am Inhalt, nicht am Dateinamen.

- Endet eine CSV-Datei mitten in einer Zeile, wurde sie vermutlich nicht vollständig heruntergeladen. Haben lehnt sie ab; lade sie bei der Bank neu herunter. Mit [Spaltenzuordnung](bank-spaltenzuordnung.md) lässt es nur die abgebrochene Zeile weg. Fehlt nur das Ende eines Textes in der letzten Spalte, ist das nicht immer zu erkennen.
- Vorgemerkte Umsätze überspringt Haben und meldet ihre Anzahl.
- Hinweise zu einzelnen Zeilen oder Umsätzen nennt Haben bis zum hundertsten einzeln, danach nur ihre Zahl.
- Weist eine CAMT-Datei einen Abgang als Rückgabe aus, steht das als Buchungsart am Umsatz, mit dem Grund der Bank (etwa „Rückgabe AM04“).
- CAMT-Sammelbuchungen mit eigenen Einzelbeträgen werden in einzelne Umsätze aufgeteilt.
- Sagt eine CAMT-Datei bei einem Umsatz oder Saldo nicht eindeutig, ob er im Plus oder im Minus ist, lehnt Haben sie ab. Importiere dann den CSV-Export der Bank.
- Eine Datei mit Umsätzen mehrerer Konten lehnt Haben ab; exportiere je Konto bzw. Pocket eine Datei.
- Ohne Gegen-IBAN (Commerzbank-Eingänge, ING, Umbuchungen zwischen C24-Pockets) zählen für die [Vorschläge](bank-vorschlaege.md) Betrag, Rechnungsnummer und Name; einen [Geldtransit](bank-vorschlaege-ohne-rechnung.md) wählst du dort selbst, außer Haben erkennt die [Sammelabbuchung einer Kreditkarte](bank-kreditkarte.md#abbuchung-vom-girokonto) am Text.
- Bei CAMT.053 von Vivid Business liest Haben Name und IBAN der Gegenpartei aus dem Freitext des Umsatzes.
- Fremdwährungen in der Datei werden gemeldet; Bankkonten führt Haben nur in Euro. Rechnungen und Belege in Fremdwährung gleichst du mit dem Euro-Betrag aus ([Kursdifferenz](bank-skonto.md#kursdifferenz-bei-fremdwährung)).
