---
title: "Entscheidung: Abrechnung über einen Zeitraum bucht die Differenz"
description: >-
  Entscheidung zu #3005: Bei einer Abrechnung über einen Zeitraum bleiben die Positionen die Aufstellung der Kosten des
  Zeitraums; gebucht wird die Differenz aus Aufwand und Zahlungen, und die EÜR sieht nur sie.
---

# Entscheidung: Abrechnung über einen Zeitraum bucht die Differenz

**Status:** umgesetzt (#3005).
**Bezug:** [Belege aus Positionen](belege-positionen.md), [Belege: Abrechnung über einen Zeitraum](../belege.md#abrechnung-über-einen-zeitraum), [Datenmodell](../architektur-datenmodell.md), [#3005](https://github.com/Speicherstadt/haben/issues/3005).
**Fortsetzung von:** [Belege aus Positionen](belege-positionen.md). Dort bleibt „gebucht wird die Summe der Positionen“ für den gewöhnlichen Beleg stehen; hier steht die Ausnahme für die Abrechnung.

**Anlass:** Eine Neben-, Betriebs- oder Abschlagsabrechnung stellt die Kosten eines Zeitraums den geleisteten Vorauszahlungen gegenüber. Die Vorauszahlungen sind mit ihren eigenen Belegen schon Aufwand. Nach [Belege aus Positionen](belege-positionen.md) ist jede Kontierung eine Position, und gebucht wird die Summe der Positionen; trüge eine Abrechnung die Kostenzeilen als Positionen und buchte sie, stünde der Zeitraum doppelt in den Büchern. Der Betrag, den eine Abrechnung ausweist, ist der Saldo und nicht die Kostensumme.

**Entscheidung:**

- **Eine Abrechnung ist eine Rechnung aus mehreren Dokumenten** ([§ 31 Abs. 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html), UStAE 14.1 Abs. 1 Satz 2). Gebucht wird die Differenz aus Aufwand und Zahlungen: ein Guthaben als Gutschrift über den negativen Betrag, eine Nachzahlung über den positiven.
- **Die Positionen bleiben die Aufstellung der Kosten des Zeitraums.** Sie tragen Kategorie, Beschreibung, Satz und Privatanteil wie jede andere Position, aber keine Beträge des Belegs; `document_splits` und sein Siegel ändern sich dafür nicht.
- **Die Beträge je Satz tragen die Differenz.** `abrechnungAmounts` (`belege/beleg-eingabe.ts`) teilt sie im Verhältnis der Kosten auf und schreibt sie nach `document_amounts`; gebucht wird von dort. Lässt sie sich nicht aufteilen, hält der Beleg an, statt eine Aufteilung zu raten.
- **Jede Position trägt die Steuer ihres eigenen Netto.** Die Beträge des Belegs sind die Differenz; aus ihnen ist keine Steuer auf die Aufstellung zu verteilen. `positionenDerAbrechnung` rechnet sie deshalb je Position (`taxOf`), eine Entnahme die angegebene. Ohne sie stünde die Aufstellung ohne Steuer da, und die Buchung könnte den privaten Teil der Vorsteuer nicht abziehen.
- **Geprüft wird zweimal, jede Probe gegen ihre eigene Zahl.** Die Positionen gegen die **Kosten des Zeitraums** (`kostensumme`), der Betrag gegen den **Saldo**; beide Proben halten **Buchen** an und nennen beide Zahlen. Der Betrag gehört nie auf die Kostensumme.
- **Die gelesenen Zeilen halten gegen den Aufwand**, nicht gegen die Beträge je Satz (`belegzeilen` in `belege/extraction-positionen.ts`): Die Beträge sind hier die Differenz, die Zeilen die Kosten.
- **Das Vorzeichen kommt aus dem Rechenweg** (Aufwand minus Zahlungen), bei einem Storno umgekehrt (`abrechnungsRichtung`). Es entscheidet auch über den Belegkopf, wenn sich die Betragszeilen zu null summieren (#3062).
- **Gespeichert wird sie in `documents.abrechnung`** mit `aufwand`, `zahlungen`, `saldo`, `kostensumme` und `betrag` (Migration `0485_abrechnung.sql`: jsonb, nullable, ohne Standardwert, damit ältere Siegel gültig bleiben).
- **Nur in Euro.** In einer Fremdwährung verteilte sich die Differenz auf Sätze, deren Beträge laut Beleg in einer anderen Währung stehen; ein solcher Beleg wird abgewiesen.
- **Die EÜR sieht die Differenz, nicht die Aufstellung.** Sie liest die Beträge je Satz aus `document_amounts` und rechnet aus dem Journal (`auswertungen/euer-belege.ts`, `euer-journal.ts`); kein EÜR-Leser liest `document_splits`. Ein Privatanteil der Aufstellung mindert den Aufwand als Entnahme im Journal.
- **Ein Privatanteil der Aufstellung geht als Entnahme vom Aufwand ab.** Gebucht wird weiter die Differenz, der Betrag des Belegs bleibt der Saldo; die Vorsteuer trägt nur der betriebliche Teil ([§ 15 Abs. 1 Satz 1 Nr. 1, Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)), der private Teil ist keine Betriebsausgabe ([§ 4 Abs. 4](https://www.gesetze-im-internet.de/estg/__4.html), [§ 12 Nr. 1 Satz 1 EStG](https://www.gesetze-im-internet.de/estg/__12.html)). Die Entnahme kommt von den **Kosten**, nicht von der Differenz: Bei einem Guthaben ist sie größer als der Belegbetrag, und die Aufwandzeile steht dann im Haben. Gebucht wird sie über `privatteil(doc, positionen)` in `belege/belegbuchung.ts`.
- **Die Fundstellen entscheiden die Zuordnung nicht.** § 31 Abs. 1 UStDV regelt den Inhalt der Rechnung, § 11 EStG den Zeitpunkt der Ausgabe, § 15 UStG die Vorsteuer. Dass der Aufwand um den privaten Teil der Kosten gekürzt und der Saldo trotzdem voll gebucht wird, ist eine Festlegung Habens.

**Nicht entschieden — Buchen hält an** (`abrechnungKontierung` in `belege/buchungsreife.ts`):

- **Mehrere Kategorien in einer Abrechnung.** Die Differenz bucht auf eine Kategorie; mehrere sind ein Beleg je Kategorie.

**Verworfener Weg:** den Betrag auf die Kostensumme setzen und die Kostenzeilen buchen. Dann stünden die Vorauszahlungen ein zweites Mal in den Büchern, und der gebuchte Betrag wäre nicht die Rechnung.

**Folgen:**

- Ein gewöhnlicher Beleg ändert sich nicht; für ihn gilt [Belege aus Positionen](belege-positionen.md) unverändert.
- Die Belegseite zeigt zwei Proben in zwei Blöcken („Kosten des Zeitraums“ und „Betrag laut Abrechnung“); der bekannte Abgleich gegen das Gesamt laut Beleg entfällt bei einer Abrechnung, weil der Betrag aus dem Rechenweg kommt.
- Die Vorauszahlungen bleiben eigene Belege. Wer eine Abrechnung storniert, storniert die Differenz, nicht die Kosten des Zeitraums.
