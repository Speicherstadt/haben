---
title: "Rechnung gliedern, Rabatte, Netto oder Brutto"
description: >-
  Überschriften, Textzeilen, Zwischensummen und Paketpreise auf der Rechnung, dazu Rabatte je Position oder gesamt und die Wahl zwischen Netto und Brutto.
---

# Gliederung, Rabatte und Preise

So ordnest du die [Positionen](rechnungen-positionen.md) einer Rechnung, gewährst Nachlässe und wählst den Preismodus.

## Überschriften, Textzeilen, Zwischensummen und Paketpreise

**Überschrift**, **Textzeile** und **Zwischensumme** unter den Positionen hängen eine Überschrift mit neuer Position, einen Text bzw. eine Zwischensumme ans Ende.

Mitten in der Liste gliedert das Menü `⋯` an jeder Position die Rechnung, etwa für ein Paket, das der Kunde nur zusammen bezahlt:

- **Überschrift darüber einfügen:** eine eigene Zeile über der Position, z. B. „Paket Website“. Sie beginnt eine Gruppe; der Griff an der Überschrift verschiebt die ganze Gruppe. Zeigst du auf die Überschrift, umrahmt ein Rahmen, was mitwandert.
- **Textzeile darunter einfügen:** ein [Text zwischen zwei Positionen](#textzeile).
- **Zwischensumme darunter einfügen:** eine Zeile mit der Summe seit der vorigen Zwischensumme, sonst seit der ersten Position; mit [gegliederter Nummerierung](#nummerierung) ab der Überschrift der Gruppe.
- **Preis ausblenden:** Einzelpreis, Betrag und Rabatt der Position bleiben im PDF leer; sie zählt trotzdem in den Summen. Über der Position steht dann „Preis ausgeblendet“.

Der Mülleimer an einer Überschrift, Textzeile oder Zwischensumme entfernt sie wieder, die Positionen bleiben.

### Textzeile

Sie steht ohne Nummer, Menge und Preis, z. B. „Lieferung in zwei Teilen“, bis 2000 Zeichen, mit [Formatierung und Listen](rechnungen-texte.md#fett-kursiv-unterstrichen-und-listen). Je Position geht eine, eine Zwischensumme steht dahinter.

Sie gehört zu ihrer Position und wandert mit ihr; entfernst du die Position, geht sie mit. **Duplizieren** kopiert sie nicht. Leer gelassen steht keine Zeile auf dem Blatt.

### Nummerierung

Mit **Positionen nach Überschriften nummerieren (1, 2.1, 2.2)** zählt Haben gegliedert. Beträge, Umsatzsteuer und Buchung ändern sich durch die Gliederung nicht. Auf dem Lieferschein stehen die Überschriften und Textzeilen, keine Zwischensummen.

### In der E-Rechnung

In der E-Rechnung fasst Haben Positionen ohne Preis zu einer Pauschale zusammen, das PDF zeigt sie einzeln. Das ist zulässig, solange beide dieselben Leistungen und dasselbe Entgelt je Steuersatz nennen ([Abschn. 14c.1 Abs. 4a UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=57), [§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).

Steht eine Position ohne Preis allein in ihrer Pauschale, nennt die E-Rechnung ihren Betrag; das zeigt der Editor an der Position.

Eine Textzeile steht in der E-Rechnung als Hinweis zur Rechnung nach dem Kopftext, mit der Position davor: „Nach Pos. 2: Lieferung in zwei Teilen“. Gehört die Position zu einer Pauschale, steht deren Nummer da, also die ihrer ersten Position.

Eine eigene Position kann die Textzeile dort nicht sein, weil die Norm EN 16931 an jeder Position Menge und Preis verlangt ([XRechnung 3.0.2, Regeln BR-22 und BR-26](https://xeinkauf.de/app/uploads/2024/07/XRechnung-v3.0.2.pdf#page=75)).

## Nettopreise oder Bruttopreise

Zwischen Unternehmen sind Nettopreise üblich, das ist die Vorgabe.

Wer an Verbraucher verkauft, nennt Endpreise inklusive Umsatzsteuer, z. B. 9,80 € für einen Fotoabzug, die netto oft nicht centgenau zu treffen sind. Mit **Brutto** rechts über den Positionen gibst du die Endpreise direkt ein.

| | Netto (Vorgabe) | Brutto |
| --- | --- | --- |
| Einzelpreis | ohne Umsatzsteuer | mit Umsatzsteuer |
| Berechnung | Summe netto je Steuersatz, Umsatzsteuer darauf | Summe brutto je Steuersatz, Umsatzsteuer daraus herausgerechnet (bei 19 % brutto × 19/119), Netto ist die Differenz |
| Letzte Spalte in Vorschau und PDF | Netto | Brutto |
| Summenblock | Summe netto, Umsatzsteuer je Satz, Gesamtbetrag | Gesamtbetrag (inkl. USt), darunter „darin enthalten“ Netto und Umsatzsteuer je Satz |

- **Centgenau:** Der Gesamtbetrag stimmt auf den Cent mit den Endpreisen überein; die Steuer kann einen Cent von der Summe der einzelnen Zeilen abweichen, wie EN 16931 es vorsieht.
- **Nur „Regulär“:** Bruttopreise gibt es nur bei „Regulär“. Bei Belegen ohne Umsatzsteuer (Kleinunternehmer, Reverse Charge, Ausfuhr usw.) entfallen „netto“ und „brutto“ auch im Editor und in den Angaben des Belegs: Dort stehen **Einzelpreis**, **Betrag** und **Gesamtbetrag**, im Feld **USt** „–“ statt „0 %“.
- **Wechsel:** Den Preismodus zu wechseln rechnet die eingegebenen Preise nicht um.
- **Übernahme:** Storno, Korrektur, Rechnungen aus Angebot oder Vorlage und Schlussrechnungen aus einer Abschlagsrechnung übernehmen den Preismodus.
- **E-Rechnung:** Sie enthält immer Nettobeträge; Haben verteilt das Netto so auf die Positionen, dass ihre Summe genau stimmt.

## Rabatte

Einen Nachlass gibst du in Rechnungen und Angeboten als **Positionsrabatt** oder **Gesamtrabatt** ein, jeweils als Prozent (`10 %`) oder Betrag (`50,00`).

- **Positionsrabatt:** im Feld **Rabatt** der Position. Der Zeilenbetrag ist Menge × Einzelpreis abzüglich Rabatt; ein Betrag darf die Position nicht übersteigen.
- **Gesamtrabatt:** **Gesamtrabatt** unter den Positionen holt das Feld als erste Zeile der Summen; ein gespeicherter steht beim Öffnen da, der Mülleimer davor entfernt ihn.
- **Preismodus:** Ein Betrag gilt im Preismodus der Rechnung, bei Bruttopreisen also brutto.

Der Gesamtrabatt gilt für die Summe nach den Positionsrabatten und teilt sich bei mehreren Steuersätzen im Verhältnis der Summen auf. Bei [Kostenstellen](buchhaltung-kostenstellen.md) mindert er den Erlös jeder Position um denselben Anteil.

In der Schlussrechnung gilt der Gesamtrabatt nur für die Leistung, nicht für die Abzüge der Abschlagsrechnungen.

**Skonto** bleibt getrennt: Er gilt für den Betrag nach Rabatt und nur bei früher Zahlung ([Skonto](rechnungen-zahlung.md#skonto)).

Im PDF steht der Positionsrabatt unter der Bezeichnung, der Gesamtrabatt über den Summen; die E-Rechnung enthält beide als Abzüge nach EN 16931.

Gebucht wird das Netto nach Rabatt auf das Erlöskonto, ohne eigenes Rabattkonto, denn der Rabatt mindert das Entgelt schon auf der Rechnung (§ 10 Abs. 1 UStG). Wiederkehrende Rechnungen kennen keine Rabatte.
