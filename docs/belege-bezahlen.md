---
title: "Belege bezahlen: Konto, privat, bar, verrechnet"
description: >-
  Am Beleg festlegen, wie er bezahlt wird: Geschäftskonto, privat, Gesellschafter oder Kasse, mit passenden
  Bankumsätzen vor dem Buchen.
---

# Belege bezahlen

Am Beleg legst du fest, wie er bezahlt wird. Für Belege über das Geschäftskonto erzeugt Haben eine SEPA-Datei oder einen GiroCode; überweisen musst du selbst.

| Weg | Wofür |
| --- | --- |
| [SEPA-Datei](belege-ueberweisen.md#überweisen-sepa-datei) | Offene Belege als Datei fürs Online-Banking |
| [GiroCode](belege-ueberweisen.md#überweisen-per-girocode) | Einen Beleg mit der Banking-App bezahlen, etwa unterwegs |
| [Skonto](belege-ueberweisen.md#skonto) | Abzug bei SEPA-Datei und GiroCode, wenn die E-Rechnung ihn anbietet |
| [Abweichende IBAN](belege-iban.md) | Die Rechnung nennt ein anderes Konto als der Kontakt: vor dem Überweisen prüfen |
| [Verrechnen](belege-verrechnen.md) | Rechnung gegen Gutschrift desselben Lieferanten oder gegen [aufgeladenes Guthaben](belege-verrechnen.md#mit-einer-aufladung-verrechnen), ohne Geldfluss |

## Bezahlung

Unter **Bezahlung** am Beleg wählst du, wie er bezahlt wurde:

| Auswahl | Gegenkonto | Folge |
| --- | --- | --- |
| Über das Geschäftskonto (Zuordnung beim Bankabgleich) | Verbindlichkeiten | Offener Posten im [Bankabgleich](bank.md) nach dem Buchen |
| Privat bezahlt (Privateinlage) | Privateinlagen | Erledigt, nicht im Bankabgleich |
| Vom Gesellschafter ausgelegt (nur GmbH, UG) | Gesellschafter-Verrechnungskonto (SKR03 0730, SKR04 3510) | Wie privat bezahlt; die GmbH schuldet dem Gesellschafter den Betrag. |
| Bar aus der Kasse (Zeile im Kassenbuch) | Kasse | Zeile im [Kassenbuch](kasse.md) beim Buchen |

- **Über das Geschäftskonto:** Der offene Posten gilt auch für eine [von Hand eingetragene](bank-von-hand.md) Abbuchung.
- **Bar:** Reicht der Kassenbestand am Belegdatum nicht, lehnt Haben das Buchen ab.

In der GbR fragt **Buchen** bei einem privat bezahlten Beleg und bei einem mit [Privatanteil](belege-privatanteil.md), welcher Gesellschafter ihn bezahlt hat bzw. den Anteil trägt. Einlage und Entnahme zählen dann bei ihm, in der [Feststellung](jahreserklaerung.md#feststellung-für-die-gbr) und im [Kapitalkonto](gbr-kapitalkonten.md#kapitalkonten-und-privatkonten); ein Storno folgt ihm.

Bei **Privat bezahlt (Privateinlage)** – in GmbH und UG **Vom Gesellschafter ausgelegt (Verrechnungskonto)** – steht darunter das optionale Feld **Bezahlt am**. Das Feld gibt es nur bei dieser Zahlungsart; Pauschalen, Fahrten und Sacheinlagen haben keine Belegzahlung.

- **Vorbelegt** mit dem Belegdatum.
- **Erlaubt** sind Tage ab dem Belegdatum bis heute; ein Tag in der Zukunft wird abgelehnt.
- **Leer** oder das Belegdatum bucht wie bisher.

Ein abweichender Tag bucht den Beleg am Belegdatum gegen Verbindlichkeiten (bei § 13b und Erwerb an dem Tag, an dem die Steuer entsteht). Die Zahlung an Privateinlagen (in GmbH und UG an das Gesellschafter-Verrechnungskonto, SKR03 0730, SKR04 3510) bucht Haben am Tag unter **Bezahlt am**.

In der EÜR (Einzelunternehmen, GbR) zählt die Ausgabe im Jahr der Zahlung (§ 11 Abs. 2 Satz 1 EStG).

Die Vorsteuer zählt:

- im Monat des Belegdatums, soweit die Leistung bis dahin ausgeführt ist (§ 15 Abs. 1 Satz 1 Nr. 1 UStG),
- mit abweichendem „Bezahlt am“ vor der Ausführung im Monat dieser Zahlung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG).

Liegt die Leistung danach, steht sie unter [Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66), greift § 13b, unter [§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger) (Vorsteuer in Kz 67).

### Passende Bankumsätze vor dem Buchen

Steht die Zahlung schon auf dem Konto, zeigt Haben sie am ungebuchten Beleg unter **Bezahlung**: höchstens drei ganz offene Umsätze mit genau dem Betrag.

- **Angaben:** Datum, Gegenüber, Konto, Abstand zum Belegdatum und Link zum Umsatz, dazu die Gründe aus dem [Bankabgleich](bank-vorschlaege.md).
- **Nur der Betrag passt:** Auch das steht da, denn bei kleinen Beträgen ist es oft Zufall.
- Der Hinweis folgt den Eingaben, auch vor dem Speichern. Von selbst bucht und ordnet Haben nichts zu.
- **Buchen und zuordnen** am Umsatz bucht den Beleg nach derselben Rückfrage wie **Buchen** und ordnet ihm den Umsatz zu, wie du es sonst danach im Bankabgleich machst.
    - Ist der Umsatz inzwischen zugeordnet oder der Beleg geändert, ist nichts gebucht.
    - In der GbR fehlt der Knopf bei Umsätzen auf einem privaten Konto; dort fragt der [Bankabgleich](bank.md) nach dem Gesellschafter.
- **Falsches Jahr:** Passt genau ein Umsatz, aber erst mit einem anderen Jahr im Belegdatum (Zahlung vom selben Tag bis 60 Tage danach), fragt Haben danach. **übernehmen** ändert das Belegdatum im Formular.
- **Privat oder bar bezahlt:** Der Hinweis erscheint nur, wenn außer Betrag und Datum noch Name, IBAN oder Rechnungsnummer passt, und nicht für Umsätze auf einem privaten Konto.
- **Es fehlen** Umsätze, die im Bankabgleich mindestens so gut zu einem gebuchten Beleg, einer Rechnung oder einer Voranmeldung passen oder einen gebuchten Beleg nennen und nicht diesen.
    - Ebenso Dubletten, Geldtransit und Überweisungen auf dein Privatkonto.
    - Teilzahlungen, Skonto, Sammelzahlungen und Belege in Fremdwährung zeigt erst der Bankabgleich.

### Zahlungen am gebuchten Beleg

Unter **Zahlungen** stehen an einem gebuchten, nicht stornierten Beleg, der über das Geschäftskonto oder bar bezahlt wird, seine Zahlungen mit Datum und Betrag, jede einzeln, auch Teilzahlungen und mehrere Umsätze zu einem Beleg:

- „Bank“ für eine Zuordnung im [Bankabgleich](bank.md); der Link öffnet den Umsatz, auch wenn er ganz zugeordnet ist.
- „bar“ mit der Nummer im [Kassenbuch](kasse.md).

Aufgehobene Zuordnungen erscheinen nicht. Bei einer Gutschrift steht die Erstattung mit Minus wie der Beleg. Ist ein Beleg über das Geschäftskonto offen, führt **Zahlung von Hand eintragen** zum [Umsatz von Hand](bank-von-hand.md#von-rechnung-oder-beleg-aus), schon zugeordnet.
