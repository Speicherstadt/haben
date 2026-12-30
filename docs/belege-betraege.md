---
title: "Beträge und Steuersätze auf Belegen"
description: >-
  Beträge brutto oder netto eintragen, die Umsatzsteuer gegen den Beleg prüfen, Kleinbetragsrechnungen und eigene
  Steuersätze richtig erfassen.
---

# Beträge und Positionen

Unter **Positionen** steht je Position, was auf dem Beleg steht: **Kategorie**, **Beschreibung**, Betrag und **Satz**; hat die Firma [Kostenstellen](buchhaltung-kostenstellen.md), dazu das Feld **Kostenstelle**.

## Brutto, netto und Positionen

- **Brutto oder netto:** Du gibst die Beträge brutto ein oder schaltest oben rechts auf **Netto**. Das Umschalten ändert keinen Betrag.
    - Beim Wechsel auf Brutto verteilt Haben Rundungscent je Steuersatz auf die Positionen. Bei Eurobelegen bleibt diese Verteilung beim Speichern erhalten, soweit sie zur Steuer laut Beleg und zu den Privatanteilen passt.
    - Wechselst du den Satz, bleibt der eingegebene Betrag, und Steuer und der andere Betrag ändern sich.
    - Bei § 13b und beim innergemeinschaftlichen Erwerb stehen die Beträge netto. Hat die Auslesung (KI oder E-Rechnung) die Zeilen gelesen, öffnet der Beleg auf **Netto**.
- **Positionen:** **Position hinzufügen** legt eine an, mit Kategorie, Satz und Privatanteil der vorigen.
    - Der Mülleimer in der Linie über jeder Position entfernt sie, **⋯** daneben fügt eine darunter ein oder spaltet ihren [Privatanteil](belege-privatanteil.md) ab, bei Miete und beim Arbeitszimmer auch [nach Fläche](belege-privatanteil.md#nach-fläche).
    - Am Griff vorn in der Linie verschiebst du eine Position.
- **Am Handy** ist jede Position ein Knopf mit Kategorie, Betrag und Satz. Tippen öffnet ihre Felder von unten, **Fertig** schließt sie wieder. Verschieben geht dort über das Menü des Griffs.

## Privat, Gutschrift und Abrechnung

- **Ganz privat:** Im Einzelunternehmen und in der GbR wählst du die Kategorie **Privatentnahme**.
    - Sind alle Positionen privat, bucht Haben den ganzen Beleg brutto als Entnahme ohne Vorsteuer. Bei § 13b schuldest du die Umsatzsteuer trotzdem ([§ 13b Abs. 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)).
    - Zum Privatkauf aus dem EU-Ausland siehe [Erwerb](belege-erwerb.md).
- **Gutschriften** gibst du mit Minus ein. Plus- und Minus-Positionen zum selben Steuersatz lassen sich speichern, aber außer bei einer [Abrechnung über einen Zeitraum](belege-abrechnung.md) nicht buchen.
    - Kürze statt einer Minus-Position die Position, zu der der Abzug gehört. Einen Rabatt auf die ganze Rechnung verteilst du anteilig auf die Positionen.
- **Abrechnung über einen Zeitraum:** Eine Nebenkosten- oder Abschlagsabrechnung trägt als Betrag nur die Differenz aus Aufwand und geleisteten Vorauszahlungen: ein Guthaben mit Minus, eine Nachzahlung mit Plus.
    - Die Positionen sind die Kosten des Zeitraums. Die Vorauszahlungen buchst du bei der Zahlung.
    - Wie Haben die Differenz auf die Steuersätze teilt, steht unter [Abrechnung über einen Zeitraum](belege-abrechnung.md).

## Summen gegen den Beleg prüfen

Unter den Positionen stehen die Summen wie auf einer Rechnung: je Satz Netto und Umsatzsteuer, darunter **Gesamt**. In der Spalte **laut Beleg** trägst du ein, was auf dem Beleg steht:

- **Umsatzsteuer je Satz:** Leer folgt sie den Positionen. Weicht die Rechnung ab, etwa um einen Cent, trägst du ihren Betrag ein.
    - Gebucht wird die Steuer je Satz genau so: maßgeblich ist der ausgewiesene Betrag (UStAE 14c.1 Abs. 9), höchstens aber die gesetzlich geschuldete Steuer.
    - Was der Lieferant nur wegen des Ausweises schuldet (§ 14c UStG), weil er zu viel ausweist oder als Kleinunternehmer gar keine Steuer ausweisen darf, ist keine Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 1 UStG, UStAE 15.2 Abs. 1 Satz 1 und 2).
