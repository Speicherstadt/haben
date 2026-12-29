---
title: "Papierkram: Wie Belege und Stammdaten ankommen"
description: >-
  Wie Haben Belege, Zahlungen, Kontakte, Kontoumsätze, Zeiteinträge, Artikel, Angebote und Mahnungen aus dem
  Jahres-ZIP übernimmt.
---

# Was wie ankommt

Das gilt für den [Jahres-Export](papierkram-zip.md#jahres-export) als ZIP.

## Abbildung der Belege

| Papierkram | Haben |
| --- | --- |
| Rechnung (nicht Entwurf) | Archivbeleg, Richtung Einnahme, ID `papierkram-export/invoice/<Rechnungsnr.>` |
| Beleg mit negativem Betrag | Archivbeleg, Richtung Ausgabe, Beträge positiv, ID `papierkram-export/expense/<Belegnummer>` |
| Beleg mit positivem Betrag | Nach der Spalte `Kategorien`, siehe [Belege, die keine Ausgabe sind](#belege-die-keine-ausgabe-sind): Einnahme, Zufluss ohne Einfluss auf Einnahmen und Ausgaben, sonst Gutschrift eines Lieferanten (Ausgabe, Beträge negativ) |
| `Typ` Abschlag/Anzahlung | `downpaymentinvoice` |
| Netto und USt. (das CSV nennt keinen Satz) | Steuersatz 19, 7, 16 oder 5 %, wenn die USt. auf einen Cent zu genau einem dieser Sätze passt. Passt keiner (mehrere Sätze in einem Beleg) oder passen bei wenigen Cent mehrere, bleibt USt. ÷ Netto, und der Beleg ist bei der Übernahme zu prüfen. Ohne USt. 0 %, ebenso wenn die USt. ein anderes Vorzeichen hat als das Netto oder es übersteigt. Schon importierte Belege behalten ihren Satz |
| Status bezahlt / `paid` | Zahlungsstand `balanced` |
| `partially_paid` bzw. mehrere Zahlungszeilen | `partlyPaid`, offener Rest = \|Brutto\| − Summe \|Zahlungen\| |
| Beleg `canceled` oder `deleted`, Rechnung „Storniert“ | Beleg `voided`, Zahlungsstand `cancelled`, nichts offen; Zahlung und Stornozeile bleiben am Beleg sichtbar. Unter „Offene Posten übernehmen“ steht er gesperrt mit „Original storniert“, auch ohne Zahlungszeilen und auch, wenn 0.18.0 ihn als offen importiert hat: [nichts zu tun](umzug-offene-posten.md#was-nicht-übernommen-wird). Ist er nach dem Stichtag ausgestellt, steht dort stattdessen „nach dem Stichtag ausgestellt“; auch dann ist nichts zu tun |
| `Typ` „Stornorechnung“ | Wie das stornierte Original `voided` mit Zahlungsstand `cancelled`: Im [Abgleich je Jahr](umzug-abgleich.md#schritt-5-abgleich-je-jahr) zählen beide nicht, die Einnahmen stimmen auch, wenn Original und Stornorechnung in verschiedenen Jahres-ZIPs liegen. Die Belegliste zeigt beide. Eine Gutschrift mit anderem `Typ` zählt weiter |
| Privatanteil, Herkunftsort | Rohdaten / Bemerkung; **keine** Privatanteil-Buchung |
| Kategorie | Bemerkung und Einordnung, siehe [Belege, die keine Ausgabe sind](#belege-die-keine-ausgabe-sind) |

## Belege, die keine Ausgabe sind

Papierkram führt unter den Belegen auch Erlöse ohne Rechnung, Zahlungen an das Finanzamt, Privates und Umbuchungen. Der Export nennt dazu nur den Namen der Kategorie. Haben ordnet einen Beleg danach ein, wenn der Name es eindeutig sagt:

| Kategorie nennt | Beispiele | In Haben |
| --- | --- | --- |
| Erlös, Einnahme, Ertrag | „Provisionserlöse“, „Zinsen und ähnliche Erträge“, „Sonstige Einnahme (Erlöse)“ | Positiver Betrag: Einnahme (`salesinvoice`) |
| Umsatzsteuer zusammen mit Vorauszahlung, Erstattung, Nachzahlung, Guthaben, Zahllast oder Vorjahr; Sondervorauszahlung | „Umsatzsteuervorauszahlungen“, „Umsatzsteuer Erstattung frühere Jahre“ | Weder Einnahme noch Ausgabe: Umsatzsteuer an das Finanzamt |
| Privat, Einkommen-, Kirchen-, Zinsabschlag-, Kapitalertragsteuer | „Privatentnahmen allgemein“, „Privateinlagen“, „Zinsabschlagsteuer“ | Weder Einnahme noch Ausgabe: Privat (GmbH und UG: Gesellschafter) |
| Geldtransit, Darlehen, Tilgung | „Geldtransit“ | Weder Einnahme noch Ausgabe |
| Gewerbe- oder Körperschaftsteuer | „Gewerbesteuer Nachzahlung oder Erstattung“ | Einzelunternehmen: zählt im Abgleich als Ausgabe, die Erstattung mindert sie; unter „Offene Posten übernehmen“ gesperrt, weil sie keine Betriebsausgabe ist. GmbH und UG: Steuern vom Einkommen, weder Einnahme noch Ausgabe |
| Alles andere | „Wareneingang“, „Telefon“ | Ausgabe; mit positivem Betrag Gutschrift eines Lieferanten |

- Kosten bleiben Ausgabe, auch wenn der Name Zinsen, ein Darlehen oder Privates nennt („Zinsaufwendungen für Darlehen“), ebenso Vorsteuer, Lohnsteuer, Einfuhrumsatzsteuer, die Steuer nach § 13b UStG und Säumniszuschläge oder Zinsen zur Umsatzsteuer.
- Ein Beleg mit negativem Betrag bleibt Ausgabe, auch mit einer Erlös-Kategorie: Der Name allein bringt keine Ausgabe auf die Einnahme-Seite.
- „Erlöse 19 % Umsatzsteuer“ und „Umsatzsteuerfreie Erlöse“ sind Erlöse; „Steuern vom Einkommen und Ertrag“ ist keiner.
- Bei Ist-Versteuerung zählt eine Einnahme in der Umsatzsteuer je Monat erst mit ihrer Zahlungszeile aus `Zahlungseingaenge.csv`. Ein Beleg mit Status `paid` ohne solche Zeile fehlt dort.
- Stehen mehrere Kategorien an einem Beleg, gilt eine Einordnung nur, wenn jede Kategorie sie ergibt. Der Export nennt keinen Betrag je Kategorie.

    Unter „Offene Posten übernehmen“ ist ein Beleg ohne Umsatzsteuer schon gesperrt, wenn eine der Kategorien Privates, ein Darlehen, Geldtransit, Umsatzsteuer an das Finanzamt oder Steuern vom Einkommen nennt ([Gründe](umzug-offene-posten.md#was-nicht-übernommen-wird)).
- Ein Beleg mit Umsatzsteuer bleibt Einnahme bzw. Ausgabe, auch mit einer privaten Kategorie.
- Was weder Einnahme noch Ausgabe ist, steht im [Abgleich je Jahr](umzug-abgleich.md#schritt-5-abgleich-je-jahr) getrennt mit Zufluss und Abfluss und unter „Offene Posten übernehmen“ gesperrt mit dem Hinweis, wie die Zahlung im Bankabgleich zuzuordnen ist.

    Das gilt auch für Belege, die eine frühere Version importiert hat; eine Erstattung steht bei ihnen als negativer Abfluss statt als Zufluss.
- Der Testlauf nennt bis zu fünf Kategorien der Belege mit positivem Betrag, die Gutschrift eines Lieferanten bleiben; die Erstattung der Gewerbe- oder Körperschaftsteuer fehlt darin, sie ist als Gutschrift richtig.

    Ist ein Erlös darunter, etwa unter einer selbst benannten Kategorie, zählt er in Haben als negative Ausgabe: Der Gewinn stimmt, Einnahmen und Ausgaben sind um den Betrag zu niedrig.
- Belege mit Erlös-Kategorie, die eine Version bis 0.19.1 importiert hat, bleiben Gutschrift eines Lieferanten: Ein erneuter Upload ändert vorhandene Belege nicht.

Prüfe bei ausländischen Steuersätzen den Originalbeleg. Bei 1,37 € netto und 0,27 € USt. erkennt Haben wegen der Toleranz von einem Cent 19 %. Tatsächlich könnten es 20 % sein.

## Zahlungseingänge

Jede Zeile hängt an `Rechnungsnummer` oder `Belegnummer`. Mehrere Zeilen = Teilzahlungen. Fehlt die Zeile, gilt nur der Status bzw. `Zahlung am` / `letztes Bezahldatum` als Stand — **ohne** erfundene Einzelzahlung.

## Kontakte

Aus `Kontakte.csv`: Name, Rolle (Kunde/Lieferant), Nummer, Anschrift, E-Mail, Telefon (wenn syntaktisch gültig), USt-IdNr., IBAN. Landestext → ISO-2 (`Deutschland` → `DE`).

Vorhandene Kontakte: Treffer über Kunden-/Lieferantennummer, sonst eindeutiger Name. Lieferanten nur auf Belegen, die nicht in `Kontakte.csv` stehen, bleiben ohne `contactId` (Name am Beleg).

Steht ein Name mehrfach in `Kontakte.csv`, etwa weil Papierkram Kunde und Lieferant derselben Firma als zwei Zeilen führt:

- **Ein Kontakt**, wenn sich die Zeilen in Kundennummer, Lieferantennummer, USt-IdNr. und IBAN nicht widersprechen: mit beiden Rollen und beiden Nummern. Die erste Zeile gilt, spätere ergänzen leere Felder; die Anschrift kommt als Ganzes aus der ersten Zeile, die eine hat.
- **Je Zeile ein Kontakt**, sobald sich zwei widersprechen, etwa zwei Kunden mit eigener Nummer.
- Der Testlauf nennt die Namen beider Fälle und zählt die Kontakte danach.
- Getrennt angelegte Kontakte findet der nächste Import über ihre Nummer wieder, nicht über den Namen. Eine Zeile ohne Nummer findet er über den Namen am Kontakt ohne Nummer mit derselben USt-IdNr. und IBAN; Zeilen ohne Nummer, die darin gleich sind, teilen sich einen Kontakt.

    Stand der Name schon ohne Nummer in Haben, kommt für jede Zeile mit Nummer ein Kontakt dazu.
- Ein Beleg hängt am ersten gleichnamigen Lieferanten der Datei; Rechnungen, Angebote, Lieferscheine und Mahnungen ohne Kundennummer und Zeiteinträge am ersten gleichnamigen Kunden.

Eine Kundennummer trifft nur Kundennummern, eine Lieferantennummer nur Lieferantennummern: Kunde 31 und Lieferant 31 sind zwei Kontakte.

## Kontoumsätze

Aus `Kontoumsätze.csv` und optional `Bankverbindungen.csv`: alle Zeilen (auch `discarded` und `cleared`) landen in `legacy_bank_transactions` unter der Quelle `papierkram-export` — **nur Archiv**, nicht gebucht und nicht im Bankabgleich (wie die Bankumsätze aus sevDesk). Fehlt das Buchungsdatum, gilt die Valuta; fehlt auch die, lässt der Testlauf die Zeile aus und nennt ihre Zahl. `Bankverbindung-ID` ist die Kontokennung; Name und IBAN kommen aus `Bankverbindungen.csv`.

Fehlt dort die ID-Spalte, ordnet Haben die Konten angenommenerweise in ihrer Zeilenreihenfolge den steigenden Kennungen in den Umsätzen zu, wenn es genauso viele sind, und übernimmt dann nur den Namen, weder IBAN noch Kontoart.

Ohne eigene Umsatz-ID (`Instref`) bildet Haben eine stabile Kennung aus Konto, Datum, Betrag und weiteren Feldern; gleiche Zeilen einer Datei bleiben einzeln und die zweite und jede weitere bekommt eine laufende Nummer (`…-2`, `…-3`).

Im Jahresexport erscheinen sie unter `lexoffice/bankumsaetze.csv`, ohne Tage, die Haben für dasselbe Konto selbst führt (nicht bei Konten aus einer `Bankverbindungen.csv` ohne ID-Spalte).

## Zeiteinträge {#zeiteintraege}

Aus `Zeiteinträge.csv`: Dauer `hh:mm` → Minuten, `Nicht-Abrechenbar` → nicht abrechenbar, Projekt als Freitext. Kunde über den Namen aus `Kontakte.csv` (nach dem Kontaktimport). Stabile Kennung aus Datum, Zeiten, Kunde, Projekt, Dauer und Kommentar — ein zweiter Import aktualisiert offene Einträge statt sie zu verdoppeln.

Haben zwei Zeilen einer Datei dieselbe Kennung (etwa gleiche Zeit mit anderer `Aufgabe` oder `Dienstleistung`), bekommt die zweite und jede weitere Zeile eine laufende Nummer angehängt (`…-2`, `…-3`), und der Testlauf nennt ihre Zahl; ein zweiter Import trifft dieselben Einträge wieder. Die CSV kennzeichnet **nicht**, ob eine Zeit in Papierkram schon abgerechnet war; solche Zeilen können unter Leistungen als offen erscheinen und müssen ggf. von Hand bereinigt werden.

## Artikel {#artikel}

Aus `Waren_oder_Dienstleistungen.csv`: Bezeichnung, Artikelnummer, Beschreibung, Netto-Preis, Einheit (`Stunde` → `Std.`, `1`/leer → `Stk.`), Steuersatz 0/7/19 % (auch als Anteil: `0.19`, `0.07`, `0`). Der Testlauf nennt nicht übernehmbare Artikel mit Grund. Vorhandene Artikel mit gleicher Nummer (sonst gleicher Bezeichnung) bleiben unverändert.

## Angebote und Lieferscheine {#auftraege}

Aus `Angebote.csv` / `Lieferscheine.csv` ins Archiv (`legacy_order_documents`), ohne Buchungswirkung: Angebote als `AN` mit Netto/USt/Brutto, Lieferscheine als `LI` ohne Beträge.

Kennung `papierkram-export/offer/<Nr.>` bzw. `…/delivery/<Nr.>`. Auftragsbestätigungen fehlen im Jahres-ZIP und werden nicht erzeugt. Positionen zu Rechnungen/Belegen liefert der ZIP nicht (nur Summen bzw. Artikelnummern).

## Mahnungen {#mahnungen}

Aus `Mahnungen.csv` ins Archiv (`legacy_dunnings`), keine Forderung und kein Umsatz: Stufe aus `Level`, Verweis auf die gemahnte Rechnung über `papierkram-export/invoice/<Rechnungsnummer>`, Betrag aus `Rechnungsbetrag` (auch englische Schreibweise). Spalte `Rechnungsfirst` ist die Frist der Rechnung (Papierkram-Tippfehler), die Mahnungsfrist steht in `Fälligkeitsdatum`.
