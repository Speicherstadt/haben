---
title: "Entscheidung: Privatanteil einer Abrechnung bucht als Entnahme"
description: >-
  Entscheidung zu #3005: Der Betrag einer Abrechnung bleibt der Saldo, ein Privatanteil der Kostensumme geht als Entnahme
  vom Aufwand ab, und die Vorsteuer trägt nur der betriebliche Teil.
---

# Entscheidung: Privatanteil einer Abrechnung bucht als Entnahme

**Status:** umgesetzt (#3005); Festlegung Habens, dem Maintainer am 14.12.2026 vorgelegt, Korrekturen ziehen nach.
**Bezug:** [Abrechnung über einen Zeitraum bucht die Differenz](abrechnung-zeitraum.md), [Rundung des Privatanteils](privatanteil-rundung.md), [Fläche an der Entnahme](positionen-allocation.md), [Belege: Abrechnung über einen Zeitraum](../belege.md#abrechnung-über-einen-zeitraum), [#3005](https://github.com/Speicherstadt/haben/issues/3005).
**Schließt:** den offenen Punkt „Privatanteil einer Abrechnung“ in [Abrechnung über einen Zeitraum bucht die Differenz](abrechnung-zeitraum.md).

**Anlass:** Die Aufstellung einer Abrechnung über einen Zeitraum kann einen Privatanteil tragen, nach Prozent oder nach Fläche. Gebucht wird nach [Abrechnung über einen Zeitraum bucht die Differenz](abrechnung-zeitraum.md) die Differenz aus Aufwand und Zahlungen, der Betrag ist der Saldo. Blieb der Privatanteil dort stehen, zählte der private Teil der Kosten als Betriebsausgabe und zog Vorsteuer; ihn von der Differenz abzuziehen buchte einen Betrag, den der Beleg nicht ausweist und der nicht vom Konto kommt. Bis dahin hielt das Buchen mit einem Sperrgrund an.

**Entscheidung:** **Die Differenz wird unverändert gebucht — der Betrag des Belegs bleibt der Saldo —, der Privatanteil der Kostensumme geht als Entnahme vom Aufwand ab, und die Vorsteuer trägt nur der betriebliche Teil.**

- **Der Betrag bleibt der Saldo.** Ein Guthaben bucht negativ, eine Nachzahlung positiv; um den Privatanteil wird er nicht gekürzt. Eine Abrechnung ist eine Rechnung aus mehreren Dokumenten ([§ 31 Abs. 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html), UStAE 14.1 Abs. 1 Satz 2), und der Saldo ist ihr Entgelt. Die Buchung bleibt nachvollziehbar ([§ 145 Abs. 1](https://www.gesetze-im-internet.de/ao_1977/__145.html), [§ 239 Abs. 2 AO](https://www.gesetze-im-internet.de/ao_1977/__239.html)); das Konto bewegt den Saldo.
- **Die Entnahme kommt von den Kosten, nicht von der Differenz.** Der private Teil ist keine Betriebsausgabe ([§ 4 Abs. 4](https://www.gesetze-im-internet.de/estg/__4.html), [§ 12 Nr. 1 Satz 1 EStG](https://www.gesetze-im-internet.de/estg/__12.html)) und mindert deshalb den Aufwand. Gebucht wird die Entnahme in der Höhe, die die Aufstellung ausweist (Brutto der Entnahmen, je Satz). Bei einem Guthaben ist sie größer als der Belegbetrag; die Aufwandzeile steht dann im Haben. Gebucht wird sie über `privatteil(doc, positionen)` in `belege/belegbuchung.ts`.
- **Vorsteuer nur auf den betrieblichen Teil.** Abziehbar ist die Vorsteuer für Leistungen für das Unternehmen ([§ 15 Abs. 1 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)); für die Aufteilung gilt [§ 15 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html) mit sachgerechter Schätzung nach UStAE 15.2c Abs. 2 und 8, sinngemäß wie UStAE 15.16 Abs. 4. Der private Teil der Steuer geht in die Entnahme.
- **Je Steuersatz.** Die Entnahme steht als eine Zeile auf den Privatentnahmen; die Beträge je Satz mindern Aufwand und Vorsteuer nach demselben Verhältnis. Die Regel der Entnahme (Brutto gerundet, Steuer der Entnahme aus der Steuer der Position, Netto als Rest) bleibt [Rundung des Privatanteils](privatanteil-rundung.md); die Fläche bleibt [Fläche an der Entnahme](positionen-allocation.md).
- **Privat bezahlt ändert nichts.** Die Vorauszahlungen stehen als Aufwand in den Büchern, gleich ob von der Bank oder als Einlage. Die Entnahme bleibt dieselbe, nur die Gegenbuchung wechselt: statt Verbindlichkeiten das Privatkonto, bei einem Guthaben mit umgekehrtem Vorzeichen.
- **In GmbH und UG hält das Buchen weiter an.** Privat Genutztes ist dort Arbeitslohn oder verdeckte Gewinnausschüttung, keine Entnahme. Auch mehrere Kategorien in einer Abrechnung halten weiter an; das regelt [Abrechnung über einen Zeitraum bucht die Differenz](abrechnung-zeitraum.md).

**Was die Quellen nicht hergeben:** Keine der Fundstellen entscheidet, ob eine Abrechnung ihren Saldo um den Privatanteil kürzt. § 31 Abs. 1 UStDV regelt den Inhalt der Rechnung, § 11 EStG den Zeitpunkt der Ausgabe, § 15 UStG die Vorsteuer — nicht den Aufwand einer Abrechnung. Die GoBD (BMF-Schreiben vom 28.11.2019) sagen zur Frage nichts. Die Zuordnung ist eine Festlegung Habens, keine gesetzlich entschiedene.

**Gegenrechnung** (erfundene Beträge): Kostensumme 1.190,00 € brutto (1.000,00 € und 190,00 € USt zu 19 %), Privatanteil 20 % = 238,00 € (200,00 € und 38,00 €), Vorauszahlungen 833,00 € (700,00 € und 133,00 €) als Ausgabe gebucht. Die Differenz beträgt 357,00 € (300,00 € und 57,00 €).

| Weg | Journal | Aufwand EÜR | Vorsteuer |
| --- | --- | --- | --- |
| A: Differenz unverändert, Privatanteil nur auf der Aufstellung | Aufwand 300,00 / Vorsteuer 57,00 an Bank 357,00 | 1.000,00 (richtig 800,00) | 190,00 (richtig 152,00) |
| B: Differenz um den privaten Anteil gekürzt | Aufwand 100,00 / Vorsteuer 19,00 an Bank 119,00 | 800,00 | 152,00 |
| C: Differenz unverändert, Aufwand um den Privatanteil getrennt (diese Entscheidung) | Aufwand 100,00 / Vorsteuer 19,00 / Privatentnahmen 238,00 an Bank 357,00 | 800,00 | 152,00 |

A lässt 20 % der Kosten als Betriebsausgabe stehen; B trifft Aufwand und Vorsteuer, bucht aber einen Betrag, den der Beleg nicht ausweist. C trifft beides, und der Betrag bleibt der Saldo. Die Aufwandzeile ist in C der betriebliche Rest: (1 − p) × Kostensumme − Vorauszahlungen, also 800,00 − 700,00.

**Verworfene Wege:**

- **Die Differenz um den privaten Anteil kürzen.** Sie träfe Aufwand und Vorsteuer, buchte aber einen Betrag, den weder der Beleg ausweist noch das Konto bewegt; der Abgleich ginge nicht auf.
- **Die Sperre behalten und den Fall über zwei Belege lösen.** Der zweite Beleg hätte keinen eigenen Zahlungsvorgang, und der Nutzer müsste den Saldo von Hand kürzen.

**Folgen:**

- Keine Migration: `documents.abrechnung` (0485) trägt Saldo und Kostensumme, `document_amounts` trägt weiter die Differenz, die Entnahme steht im Journal.
- Die Sperre in `abrechnungKontierung` (`belege/buchungsreife.ts`) fällt für den Privatanteil; sie bleibt für mehrere Kategorien und für GmbH und UG.
- `positionenDerAbrechnung` gibt den Positionen einer Abrechnung die Steuer ihres eigenen Netto: Ohne sie ließ sich eine Entnahme nach Fläche zu 19 % nicht speichern und die Vorsteuer nicht kürzen. Die Differenz teilt sich dadurch im Verhältnis des Brutto der Kosten.
- „So wird gebucht“ zeigt die Entnahme als Zeile; die Rückfrage **Beleg buchen?** nennt den Saldo statt der Kostensumme; die Summenzeile unter den Positionen nennt, wie viel betrieblich bleibt und wie viel als Entnahme gebucht wird.
- Für gewöhnliche Belege ändert sich nichts; dort gilt [Belege aus Positionen](belege-positionen.md).
