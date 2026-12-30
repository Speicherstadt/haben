---
title: "Anlage kaufen: per Beleg ins Verzeichnis"
description: >-
  So entsteht aus der Rechnung eine Anlage, auch mit Zubehör, mehreren Geräten oder späteren Kosten wie Montage
  oder Fracht.
---

# Anschaffung per Beleg

Beim Buchen eines Belegs mit der Kategorie **Anlagegut** bucht Haben den Nettobetrag auf das Anlagekonto statt in den Aufwand:

```
0320 Pkw                    36.000,00   an  1600 Verbindlichkeiten   42.840,00
1576 Vorsteuer 19 %          6.840,00
```

- **Vorsteuer:** zählt wie bei jedem Beleg in der Voranmeldung und, sobald bezahlt, in der EÜR. Der nicht abziehbare Teil gehört zu den Anschaffungskosten.
- **Kaufpreis:** ist keine Ausgabe; er wirkt nur über die AfA.
- **Innergemeinschaftlicher Erwerb:** Es gelten die [Grenzen beim Erwerb aus der EU](belege-erwerb.md#grenzen).

## Was die Anlage übernimmt

Die Anlage übernimmt Datum und Betrag vom Beleg, bei [mehreren Anlagegütern](#mehrere-anlagegüter-auf-einer-rechnung) den Betrag ihrer Positionen. Art und Anlagekonto stehen damit fest.

- **Bis zur ersten gebuchten AfA** kannst du auf der Seite der Anlage noch Abschreibung (außer GWG und Sammelposten), Nutzungsdauer, degressiven Satz und Erinnerungswert ändern; bei degressiver AfA nimmt Haben zuerst den Höchstsatz.
- **Verknüpft:** Von der Anlage führt ein Link zum Beleg und umgekehrt, auch bei nachträglichen Kosten.

Gutschriften zu Anlagen, etwa ein nachträglicher Rabatt, werden nicht unterstützt.

## Nachträgliche Anschaffungskosten

Kosten, die erst nach dem Kauf anfallen und zum selben Gerät gehören, erhöhen dessen Anschaffungskosten ([§ 255 Abs. 1 Satz 2 HGB](https://www.gesetze-im-internet.de/hgb/__255.html)).

Buche die spätere Rechnung mit der Kategorie **Anlagegut** und wähle unter **Kosten gehören zu** die vorhandene Anlage statt **Neues Anlagegut**. Bei mehreren Anlagegütern auf der Rechnung geht das für jedes einzeln.

> [!WARNING]
> Prüfe die Wahl vor dem Buchen: Der Beleg lässt sich nicht stornieren, die Kosten bleiben an der Anlage.

### Was ist es?

Was es ist, entscheidest du, im Zweifel mit der Steuerberatung:

| Die Rechnung ist für | Dann ist es | In Haben |
| --- | --- | --- |
| etwas, das für sich bewertet wird, etwa ein zweites Gerät, auch ein Drucker zum Computer ([BMF vom 30.09.2010](https://esth.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-16/IX/anhang-16-IX.html), Rn. 11) | ein eigenes Wirtschaftsgut | **Neues Anlagegut** |
| Kosten, um das vorhandene Gerät zu erwerben oder betriebsbereit zu machen, etwa Fracht oder Montage, oder ein Teil, das fest eingebaut wird | nachträgliche Anschaffungskosten | vorhandene Anlage wählen |
| Reparatur, Wartung oder Ersatz eines Teils | Erhaltungsaufwand, sofort Ausgabe | eine Kategorie für die Reparatur, bei Ausstattung **Reparatur und Instandhaltung** |

Erweitert der Einbau das Gerät oder verbessert er es wesentlich, können es Herstellungskosten sein ([§ 255 Abs. 2 HGB](https://www.gesetze-im-internet.de/hgb/__255.html)).

Dann ist die Restnutzungsdauer neu zu schätzen (R 7.4 Abs. 9 Satz 1 EStR). Das rechnet Haben nicht, klär es vor dem Buchen mit der Steuerberatung.

### Wirkung auf die AfA

Haben bucht auf das Anlagekonto der Anlage und rechnet ab dem Wirtschaftsjahr des Buchungstags mit den höheren Kosten. Gebuchte AfA bleibt, wie sie ist.

Ist die Anlage [im Bau](anlagen.md#anlage-im-bau), bucht Haben auf das Konto im Bau, und es gibt noch keine AfA. Die Kosten kommen zu den Herstellungskosten, die mit der Fertigstellung umgebucht und ab deren Monat abgeschrieben werden. Die Regeln unten gelten erst für Kosten nach der Fertigstellung.

- **Lineare AfA:** Restbuchwert und neue Kosten verteilen sich auf die restliche Nutzungsdauer, als wären die Kosten am Jahresanfang angefallen (R 7.4 Abs. 9 Satz 3 EStR, [H 7.3 und H 7.4 EStH](https://esth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/3-Gewinn-4-7i/Paragraf-7/inhalt.html)). Die Nutzungsdauer ändert sich nicht.
- **Degressive AfA:** Der Satz gilt für Restbuchwert und neue Kosten zusammen (H 7.3 EStH).
- **GWG:** Spätere Kosten sind im Jahr, in dem sie anfallen, voll Betriebsausgabe (R 6.13 Abs. 4 EStR). Im Jahr der Anschaffung zählt die Summe für die Grenze von 800 €.
- **Sammelposten:** Spätere Kosten kommen in den Sammelposten ihres Jahres und laufen fünf Jahre (R 6.13 Abs. 5 EStR). Im Jahr der Anschaffung zählt die Summe für die Grenze von 1.000 €.

Beispiel: Ein Automat für 3.000,00 € vom Juli 2025 läuft fünf Jahre, die AfA 2025 beträgt 300,00 €. Im November 2026 kommen 600,00 € dazu.

Auf die restlichen 54 Monate verteilen sich 2.700,00 € + 600,00 € = 3.300,00 €, für 2026 also 733,33 €.

### Wann Haben die Buchung ablehnt

- Die AfA des Jahres ist schon gebucht (buche solche Rechnungen vorher).
- Der Buchungstag liegt vor der Anschaffung oder vor dem ersten Tag in Haben; vor diesem gehören die Kosten in den Restbuchwert der Übernahme.
- Die Nutzungsdauer ist abgelaufen oder die Anlage abgegangen; wie du solche Kosten erfasst, klärst du mit der Steuerberatung.
- Der Anlage ist ein Investitionsabzugsbetrag zugeordnet, und sie ist nicht mehr im Bau.
- Sie wird nach der Staffel für Elektrofahrzeuge, mit Sonder-AfA oder mit einem Jahr Nutzungsdauer abgeschrieben, und die Kosten fallen nach dem Jahr der Anschaffung an oder du hast die Anlage übernommen.
- Die Positionen haben eine andere Kostenstelle als die Anlage, oder die Anlage steht auf einem Konto eines früheren Kontenrahmens.
- Die Anlage war im Bau, und der Buchungstag liegt nicht nach ihrer Fertigstellung.

Ist die Anlage noch im Bau, lehnt Haben nur ab, wenn die Kostenstelle eine andere ist, die Anlage auf dem Konto im Bau eines früheren Kontenrahmens steht oder der Buchungstag vor ihren ersten Kosten liegt.

Investitionsabzugsbetrag und nachträgliche Anschaffungskosten gehen an derselben Anlage nicht zusammen, egal in welcher Reihenfolge. Ausgenommen sind die Kosten einer [Anlage im Bau](anlagen.md#anlage-im-bau) bis zu ihrer Fertigstellung. Nach Kosten aus einem späteren Jahr nimmt die Anlage auch keine Sonder-AfA mehr an.

## Mehrere Anlagegüter auf einer Rechnung

Jedes Gerät, das für sich bewertet wird, ist ein eigenes Wirtschaftsgut mit eigener AfA und eigenem Abgang.

Stehen zwei Notebooks auf einer Rechnung, erfasst du je Gerät eine Position mit der Kategorie **Anlagegut** und klickst unter den Positionen auf **Auf mehrere Anlagegüter aufteilen**. Jede Position wird damit ein Anlagegut mit eigenen Angaben.

- **Zubehör zuordnen:** Unter der Position legst du bei **Gehört zu** fest, zu welchem Anlagegut sie zählt, etwa der Arbeitsspeicher zum ersten Notebook. **Weiteres Anlagegut** legt eines für diese Position an.
- **Bezeichnung:** Lässt du sie leer, nimmt Haben den Text der ersten zugeordneten Position, ohne Text den Lieferanten. Schreib bei gleichen Geräten die Seriennummer dazu, etwa „Notebook 14 Zoll, SN 4711“, sonst heißen beide Anlagen gleich.
- **Anschaffungskosten:** Die Summe der zugeordneten Positionen, dazu ihr Teil der nicht abziehbaren Vorsteuer ([§ 9b Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__9b.html)).
- **GWG-Grenze:** Haben prüft sie je Anlagegut; ob es [allein nutzbar](anlagen-gwg.md) ist, entscheidest du ([§ 6 Abs. 2 EStG](https://www.gesetze-im-internet.de/estg/__6.html)).
- **Gemeinsamer Versand:** Gehört er zu mehreren Geräten, teilst du ihn von Hand auf Positionen auf und ordnest jede ihrem Gerät zu.
- **Entfernen:** Die Positionen eines entfernten Anlageguts gehören danach zum ersten.

Beispiel: Notebook A für 1.200,00 € mit Arbeitsspeicher für 100,00 € und Notebook B für 1.200,00 € ergeben zwei Anlagen über 1.300,00 € und 1.200,00 €, zusammen 2.500,00 € netto und 475,00 € Vorsteuer.

Der Beleg bleibt einer, mit einem offenen Posten und einer Zahlung.

### Grenzen beim Aufteilen

- **Nur ein Anlagegut je Beleg** geht bei innergemeinschaftlichem Erwerb, in Fremdwährung und bei einer [Abrechnung über einen Zeitraum](belege-abrechnung.md); dort bucht Haben alle Positionen zusammen.
- **Anschaffungsdatum:** Alle Anlagegüter eines Belegs haben dasselbe, in der Regel das Belegdatum. Einen eigenen Liefertag je Gerät ([§ 9a EStDV](https://www.gesetze-im-internet.de/estdv_1955/__9a.html)) kannst du nicht erfassen.
- **Kostenstelle:** Die Positionen eines Anlageguts brauchen dieselbe.
- **Rabatt auf die ganze Rechnung:** Du verteilst ihn anteilig auf die Positionen; eine Position mit Minus lässt sich nicht buchen.
- **Andere Kategorien** auf derselben Rechnung, etwa Verbrauchsmaterial, erfasst du als eigenen Beleg.
