---
title: "JSON-Eingang für Umzüge"
description: >-
  Für Betreiber: einen vorbereiteten Bestand aus einem anderen Programm als JSON-Paket mit
  Originalbelegen und Buchungen oder einen DATEV-Buchungsstapel per Kommandozeile übernehmen, mit Prüflauf und Herkunft.
---

# JSON-Eingang für Umzüge

Für Programme ohne eigenen Umzug in Haben übernimmt der Betreiber einen vorbereiteten Bestand als JSON-Paket auf der Kommandozeile des Servers. Das Paket bereitet ein Exportadapter vor; Haben erkennt und bewertet keine PDFs selbst. Unterstützt sind Euro und der eingestellte Kontenrahmen SKR03 oder SKR04.

Was danach in Haben steht:

- **Originale:** Rechnungen und Eingangsbelege unter **Archiv › Belege**, Angebote und andere Dokumente unter **Archiv › Auftragsdokumente**, jeweils mit dem Namen des Quellprogramms als Herkunft.
- **Buchungen:** im Journal mit der Herkunft „Import“; Buchungen auf die Kasse (SKR03 1000, SKR04 1600) zusätzlich im [Kassenbuch](kasse.md).
- **Offene Posten:** übernimmst du danach wie bei den anderen Umzügen unter **Einstellungen › Import** im Umzugsschritt **Offene Posten übernehmen**, mit ihrer bisherigen Nummer.

## Übernehmen

1. Eine vollständige Sicherung erstellen und das Paket auf einer getrennten Kopie prüfen.
2. Prüflauf im Verzeichnis `apps/web`. Er prüft Struktur, Beträge, ausgeglichene Buchungen und die Prüfsummen der Originale, ohne etwas zu ändern; Verweise (`settles`, `settlements`, `beleg`) prüft erst `--anwenden`, weil sie auf frühere Pakete zeigen können:

    ```sh
    bun src/server/modules/datenimport/import-cli.ts --paket /migration/bestand.json --originale /migration/originale --akteur migration:quelle
    ```

