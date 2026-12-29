---
title: "Lohnsteuerbescheinigung übermitteln und ausdrucken"
description: >-
  Die elektronische Lohnsteuerbescheinigung: Frist, Werte je Zeile, Übermittlung bis 2025 und ab 2026,
  Ausdruck, Korrektur und Storno.
---

# Lohnsteuerbescheinigung

Nach dem Abschluss des Lohnkontos, am Ende des Jahres oder mit dem Austritt, übermittelt der Arbeitgeber für jeden Arbeitnehmer die elektronische Lohnsteuerbescheinigung (§ 41b Abs. 1 EStG) und gibt ihm einen Ausdruck nach amtlichem Muster.

Übermitteln musst du bis zum letzten Tag im Februar des Folgejahres (§ 93c Abs. 1 Nr. 1 AO; fällt er auf ein Wochenende, der nächste Werktag).

**Lohnsteuerbescheinigungen** in der Mitarbeiterliste unter **Personal › Lohn** führt zur Seite des Jahres.

**Werte:** Haben nimmt sie aus den festgeschriebenen, nicht stornierten Abrechnungen des Jahres (Lohnzahlungszeitraum, § 38a Abs. 1 Satz 2 EStG). Die Seite zeigt sie mit den Zeilen des Musters; das ist zugleich die Ausfüllliste für Mein ELSTER:

| Zeile | Inhalt | Aus den Abrechnungen |
| --- | --- | --- |
| 1 | Bescheinigungszeitraum | Eintritt bzw. 1. Januar bis Austritt bzw. 31. Dezember |
| 3 | Bruttoarbeitslohn | steuerpflichtiger Arbeitslohn |
| 4 bis 6 | Lohnsteuer, Soli, Kirchensteuer des Arbeitnehmers | einbehaltene Beträge |
| 22a, 23a | Arbeitgeber- und Arbeitnehmeranteil zur Rentenversicherung | Anteile aus früheren Abrechnungen |
| 25 bis 27 | Arbeitnehmerbeiträge zur Kranken- (mit Zusatzbeitrag), Pflege- und Arbeitslosenversicherung | Anteile aus früheren Abrechnungen |
| 28 (2025) | Private Basiskranken- und Pflege-Pflichtversicherung des Geschäftsführers | Summe der Monatsbeträge aus dem Lohnsteuerabzug. Für Monate mit höherer [Mindestvorsorgepauschale](https://ao.bundesfinanzministerium.de/lsth/2025/B-Anhaenge/Anhang-23/I/inhalt.html) zählt diese. |
| links | Steuerklasse, Kinderfreibeträge und Kirchensteuermerkmal | Stand der letzten Abrechnung, Änderungen im Jahr mit Datum |
| links (ab 2026) | Privater Basisbeitrag im Monat | Betrag der letzten Abrechnung |

Der Gesellschafter-Geschäftsführer ohne Sozialversicherung hat keine Beiträge in den Zeilen 22 bis 27: Seine Kranken- und Pflegeversicherung zahlt er selbst, einen Zuschuss rechnet Haben nicht.

Die Identifikation läuft über die Steuer-ID; die eTIN gibt es seit 2023 nicht mehr (§ 41b Abs. 2 EStG). Als Personalnummer steht die Personalnummer aus Haben auf der Bescheinigung.

**Wann sie fertig ist:** Für jeden Monat der Beschäftigung im Jahr braucht es eine festgeschriebene Abrechnung, bearbeitbare Entwürfe dürfen keine mehr offen sein, und das Lohnkonto muss abgeschlossen sein: nach dem 31. Dezember oder nach dem Austritt. Bis dahin steht der Grund an der Karte des Mitarbeiters.

| Stand | Bedeutung |
| --- | --- |
| keine Bescheinigung | Nur Minijob mit Pauschsteuer: pauschal besteuerter Arbeitslohn wird nicht bescheinigt (§ 41b Abs. 6 EStG) |
| noch nicht fertig | Lohnkonto noch nicht abgeschlossen, ein Monat ohne festgeschriebene Abrechnung oder ein bearbeitbarer Entwurf |
| nicht unterstützt | Ein Fall, den Haben nicht sicher bescheinigt, siehe unten |
| bereit zur Übermittlung | Die Werte stehen fest |
| übermittelt | Die zuletzt übermittelte Bescheinigung passt zu den Abrechnungen |
| Korrektur nötig | Seit der Übermittlung ergeben die Abrechnungen andere Werte, etwa nach einem Storno |
| storniert | Die zuletzt übermittelte Bescheinigung ist storniert; danach lässt sich eine neue übermitteln |

**Nicht unterstützt** sind außer dem, was Haben schon [bei der Abrechnung](lohn.md#was-haben-abrechnet) nicht rechnet:

- Monate ohne Arbeitslohn (Großbuchstabe U),
- ein Wechsel zwischen Minijob mit Pauschsteuer und Lohnsteuer nach den ELStAM im selben Jahr,
- Eintritt oder Austritt im Lauf eines Monats,
- bei früheren Abrechnungen sozialversicherungspflichtig Beschäftigter ein Entgelt über der Beitragsbemessungsgrenze der Krankenversicherung, weil dann andere Regeln für die Zeilen 24 bis 26 gelten,
- Lohn, der als sonstiger Bezug eines anderen Jahres gilt, wie [bei der Anmeldung](lohn-steueranmeldung.md#nicht-unterstützt).

## Übermitteln

Für 2025 übermittelst du die Bescheinigung in Haben über ERiC. Ab 2026 gibst du sie in Mein ELSTER ab. Die Schnittstelle dafür liegt nicht im ERiC-Paket (ERiC-Entwicklerhandbuch, Kap. 9.8). Haben liefert die Werte:

1. In Mein ELSTER das Formular **Lohnsteuerbescheinigung (Neu / Korrektur) ab 2026** öffnen und die Werte von der Seite eintragen.
2. Absenden und aus der Bestätigung Tag und Transferticket notieren.
3. In Haben an der Karte des Mitarbeiters **Übermittlung vermerken** mit Tag und Transferticket. Haben hält fest, was es beim Vermerk hat: die Werte, die [Firmendaten](einrichtung-firmendaten.md#firmendaten) und die Angaben zur Person aus der letzten festgeschriebenen Abrechnung des Jahres.

    Prüfe vor dem Vermerk, ob das zu deinem Eintrag in Mein ELSTER passt; der Vermerk lässt sich danach nicht ändern.

## Ausdruck

**Entwurf des Ausdrucks (PDF)** zeigt die Werte vor der Übermittlung, quer mit „Entwurf“ beschriftet.

Nach der Übermittlung oder dem Vermerk gibst du dem Arbeitnehmer den **Ausdruck für den Arbeitnehmer** mit Tag der Übermittlung und Transferticket (§ 41b Abs. 1 Satz 3 EStG).

Die Datei heißt `Lohnsteuerbescheinigung-<Jahr>-<Vorname>-<Nachname>-<Firma>.pdf`, mit den Namen von Person und Firma, die auch im Ausdruck stehen, selbst wenn eine davon inzwischen anders heißt; ein Entwurf endet auf `-Entwurf.pdf`, ohne die Firma.

## Korrektur und Storno

- **Korrektur:** Wird eine Abrechnung des Jahres nach der Übermittlung storniert und neu festgeschrieben, steht die Bescheinigung auf „Korrektur nötig“.

    Nach Ablauf der Frist ist eine Korrektur nur für falsch übermittelte Daten gedacht. Den Lohnsteuerabzug selbst darf der Arbeitgeber nach der Übermittlung nicht mehr ändern (§ 41c Abs. 3 Satz 1 EStG).
- **Stornierung:** für Bescheinigungen, die nie hätten übermittelt werden dürfen, etwa für den falschen Arbeitnehmer (§ 93c Abs. 3 AO).

Hast du die Bescheinigung über Haben gesendet, sendest du auch die Korrektur oder Stornierung direkt in Haben. Hast du sie in Mein ELSTER abgegeben, korrigierst oder stornierst du sie dort und vermerkst in Haben den Tag und das Transferticket.

Eine Korrektur und eine neue Bescheinigung nach einem Storno halten die Angaben fest wie der erste Vermerk, ein Storno die der stornierten Bescheinigung.

Jede Übermittlung, jeder Vermerk und jede Prüfung steht im Verlauf der Karte. Die Einträge lassen sich nicht ändern oder löschen und stehen im Änderungsprotokoll.

In den [Fristen](fristen.md) steht die Lohnsteuerbescheinigung je Jahr, bis für jeden Arbeitnehmer eine passende übermittelt oder sie storniert ist.

Das Finanzamt, an das die Lohnsteuer abgeführt wird, steht auf der Bescheinigung; Haben nimmt es aus den [Firmendaten](einrichtung-firmendaten.md#firmendaten).
