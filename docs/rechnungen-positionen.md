---
title: "Rechnungspositionen: Felder und Kaution"
description: >-
  Positionen auf der Rechnung erfassen: Menge, Einheit, Rabatt und Steuersatz, Kostenstellen und Erlöskonten sowie eine Kaution ohne Umsatzsteuer.
---

# Positionen und Kaution

Positionen erfasst du im [Rechnungseditor](rechnungen.md#so-gehst-du-vor). **Position hinzufügen** übernimmt Einheit und Steuersatz der letzten Zeile.

## Felder einer Position

| Feld | Werte |
| --- | --- |
| Bezeichnung | Name der Position, eine Zeile, z. B. `Beratung Softwarearchitektur`. Pflicht. |
| Beschreibung | Über **Beschreibung ergänzen**: mehrzeiliger Text zur Position, bis 2000 Zeichen, im PDF kleiner unter der Bezeichnung. |
| Art.-Nr. | Optional, bis 50 Zeichen, kommt aus dem [Artikelkatalog](rechnungen-artikel.md#artikelkatalog) mit. [Anzeige im PDF](#artikelnummer-im-pdf). |
| Menge | Bis zu drei Nachkommastellen, z. B. `0,5` oder `152`. Größer als null. |
| Einheit | `Std.`, `Tag`, `Monat`, `Stk.`, `Psch.`, `km` und die [eigenen Einheiten](rechnungen-artikel.md#eigene-einheiten) |
| Einzelpreis | z. B. `95,00`. Für einen Nachlass nimm den [Rabatt](rechnungen-gliederung.md#rabatte). [Preis 0,00](#preis-000). |
| Rabatt | Optional, als Prozent (`5 %`) oder Betrag (`30`). |
| Steuersatz | 19 %, 7 % oder 0 %; im [One-Stop-Shop](rechnungen-eu-privatkunden.md#rechnung-mit-der-steuer-des-kundenlands) die Sätze des Verbrauchslands |
| Kosten für § 35a EStG | Nur mit Haken, siehe [Kosten für § 35a](#kosten-für--35a-estg). |

### Artikelnummer im PDF

Im PDF steht sie als eigene Spalte, wenn eine Position eine Nummer hat; der Schalter **Artikelnummer** unter [Gestaltung](beleggestaltung-logo.md#logo-und-blatt) blendet sie aus.

### Preis 0,00

Auch `0,00` geht, etwa für eine kostenlose Lieferung; der Editor weist darauf hin, falls der Preis vergessen ist.

### Kosten für § 35a EStG

Das Feld gibt es nur mit dem Haken **Anteil der Arbeits-, Maschinen- und Fahrtkosten ausweisen**; bei **Teils Arbeit** mit dem Anteil in Prozent oder als Betrag, siehe [§ 35a EStG](rechnungen-steuerhinweise.md#arbeits--maschinen--und-fahrtkosten--35a-estg).

## Wie gerechnet wird

Der Zeilenbetrag ist Menge mal Einzelpreis, kaufmännisch auf Cent gerundet. Er steht schon, solange die Bezeichnung fehlt, aber blass: Erst eine vollständige Position zählt zur Summe.

Die Umsatzsteuer rechnet Haben nach EN 16931 je Steuersatz auf die Summe der Zeilen, nicht je Zeile.

## Ordnen und duplizieren

Über jeder Position steht eine Linie mit ihrer Nummer. Die Reihenfolge änderst du am Griff davor: ziehen oder anklicken und **Nach oben** bzw. **Nach unten** wählen. Am Ende der Linie stehen das Menü `⋯` und der Mülleimer.

In einer Rechnung, einem Angebot, einer Auftragsbestätigung, einer Vorlage für wiederkehrende Rechnungen und einem Lieferschein ohne Auftragsbestätigung kopierst du eine Position über **⋯ → Duplizieren**.

Die Kopie lässt sich getrennt bearbeiten. Alternativen bleiben bei ihrer Hauptposition. Endet die ursprüngliche Position mit einer Zwischensumme, steht die Kopie dahinter.

## Kostenstellen und Erlöskonten

Sind [Kostenstellen](buchhaltung-kostenstellen.md) eingerichtet, öffne unter den Positionen **Kostenstellen**. Wähle KOST1, KOST2 oder beide als Vorbelegung für neue Positionen.

- **Markenprofil:** Hat das [Markenprofil](beleggestaltung-marken.md#umsatz-je-marke) Kostenstellen, sind sie schon vorbelegt.
- **Bestehende Felder:** Mit **Positionen ohne Zuordnung vorbelegen** übernimmst du die Vorgabe auch in bestehende freie Felder.
- **Je Position** kannst du die Zuordnung ändern oder auf **Ohne Kostenstelle** setzen.
- **Archivierte:** Bereits zugeordnete archivierte Kostenstellen bleiben erhalten. Nur aktive Kostenstellen werden vorbelegt.

Die Zuordnung steht im Journal und im DATEV-Buchungsstapel. Bei Anzahlungsanforderungen erfolgt sie an der Schlussleistung. Beim [Rechnungsaustausch](rechnungen-korrigieren.md#rechnung-für-dieselbe-leistung-austauschen) bleiben die ursprünglichen Kostenstellen fest.

Bei eingeschalteten [Sphären](buchhaltung-sphaeren.md) braucht jede Position mit Erlös zum Festschreiben eine KOST1 mit Sphäre, Anzahlungen erst an der Schlussrechnung.

Hast du [eigene Erlöskonten](buchhaltung-eigene-konten.md#eigene-erlöskonten) angelegt, wählst du unter **Erlöskonten** je Position das Konto, auf das ihr Erlös gebucht wird.

## Kaution

Verlangst du neben der Leistung eine Kaution, etwa bei der Vermietung, leg sie als eigene Position an und wähle **⋯ → Als Kaution berechnen**.

Sie zählt nur zum Gesamtbetrag: Miete 100,00 € und 19,00 € Umsatzsteuer, dazu 200,00 € Kaution, ergeben 319,00 €.

Als Sicherheit ist sie kein Entgelt für die Leistung ([§ 10 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__10.html)). Haben führt sie deshalb als [Verbindlichkeit](buchhaltung-buchungssaetze.md#rechnung-festschreiben), nicht als Umsatz.

Pfand für Verpackungen gehört dagegen zum Entgelt ([Abschn. 10.1 Abs. 8 UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf)).

### Wo eine Kaution geht

- **Nur** in normalen Rechnungen in Euro neben einer Leistung mit positivem Betrag.
- **Umsatzsteuer:** „Regulär“, „Kleinunternehmer“ oder eine steuerfreie Leistung im Inland.
- **Nicht** in Abschlags- und Schlussrechnungen, Angeboten und wiederkehrenden Rechnungen.

### Was für die Kaution gilt

- **Kein Rabatt:** Auf die Kaution gibt es keinen Rabatt, ein Gesamtrabatt mindert nur die Leistung.
- **Kein Skonto:** Skonto geht mit Kaution nicht: Entferne vorbelegte Stufen; auch **Skonto gewährt** beim [Ausbuchen](rechnungen-ausbuchen.md#rest-ausbuchen) lehnt Haben ab.
- **Teilzahlung:** Sie zählt anteilig für Leistung und Kaution. GmbH und UG führen vor der Leistung nur den gezahlten Teil der Kaution als Verbindlichkeit ([Anzahlungen vor Leistung](buchhaltung-anzahlungen.md)).
- **Storno:** Eine Rechnung mit Kaution lässt sich stornieren und neu ausstellen, aber nicht korrigieren.

In der E-Rechnung steht die Kaution als Position ohne Umsatzsteuer mit dem Grund „Kaution, kein Entgelt (§ 10 Abs. 1 UStG)“, Kategorie E.

Die Kategorie O für nicht steuerbare Beträge darf nach EN 16931 nicht neben anderen stehen (BR-O-11 bis BR-O-14). Die Summe ohne Umsatzsteuer (BT-109) enthält dort die Kaution.

### Rückzahlung

> [!WARNING]
> Haben bucht die Rückzahlung noch nicht, auch nicht die Verrechnung mit einem Schaden ([#1664](https://github.com/Speicherstadt/haben/issues/1664)).

Den Bankumsatz dazu lässt du im [Bankabgleich](bank.md) offen; die Kaution bleibt so lange als Verbindlichkeit stehen.