3. Derselbe Befehl mit `--anwenden` übernimmt das ganze Paket in einem Schritt; bei einem Fehler bleibt nichts davon stehen. Ein zweiter Lauf mit demselben Paket legt nichts doppelt an.
4. Offene Posten unter **Einstellungen › Import › Offene Posten übernehmen** übernehmen (siehe [Umzug, Schritt 3](umzug.md#schritt-3-offene-posten-übernehmen)).
5. Den [Beginn der Fristen](fristen.md#beginn-nach-einem-umzug) einstellen, damit im alten Programm abgegebene Voranmeldungen und Erklärungen nicht als überfällig erscheinen. Voranmeldungen eines Jahres, dessen Umsatzsteuererklärung du aus Haben abgibst, trotzdem einzeln mit [Abgabe vermerken](umsatzsteuer.md#abgabe-außerhalb-von-haben-vermerken) erfassen, sonst fehlen sie im [Vorauszahlungssoll](jahreserklaerung.md#umsatzsteuererklärung); steht ihre Zahlung im übernommenen Journal, mit dem Haken [Schon außerhalb von Haben bezahlt](umsatzsteuer.md#schon-außerhalb-von-haben-bezahlt).
6. Die Bank erst ab dem Tag nach dem [Stichtag](umzug.md#stichtag) abrufen (**Umsätze abrufen ab**) und ältere Umsätze auch nicht als Datei hochladen: Sie sind im alten Programm gebucht, mit Buchungen im Paket auch im Journal, und jede Zuordnung im Bankabgleich buchte sie noch einmal. Die Kontoauszüge bis zum Stichtag als PDF [ablegen](umzug.md#schritt-4-exporte-ablegen). Bucht das Paket das Bankkonto, dessen Endsaldo im [Kontenblatt](buchhaltung.md#die-seite-konten) gegen den letzten Auszug prüfen; der Kontostand vom Jahresanfang steckt darin nur, wenn ihn das Paket bucht, in GmbH und UG auch, wenn ihn die [Eröffnung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) bucht oder ein Vorjahr in Haben ihn vorträgt.

Der Befehl nutzt die Umgebungsvariablen der Installation. Zugangsdaten gehören in die geschützte Betriebskonfiguration, nicht in den Befehlsverlauf. Originale liegen als `<sha256>.pdf` im Ordner `--originale` (nur nötig, wenn das Paket welche enthält), je PDF höchstens 20 MiB, je Paket zusammen höchstens 128 MiB; größere Bestände teilst du auf mehrere Pakete auf. Abgeschlossene Jahre und Festschreibungen gelten auch beim Import.

## DATEV-Buchungsstapel buchen

Statt eines Pakets nimmt der Befehl auch einen DATEV-Buchungsstapel (`EXTF_Buchungsstapel.csv`) und bucht jede Zeile als Buchung ins Journal, die Steuer abgeteilt wie in DATEV. So steht etwa ein Jahr aus BuchhaltungsButler als echte Buchungen in Haben, mit Jahresabschluss und Voranmeldung aus dem Journal; ohne Kommandozeile geht das im [Umzug aus BuchhaltungsButler](buchhaltungsbutler.md#ins-journal-buchen), der auch die Belege archiviert. Beide Wege vergeben dieselben Kennungen; mit `--quelle BuchhaltungsButler` bucht der zweite nichts doppelt und die Buchungen verlinken ihre Belege aus dem Archiv.

```sh
bun src/server/modules/datenimport/import-cli.ts --datev EXTF_Buchungsstapel_2025.csv --quelle BuchhaltungsButler --kontenrahmen SKR03 --rc 2025/799=eu --akteur migration:bhb
```

- Ein Stapel je Geschäftsjahr, in Reihenfolge der Jahre, oder ein Stapel aus BuchhaltungsButler [über mehrere Jahre](buchhaltungsbutler.md#mehrere-jahre-in-einem-export); der Prüflauf nennt die Buchungen je Jahr (`entriesPerYear`). Den [Saldenvortrag](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) ins Folgejahr rechnet Haben aus dem Journal. Saldenvorträge (9000 bis 9009) im Stapel lehnt der Befehl ab; die Bestände zu Beginn des ersten Jahres bucht in GmbH und UG die Eröffnungsbuchung.
- `--kontenrahmen` nur, wenn der Stapel keinen nennt; beim Anwenden muss er zu den Firmendaten passen.
- **[§ 13b](umsatzsteuer.md#-13b-als-leistungsempfänger):** Haben schlägt den Fall aus dem Stapel vor; vergleiche ihn mit den Rechnungen (`reverseCharge` im Prüflauf).

    | Fall | Steuerschlüssel | Automatikkonto SKR03 (SKR04) |
    | --- | --- | --- |
    | `eu`, Dienstleistung aus der EU (Kz 46/47) | 506, 507; 91 und 94 mit „Sachverhalt L+L“ 7 | 3113, 3123 (5913, 5923) |
    | `drittland` (Kz 84/85) | 511, 512 | 3115, 3125, 3126 (5915, 5925, 5926) |
    | `bau`, Bauleistung und übrige Fälle (Kz 84/85) | 526, 527 und die übrigen von 516 bis 572 | 3110, 3120, 3121 (5910, 5920, 5921) |

    `--rc` ändert ihn je Steuerschlüssel (`511=eu`), je Automatikkonto (`konto:3125=eu`) oder je Buchung (`2026/402=bau`, Jahr und Buchungsnummer); die Buchung geht vor. Gibt es keinen Vorschlag, etwa bei 501, ist `--rc` nötig. Grundstücksgeschäfte (521 und 522, Kz 73/74) lehnt der Befehl auch mit `--rc` ab.

- Umsatzsteuer vom 01.07. bis 31.12.2020 (16 und 5 %) lehnt der Befehl ab, er rechnet nur mit 19 und 7 %.
- Bei Ist-Versteuerung lehnt der Befehl Umsätze über Debitorenkonten ab: Der Stapel ordnet Zahlungen keinem Umsatz zu, in der Voranmeldung fehlte er. Auch in gemeldete Monate, abgeschlossene Jahre und Jahre davor bucht er nichts.
- Steht im Stapel eine Buchung mit unbekanntem oder nicht eindeutigem Steuerschlüssel, Generalumkehr, Kostenstelle, Personenkonto mit mehr als fünf Stellen, anderer Währung als Euro oder Betrag 0, übernimmt der Befehl nichts und nennt die Buchung.
- Kennung einer Buchung ist Jahr und Buchungsnummer aus der Beleginfo, sonst die Buchungs-GUID, sonst die Zeile; ein zweiter Lauf legt nichts doppelt an, auch wenn inzwischen Beleglinks dazukamen. Weicht eine gebuchte Buchung sonst ab, lehnt der Befehl den Stapel ab. Beleginfo und Belegfelder bleiben im Importdatensatz der Buchung erhalten.

## Zahlungen, Journal und EÜR

- **Rechnungen** werden nicht neu ausgestellt und erzeugen keine Erlösbuchung; Bankumsätze entstehen nicht.
- **Buchungen** zählen für Voranmeldung und Umsatzsteuererklärung nach Konto und Steuerschlüssel, ohne die [Umbuchung der Steuerkonten im Abschluss](umsatzsteuer.md#umbuchung-der-steuerkonten-im-abschluss), auch in den Monaten vor einem Umzug mitten im Jahr. Im Einzelunternehmen zählt eine offene Forderung oder Verbindlichkeit in der EÜR erst mit ihrer Zahlung ([EÜR](auswertungen.md#eür-nach-zufluss-und-abfluss)), ein Zahlungseingang im Folgejahr erst dort ([§ 11 EStG](https://www.gesetze-im-internet.de/estg/__11.html)). Bei Anlagenrechnungen zählt die gezahlte Vorsteuer, die Anschaffung wirkt über die [AfA](anlagen.md) ([§ 9b Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__9b.html)).
- **Zahlungen auf einen offenen Posten** tragen in `settles` die `externalId` der ursprünglichen Buchung, auch aus einem früheren Paket; jede gleicht genau einen Posten aus, Sammelzahlungen teilst du auf. Zahlungen ohne Bezug nennt der Abgleich ungeklärt; den Bezug kannst du mit `settlements` nachreichen. Als Zahlung erkennt der Abgleich Buchungen gegen Kasse, Bank, die Verrechnungskonten der [Zahlungsdienstleister](bank-zahlungsdienstleister.md) und [Kreditkarten](bank.md#kreditkarte), die Kreditkartenabrechnung (SKR03 1730, SKR04 3610), Geldtransit, Privatkonten und das Gesellschafter-Verrechnungskonto.
- **Offene Rechnungen aus dem Vorjahr** übernimmst du bei EÜR am besten mit ihrer ursprünglichen Buchung samt Datum statt als [Saldenvortrag](auswertungen.md#saldenvortrag-im-übernommenen-journal): Nur dann kennt die EÜR immer Erlös, Aufwand und Steuer.
- **Debitoren und Kreditoren:** Statt auf Forderungen (SKR03 1400, SKR04 1200) oder Verbindlichkeiten (SKR03 1600, SKR04 3300) darf ein offener Posten auf einem fünfstelligen Personenkonto stehen, Debitoren 10000 bis 69999, Kreditoren 70000 bis 99999 ([DATEV-Kontenrahmen SKR 03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf) bzw. [SKR 04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf) 2026, jeweils S. 36). Haben behandelt ihn wie auf dem Sammelkonto: Die EÜR, bei Ist-Versteuerung die Umsatzsteuer und der [Gesamtumsatz](auswertungen.md#gesamtumsatz-nach--19-ustg) zählen mit der Zahlung. Die Zahlung mit `settles` muss über dasselbe Personenkonto buchen, sonst lehnt der Import das Paket ab („Zahlungsbezug ungültig“). Im [DATEV-Export](exporte.md#personenkonten) steht die Nummer aus dem Paket.
- **Bezahlt ohne Nachweis:** Ein Bezahlt-Status aus dem Quellprogramm ist kein Zahlungsnachweis. Fehlende Nachweise stehen als ungeklärt da; ein geschätztes Datum wird kein Zahlungsbeleg.
- **Erfolgskonten ohne Zeile der EÜR:** Im Einzelunternehmen und in der GbR braucht jedes Erfolgskonto einer Buchung eine Zeile der EÜR, wie bei der [freien Buchung](buchhaltung.md#manuelle-und-freie-buchungen). Sonst lehnt der Import das Paket ab und nennt Konto und `externalId`, etwa „Konto 4957 hat keine Zeile in der EÜR (Quellbuchung abschluss-12)“; die Quelle bucht dann um. Ein [eigenes Konto](buchhaltung.md#eigene-konten) hat die Zeile seiner Elternkategorie. Ausgenommen sind Ausbuchungen auf die Konten für Skonto und Forderungsverlust, die Haben selbst bucht (SKR03 8730, 3730, 2400; SKR04 4730, 5730, 6930). Bei GmbH und UG zählen die [Auswertungen](auswertungen.md#was-zählt) solche Buchungen nach dem GuV-Posten des Kontos.

Haben verhindert doppelte Posten:

- Gibt es Originalbuchungen derselben Quelle, bleibt die Übernahme offener Posten bis zum Abgleich gesperrt, und umgekehrt.
- Eine Rechnungsnummer, die es in Haben schon gibt, sperrt die Übernahme als offener Posten; das Original im Archiv bleibt.
- Übernommene Kassenbewegungen und Originalrechnungen lassen sich erst stornieren, wenn die Originalbuchungen abgestimmt sind.

Nicht als offener Posten übernommen werden Photovoltaik-Lieferungen (Kz 87), OSS-Umsätze, stornierte Originale, Originale ohne Fälligkeit, Rechnungen mit widersprüchlicher Steuer und bei Ist-Versteuerung Leistungen ins Drittland und Bauleistungen nach § 13b (Haben meldet sie mit der Rechnung, das Quellprogramm hätte sie erst mit der Zahlung gemeldet). Sie bleiben im Archiv; erfasse sie von Hand.

## Paketformat

Das verbindliche Schema steht in `apps/web/src/server/modules/datenimport/external-schema.ts`. Beträge sind ganze Cent, Steuersätze Basispunkte, Daten ISO-Daten. Ein Eintrag ist eindeutig durch `source`, Art und `externalId`; die Belegnummer ist kein Dublettenschlüssel. `pdfSha256` ist die Prüfsumme des PDFs.

```json
{
  "version": 2,
  "source": "Beispielprogramm",
  "kontenrahmen": "SKR03",
  "entries": [{
    "kind": "invoice", "type": "invoice", "direction": "einnahme",
    "externalId": "rechnung-42", "number": "10042",
    "date": "2026-01-03", "dueDate": "2026-01-17",
    "contactId": null, "contactName": "Beispielkunde", "currency": "EUR",
    "net": 100000, "tax": 0, "gross": 100000,
    "taxes": [{ "rate": 0, "net": 100000, "tax": 0 }],
    "taxType": "vatfree", "status": "open", "payment": null,
    "pdfSha256": "0000000000000000000000000000000000000000000000000000000000000000"
  }]
}
```

Ausgangsrechnungen mit `"contactId": null` erhalten ihren Kunden beim [Übernehmen der offenen Posten](umzug.md#schritt-3-offene-posten-übernehmen).

Für eine Rechnung mit Zahlungseingang enthält `payment` den offenen Rest `openAmount`, ein nur bei vollständig belegtem Ausgleich gesetztes `paidDate` und `items` aus `date`, `amount`, `evidence` und optional `account`. Ein Bezahlt-Status ohne Nachweis ist `status: "paid"` mit `openAmount: 0`, `paidDate: null` und leeren `items`.

Weitere Arten sind `kind: "quote"` für Angebote, Auftragsbestätigungen und Lieferscheine und `kind: "journal"` für Buchungen mit Zeilen aus Konto, Soll, Haben und gegebenenfalls Steuerschlüssel. Die Steuerart `taxType` einer Rechnung bestimmt Erlöskonto, Voranmeldung und spätere Zahlungen:

| `taxType` | Behandlung in Haben | Voranmeldung |
| --- | --- | --- |
| `net`, `gross`, `vatfree` | regulär | Kz 81 bzw. 86; 0 % ohne Kennzahl ([Wie gebucht wird](umzug.md#wie-gebucht-wird)) |
| `thirdPartyCountryDelivery` | Ausfuhrlieferung | Kz 43 |
| `thirdPartyCountryService` | Leistung ins Drittland | Kz 45 |
| `intraCommunitySupply` | innergemeinschaftliche Lieferung | Kz 41 |
| `externalService13b` | Reverse Charge, Leistung ins EU-Ausland | Kz 21 |
| `constructionService13b` | Bauleistung im Inland, Kunde schuldet die Steuer (§ 13b Abs. 5 UStG) | Kz 60 |

Eine Buchung kann mit `beleg` auf ihren Beleg verweisen, etwa nach Belegfeld 1 eines DATEV-Stapels: `"beleg": "eingang-17"` nennt die `externalId` (nicht die Belegnummer) eines `invoice`-Eintrags derselben Quelle aus demselben oder einem früheren Paket; Belege aus dem Abruf von sevDesk oder Lexoffice erreicht er nicht. Journal, Kontenblatt und Archiv [verlinken](buchhaltung.md#die-seite-buchungen) dann Buchung und Beleg in beide Richtungen. Einen unbekannten Verweis weist `--anwenden` ab und nennt die Buchung. Einer übernommenen Buchung lässt sich kein Verweis nachträglich geben, sie gälte als verändert; Belege deshalb mit oder vor ihren Buchungen übernehmen.
