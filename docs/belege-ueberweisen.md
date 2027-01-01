---
title: "Belege überweisen: SEPA-Datei und GiroCode"
description: >-
  Offene Eingangsrechnungen per SEPA-Datei oder GiroCode bezahlen, Skonto abziehen und sehen, warum Haben eine
  Überweisung nicht erzeugt.
---

# Überweisen

Offene Belege bezahlst du mit einer SEPA-Datei oder einzeln per GiroCode.

## Überweisen (SEPA-Datei)

Unter **Überweisungen** (Menü **Ausgaben**) stellst du offene Belege zu einer SEPA-Datei zusammen, die du im Online-Banking hochlädst.

> [!NOTE]
> Haben bucht dabei nichts: Bezahlt ist ein Beleg erst, wenn der [Bankabgleich](bank-lastschriften.md#überweisungen-aus-haben) die Abbuchung zuordnet.

1. **Konto, von dem das Geld abgeht** (Auftraggeberkonto) wählen, eines der Bankkonten unter [Bank](bank-konten.md). Zahlungsdienstleister und Kreditkarten stehen nicht zur Wahl.
2. **Ausführungsdatum** setzen, frühestens heute.
3. Die Belege ankreuzen, einzeln oder mit **Alle auswählen**. Darunter stehen Anzahl und Summe.
4. **SEPA-Datei erzeugen**. Der Browser lädt die Datei `HABEN-….xml` herunter; unter **Erzeugte Dateien** bleibt sie zum erneuten Herunterladen.

In der Liste stehen alle gebuchten, nicht stornierten Belege mit Bezahlung über das Geschäftskonto, die noch offen sind, die älteste Fälligkeit zuerst. Teilweise bezahlte Belege erscheinen mit dem Rest.

| Angabe | Woher |
| --- | --- |
| Empfänger | Kontoinhaber der [Bankverbindung](kontakte-bankdaten.md#bankverbindungen), sonst der Lieferant am Beleg |
| IBAN | [Bankverbindung](kontakte-bankdaten.md#bankverbindungen) des Lieferanten oder die am Beleg bestätigte (siehe unten) |
| Betrag | Offener Betrag, mit Skonto abzüglich Skonto; nennt die E-Rechnung einen kleineren [Zahlbetrag](#anzahlung-in-der-e-rechnung), dieser |
| Verwendungszweck | Rechnungsnummer des Lieferanten, ohne Nummer „Rechnung vom …“ |
| Auftraggeber | Kontoinhaber aus den Firmendaten, sonst der Firmenname |

- **IBAN:** in der Regel die bevorzugte [Bankverbindung](kontakte-bankdaten.md#bankverbindungen) des Lieferanten (als **Lieferant** aus den Kontakten gewählt).
- **Andere Bankverbindung:** Eine andere seiner Bankverbindungen gilt, wenn du sie am Beleg [gewählt hast](belege-iban.md#andere-bankverbindung-für-einen-beleg) oder die E-Rechnung sie nennt. Deine Wahl geht vor.
- **Kontakt ohne IBAN:** die am Beleg bestätigte aus der E-Rechnung (BT-84).
- **E-Rechnung weicht ab:** die [am Beleg entschiedene](belege-iban.md#abweichende-iban-in-der-e-rechnung).
- **Verwendungszweck mit Skonto:** zusätzlich „abzgl. 2,00 Prozent Skonto 4,31 EUR“.
- **BIC des Auftraggebers:** nur wenn die IBAN der Firmendaten das gewählte Konto ist.

### Anzahlung in der E-Rechnung

Eine E-Rechnung nennt neben dem Gesamtbetrag (BT-112), was schon gezahlt ist (BT-113) und was noch zu zahlen ist, den Zahlbetrag (BT-115). Gebucht wird der Gesamtbetrag. Offen ist er, bis du die Anzahlung im [Bankabgleich](bank.md) dem Beleg zuordnest.

- **Zahlbetrag kleiner als der offene Betrag:** SEPA-Datei und GiroCode lauten über den Zahlbetrag. Daneben stehen Gesamtbetrag, bereits gezahlt und Restbetrag. Bei weniger als 1,00 € Unterschied fehlt „Bereits gezahlt“, denn das kann auch eine Rundung sein.
- **Zahlbetrag 0,00 €:** Der Beleg ist nicht auswählbar, einen GiroCode gibt es nicht. Ordne die geleistete Zahlung zu.
- **Anzahlung zugeordnet:** Offen ist noch der Zahlbetrag, die Aufstellung entfällt (bei abgerundetem Zahlbetrag bleibt sie). Haben erkennt die Anzahlung am genauen Betrag. Ist sie so hoch wie der Zahlbetrag oder in Teilen gezahlt, zählen Abbuchungen mit Buchungstag vor dem Belegdatum.
- **Anderes zugeordnet, ausgebucht oder verrechnet:** Es zählt zu „Bereits gezahlt“ und mindert den Restbetrag. Ist er bezahlt und die Anzahlung nicht zugeordnet, ist der Beleg nicht auswählbar. So überweist Haben sie nicht noch einmal.
- **Skonto:** Es rechnet vom Zahlbetrag, wenn die Rechnung keinen eigenen Grundwert nennt. Ordne nach der Abbuchung erst die Anzahlung zu und buch dann den Rest als Skonto aus, sonst steckt die Anzahlung mit im Skonto.
- **Bis zur Zuordnung** rechnen offene Posten, [Liquiditätsvorschau](liquiditaet-posten.md) und [Zahlung von Hand eintragen](bank-von-hand.md) mit dem Gesamtbetrag.
- **Fremdwährung:** Die Beträge der E-Rechnung zählen nur, wenn sie in Euro stehen.

> [!WARNING]
> Hast du die Anzahlung schon mit einer eigenen Rechnung gebucht, zählen Aufwand und Vorsteuer mit der Schlussrechnung über den Gesamtbetrag doppelt. Buche die Schlussrechnung dann nur über die Differenz ([§ 14 Abs. 5 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).

### Vermerk am Beleg

- Für jede Überweisung steht am Beleg „Überweisung erzeugt am …“ mit Betrag, Ausführungsdatum und Referenz, in der Liste der Überweisungen zusätzlich die letzte.
- Die Datei lässt sich nicht ändern oder löschen; sie steht im [Änderungsprotokoll](buchhaltung-siegel.md).
- Ob die Bank die Datei angenommen hat, weiß Haben nicht. Eine zweite Datei für denselben Beleg ist möglich; Haben warnt davor nur mit dem Vermerk.

<a id="die-datei"></a>

??? info "Format der Datei"

    pain.001.001.09 nach Anlage 3 des DFÜ-Abkommens der Deutschen Kreditwirtschaft, mit einer Überweisung je Beleg, die die Bank einzeln abbucht. Umlaute schreibt Haben aus (ä → ae), Namen kürzt es auf 70 Zeichen, den Verwendungszweck auf 140.

## Erinnerung an Skonto und Fälligkeit

Haben erinnert auf der [Übersicht](einrichtung-oberflaeche.md#die-übersicht) und in der [Fristen-Mail](fristen.md#erinnerungen-per-e-mail) ab sieben Tagen vor dem Ende eines [Skontos](#skonto) und ab drei Tagen vor der Fälligkeit, damit die Überweisung rechtzeitig ankommt. Gezählt werden die Belege der [SEPA-Datei](#überweisen-sepa-datei), ohne

- Belege, für die schon eine SEPA-Datei erzeugt ist, auch wenn du sie nicht hochgeladen hast,
- E-Rechnungen mit Zahlungsart Lastschrift (BT-81: 49 oder 59).

Von einer Lastschrift weiß Haben nur aus der E-Rechnung. Ein abgebuchter Beleg, dessen Datei keine E-Rechnung ist (PDF, Foto, Vertrag eines [Dauerbelegs](belege-dauerbelege.md)), steht deshalb in der Erinnerung, bis der [Bankabgleich](bank.md) die Abbuchung zugeordnet hat. Ohne Fälligkeit am Beleg erinnert Haben nur an das Skonto.

## Wann Haben nicht überweisen kann

Nicht überweisen kann Haben einen Beleg:

- ohne IBAN oder mit ungültiger IBAN: Trag sie im [Kontakt](kontakte-bankdaten.md#bankverbindungen) des Lieferanten ein und wähl ihn am Beleg,
- mit einer IBAN außerhalb des Europäischen Wirtschaftsraums (EU, Island, Liechtenstein, Norwegen): Solche Zahlungen gibst du direkt im Online-Banking ein,
- mit einer IBAN, die Haben aus einem Zahlungseingang übernommen hat und die noch niemand [geprüft](kontakte-bankdaten.md#bankverbindungen) hat: Wähl im Kontakt an der Bankverbindung **Ändern**, prüf sie und speicher,
- ohne Lieferant oder in Fremdwährung,
- dessen E-Rechnung [nichts mehr fordert](#anzahlung-in-der-e-rechnung), weil sie oder ihr Restbetrag schon bezahlt ist,
- solange über eine [abweichende IBAN in der E-Rechnung](belege-iban.md#abweichende-iban-in-der-e-rechnung) nicht entschieden ist.

Der Grund steht in der Zeile, der Haken ist gesperrt.

## Skonto

Skonto bietet Haben nur an, wenn die E-Rechnung es in ihren Zahlungsbedingungen angibt (XRechnung, Regel BR-DE-18). Dann steht in der Liste der **Überweisungen** unter dem Lieferanten ein Haken **2,00 % Skonto bis … abziehen**. Fristen über zehn Jahre übergeht Haben.

- **Stufen:** Bei mehreren gilt die höchste, deren Frist am Ausführungsdatum noch läuft; die Frist zählt ab dem Rechnungsdatum.
- **Kein Haken** ohne Skontoangabe, bei schon teilweise bezahlten Belegen und dort, wo der Bankabgleich kein erhaltenes Skonto buchen kann (§ 13b, Privatanteil, Anlagegut).
- **Nach der Abbuchung** buchst du den Rest im Bankabgleich mit **Rest … als erhaltenes Skonto** aus, bei einer [Anzahlung](#anzahlung-in-der-e-rechnung) erst nach deren Zuordnung ([Rest ausbuchen](bank-skonto.md#rest-ausbuchen-skonto-und-forderungsausfall)).

Hat der Marktplatz einen Teil des Preises übernommen, etwa mit einem Gutschein, ist das kein Skonto. Dafür gibt es [**Rest … als Nachlass eines Dritten**](bank-skonto.md#nachlass-eines-dritten).

Die [Liquiditätsvorschau](liquiditaet-abschlaege.md#skonto) nimmt dieselben Stufen, wenn du dort „Verbindlichkeiten zum Skonto-Termin“ einschaltest.

## Überweisen per GiroCode

Einen einzelnen Beleg bezahlst du auch ohne Datei, etwa unterwegs vom Handy. Ist er gebucht, nicht storniert, über das Geschäftskonto zu bezahlen und noch offen, steht auf der Belegseite oben der Bereich **Zum Überweisen**, mit dem Betrag, wenn sich ein Code erzeugen lässt.

1. Bereich aufklappen: Er zeigt einen [GiroCode](rechnungen-zahlungswege.md#girocode) (EPC-QR-Code nach EPC069-12, Version 002, wie auf deinen Rechnungen) und darunter dieselben Angaben zum Gegenlesen.
2. Läuft eine [Skontofrist](#skonto), zwischen dem offenen Betrag, bei einer Anzahlung dem [Restbetrag](#anzahlung-in-der-e-rechnung) (vorgewählt), und **Mit 2 % Skonto bis …** wählen; maßgeblich ist der heutige Tag. Der Verwendungszweck nennt dann den Abzug.
3. Code mit der Banking-App scannen: Sie liest Empfänger, IBAN, Betrag und Verwendungszweck. Prüfen und die Überweisung dort freigeben.
4. Nach der Abbuchung schlägt der [Bankabgleich](bank.md) den Beleg vor, über Betrag, Rechnungsnummer, IBAN und Name ([Vorschläge](bank-vorschlaege.md)); einen Skonto-Rest buchst du dort als erhaltenes Skonto aus ([Rest ausbuchen](bank-skonto.md#rest-ausbuchen-skonto-und-forderungsausfall)).

Hat der Lieferant mehrere Bankverbindungen, wählst du hier [eine andere](belege-iban.md#andere-bankverbindung-für-einen-beleg).

Empfänger, IBAN, Betrag und Verwendungszweck sind dieselben wie in der [SEPA-Datei](#überweisen-sepa-datei), auch mit ausgeschriebenen Umlauten. Haben bucht und vermerkt dabei nichts, denn ob du wirklich überweist, weiß es nicht. Den Bereich sieht nur der Inhaber, nicht die [Steuerberatung](steuerberatung.md).

Kann Haben aus dem Beleg keine Überweisung machen, steht im Bereich statt des Codes derselbe Grund wie unter [**Überweisungen**](#wann-haben-nicht-überweisen-kann):

- Fehlt jede IBAN oder ist die im Kontakt ungültig oder noch nicht geprüft, führt **Zum Kontakt** dorthin, wenn am Beleg ein Kontakt gewählt ist.
- Weicht die IBAN der E-Rechnung vom Kontakt ab oder ist sie noch nicht bestätigt, entscheidest du am Beleg ([Abweichende IBAN in der E-Rechnung](belege-iban.md#abweichende-iban-in-der-e-rechnung)).