- **Gesamt:** Bei einem gewöhnlichen Beleg gleicht Haben die Positionen dagegen ab. Darunter steht „Stimmt mit dem Beleg“ oder was fehlt („10,91 € nicht verteilt“, mit **Rest als Position**) oder zu viel ist.
    - **Buchen** springt zum Gesamt, bis es stimmt; leer prüft Haben nichts. [Trinkgeld](belege-bewirtung.md#trinkgeld) einer Bewirtung darf darüber liegen.
    - Gebucht wird die Summe der Positionen. Bei einer Abrechnung über einen Zeitraum sind die Positionen die Kosten des Zeitraums und der Betrag die Differenz ([Abrechnung](belege-abrechnung.md)).
    - Ausgelesene Werte sind getönt und gestrichelt umrandet, zum Vergleich mit dem Beleg.
- **Satz ohne Position:** Hat die Auslesung einen Satz gelesen, zu dem keine Position gehört (etwa 7 %, wo die Positionen 19 % haben), steht er als eigene Zeile mit seiner Steuer da.
    - **Ändern:** In ihrer Auswahl änderst du den Satz, die Steuer zieht mit. Der Mülleimer entfernt die Zeile.
    - **Speichern:** Der gelesene Satz kommt danach nicht wieder, auch nicht, wenn du seine Steuer leerst.
    - **Anderer Satz:** Änderst du den Satz einer Position, steht ein gelesener Satz ohne Position gleich als eigene Zeile da.
    - **Von Hand:** **Steuersatz vom Beleg** legt eine solche Zeile an. Solange sie einen Betrag trägt, hält **Buchen** an ihr an.

**Abweichende Steuer:** Passt eine Umsatzsteuer in **laut Beleg** nicht zu Netto × Satz, erscheint über dem Formular ein Hinweis, solange der Beleg nicht gebucht ist. Das gilt für ausgelesene und von Hand eingetragene Werte.

- **Inhalt:** die ausgewiesene Steuer und zum Vergleich der gerechnete Wert, der nicht vom Beleg stammt.
- **Summen:** Ergeben die Positionen eine andere Steuer, steht sie auch dort, klein als „gerechnet …“.
- **Toleranz:** etwa ein halber Cent je Position. Rechnet Haben die Steuer selbst, gibt es keinen Hinweis.
- **Grenze:** Die Prüfung nennt nur den Satz, nicht die Position, die falsch sitzt.

## Kleinbetragsrechnung und Fahrausweise

Auf einer Kleinbetragsrechnung bis 250 € stehen oft nur Endbetrag und Steuersatz (§ 33 UStDV). Den Endbetrag trägst du als Brutto der Position ein: Haben teilt ihn in Netto und Steuer auf (§ 35 Abs. 1 UStDV), kaufmännisch gerundet (11,90 € zu 19 % ergeben 10,00 € und 1,90 €).

Für Fahrausweise gilt das unabhängig vom Betrag (§ 34 und § 35 Abs. 2 UStDV):

- Steht auf dem Fahrschein kein Steuersatz, wählst du 7 %.
- Bei Flugscheinen gibt es Vorsteuer nur mit angegebenem Satz von 19 %.
- Bei grenzüberschreitenden Fahrten gibt es sie nur für den Inlandsanteil laut Bescheinigung des Beförderers.

## Eigener Steuersatz

Das Feld **Satz** bietet die Sätze an, die am Tag der Leistung galten (§ 27 Abs. 1 UStG), mit eigenen [Vorsteuerkonten](buchhaltung-buchungssaetze-belege.md#beleg-buchen):

- **heute:** 19 %, 7 % und 0 %,
- **1. Juli bis 31. Dezember 2020:** 16 %, 5 % und 0 % ([§ 28 UStG](https://www.gesetze-im-internet.de/ustg_1980/__28.html)).

Ändert sich das Datum so, dass ein gewählter Satz nicht mehr gilt, ist er als eigener Satz markiert („Gilt nicht am Tag der Leistung.“).

Wer bei einem Land- oder Forstwirt einkauft, der nach Durchschnittssätzen versteuert, bekommt eine Rechnung mit dessen Durchschnittssatz, seit 2025 7,8 %, in der Forstwirtschaft 5,5 % ([§ 24 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__24.html)).

Für dich ist diese Steuer abziehbare Vorsteuer ([§ 15 Abs. 1 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)). Der Satz ändert sich per Verordnung zum 1. Januar ([§ 24 Abs. 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__24.html), [Anlage 5](https://www.gesetze-im-internet.de/ustg_1980/anlage_5.html)), deshalb gibt es dafür keine feste Liste.

1. Den Satz ins Feld **Satz** tippen, 0,01 bis 25 % mit höchstens zwei Nachkommastellen, etwa „7,8“.
2. Den Haken **7,8 % ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG)** setzen. Ohne ihn zählt die Vorsteuer nicht und Haben bucht nicht. Änderst du den Satz danach, setzt du den Haken neu.

Bestätige nur den Satz, der für den Umsatz gilt: Weist der Land- oder Forstwirt mehr aus, schuldet er den Mehrbetrag nach § 14c UStG, und abziehbar ist der nicht ([UStAE 24.9](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/VI-Sonderregelungen/Paragraf-24/inhalt.html) Satz 3, [UStAE 15.2](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/inhalt.html) Abs. 1 Satz 2).

Die Vorsteuer geht auf **Abziehbare Vorsteuer** (SKR03 1570, SKR04 1400) und zählt in Kz 66. Ohne Vorsteuerabzug braucht es den Haken nicht.

**Ausländische Umsatzsteuer,** etwa 20 % aus Österreich, ist keine Vorsteuer (UStAE 15.2 Abs. 1 Satz 3):

1. Stelle **Beträge** auf **Brutto**, wähle 0 % und lass die Steuer so im Aufwand.
2. Bei einem ausgelesenen Beleg entfernst du danach in den Summen die Zeile mit dem gelesenen Satz.

Erstatten lässt sie sich höchstens von dem Staat, der sie erhoben hat, bei EU-Ländern mit einem Antrag über das BZSt ([§ 18g UStG](https://www.gesetze-im-internet.de/ustg_1980/__18g.html)).

Manche ausländische Steuer hat denselben Satz wie die deutsche, etwa 19 % in Zypern oder 7 % IGIC auf den Kanaren. Sitzt der Rechnungssteller im Ausland, fragt Haben deshalb am ausgelesenen Beleg (KI oder E-Rechnung): „Ist das deutsche Umsatzsteuer?“

- **Sitz:** Es zählt die USt-IdNr., ohne sie die Anschrift. Mit deutscher USt-IdNr. fragt Haben nicht.
- **Keine Sperre:** Auch ausländische Unternehmen weisen zu Recht deutsche Umsatzsteuer aus, vor allem bei Waren, etwa aus einem deutschen Lager. Bei Waren spricht dafür eine deutsche Steuernummer oder USt-IdNr. auf der Rechnung ([§ 14 Abs. 4 Satz 1 Nr. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)); dann buchst du sie wie gelesen.
- **Dienstleistung mit deutscher Umsatzsteuer:** Die Steuer schuldest meist du nach [§ 13b](belege-ausland.md#reverse-charge-als-leistungsempfänger--13b); eine deutsche Steuernummer oder USt-IdNr. allein ändert das grundsätzlich nicht (UStAE 13b.11 Abs. 2 Satz 5 und 6). Trotzdem ausgewiesene ist keine Vorsteuer (UStAE 15.2 Abs. 1 Satz 2): Verlange eine berichtigte Rechnung.
    - **Deutsche Niederlassung:** Nennt die Rechnung deren USt-IdNr., schuldet der Rechnungssteller die Steuer (UStAE 13b.11 Abs. 1 Satz 6), und du buchst sie wie gelesen. Im Zweifel lass dir die Bescheinigung USt 1 TS seines Finanzamts geben (UStAE 13b.11 Abs. 3).

## Grenzen

- **Ausland:** Eigene Grenzen haben [§ 13b](belege-ausland.md#grenzen), der [Erwerb aus der EU](belege-erwerb.md#grenzen) und [Fremdwährung](belege-fremdwaehrung.md#grenzen).
- **Eigener Satz:** höchstens ein [eigener Steuersatz](#eigener-steuersatz) je Beleg, bis 25 %, nicht bei § 13b, Erwerb, Fremdwährung oder Einfuhrumsatzsteuer.
    - Ausgangsrechnungen, Kassenbuch, Direktbuchung und Dauerbelege bleiben bei 19, 7 und 0 %; vor dem 1. Juli 2020 bietet Haben nur diese an.
