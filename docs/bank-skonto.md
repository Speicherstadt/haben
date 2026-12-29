---
title: "Zahlung weicht ab: Skonto, Gutschein, Kurs"
description: >-
  Rest einer Zahlung ausbuchen: Skonto, Forderungsausfall, Nachlass eines Dritten, Rechnung minus Korrektur und
  Kursdifferenz.
---

# Rest ausbuchen: Skonto und Forderungsausfall { #rest-ausbuchen-skonto-und-forderungsausfall }

Zahlt ein Kunde weniger als die Rechnung, bietet Haben unter **Rest ausbuchen** auch **Rest … als Skonto** und **Rest … als Forderungsausfall** an. Die Zahlung wird zugeordnet und der Rest mit dem Datum des Umsatzes ausgebucht, mit denselben Konten wie unter [Ausbuchen](rechnungen-ausbuchen.md#rest-ausbuchen): Erlöse und Umsatzsteuer sinken anteilig je Steuersatz (§ 17 UStG).

Hat sich der Rest inzwischen geändert, etwa weil in einem zweiten Tab eine andere Zahlung aufgehoben wurde, bucht Haben nichts und nennt den neuen; das gilt auch für erhaltenes Skonto, Nachlässe Dritter und Kursdifferenzen.

Steht eine Korrektur offen, fehlen die beiden Knöpfe. Enthält sie nur Steuersätze der Rechnung, kannst du die [Zahlung bei offener Korrektur](rechnungen-verrechnen.md#zahlung-bei-offener-korrektur) zuordnen und den Rest später an der Rechnung ausbuchen. Willst du beides zusammen buchen und fehlt auch [**Mit Korrektur … zuordnen**](#rechnung-minus-korrektur), [verrechne](rechnungen-verrechnen.md#verrechnen-ohne-zahlung) zuerst die Korrektur an der Rechnung.

Einen Forderungsausfall ohne Zahlung, etwa bei Insolvenz des Kunden, buchst du auf der Seite der Rechnung unter **Rest ausbuchen** ([Ausbuchen](rechnungen-ausbuchen.md#rest-ausbuchen)). Hebst du die Zuordnung einer Zahlung auf, hebt Haben einen mit ihr ausgebuchten Rest mit auf.

## Skonto auf eigene Rechnungen

Steht auf deiner Rechnung [Skonto](rechnungen-zahlung.md#skonto) und geht in der Frist genau der Zahlbetrag einer Stufe ein, schlägt Haben die Rechnung vor wie bei einem exakten Betrag, etwa mit „Betrag stimmt mit 2 % Skonto (95,20 €), in der Frist“. **Zuordnen, Rest 95,20 € als Skonto** ordnet zu und bucht den Rest als gewährtes Skonto aus.

Das gilt nur für ganz offene Rechnungen in Euro ohne offene Korrektur; sonst nimmst du **Rest … als Skonto** von Hand, bei offener Korrektur wie oben unter [Rest ausbuchen](#rest-ausbuchen-skonto-und-forderungsausfall).

## Rechnung minus Korrektur

Gleichen offene Korrekturen den Rest genau aus, hat der Kunde sie gleich abgezogen. Am Pfeil unter **Mit Korrektur zuordnen** bucht **Mit Korrektur … zuordnen** dann Rechnung und Korrekturen als Aufteilung; ausgebucht wird nichts.

**Korrektur und Skonto:** Zieht der Kunde die Korrektur und dann Skonto ab, rechnet Haben das Skonto vom geminderten Betrag (Rechnung 119,00 €, Korrektur −23,80 €, 2 % Skonto auf 95,20 € = 1,90 €, Zahlung 93,30 €); **Mit Korrektur … zuordnen, Rest … als Skonto** bucht nur diese 1,90 € als Skonto aus.

- Bei mehreren Steuersätzen mindert das Skonto die Entgelte, die nach den Korrekturen übrig sind, nicht den Mix der Rechnung ([§ 17 Abs. 1 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)).
- Führt die Korrektur einen neuen Steuersatz ein, fehlt der Knopf. [Verrechne die Korrektur zuerst](rechnungen-verrechnen.md#zahlung-bei-offener-korrektur) und ordne dann die Zahlung zu.

## Du hast Skonto abgezogen

Hast du selbst Skonto abgezogen, gibt es beim Beleg **Rest … als erhaltenes Skonto**: Verbindlichkeiten an 3730 bzw. 5730 Erhaltene Skonti und an Vorsteuer, anteilig je Steuersatz.

Die Vorsteuer sinkt im Monat der Ausbuchung ([Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)). Bei Belegen mit § 13b, mit Privatanteil oder für Anlagen gibt es das nicht.

## Gutschein beim Einkauf { #nachlass-eines-dritten }

Trägt ein Vermittler einen Teil des Preises, etwa der Marktplatz mit einem Gutschein, nimmst du beim Beleg **Rest … als Nachlass eines Dritten**.

Der Verkäufer hat sein volles Entgelt bekommen, deshalb bleiben Rechnungsbetrag und Vorsteuer, wie sie sind ([UStAE 17.2 Abs. 7](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/V-Besteuerung/Paragraf-17/ae-17-2.html)). Nur der Aufwand sinkt ([§ 255 Abs. 1 Satz 3 HGB](https://www.gesetze-im-internet.de/hgb/__255.html)). Beispiel: Beleg über 319,00 € mit 50,93 € Vorsteuer, gezahlt 294,00 €, Gutschein 25,00 €:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | 25,00 | |
| Aufwandskonto des Belegs | Aufwandskonto des Belegs | | 25,00 |

- **Mehrere Positionen:** Der Nachlass verteilt sich nach ihrem Aufwand, mit den Kostenstellen der Position.
- **EÜR:** Es zählt, was abgeflossen ist, hier 243,07 € Aufwand und 50,93 € Vorsteuer, zusammen 294,00 €.
- **Nicht bei** § 13b, innergemeinschaftlichem Erwerb, Privatanteil, Anlagen, Einfuhrumsatzsteuer, Gutschriften und übernommenen Belegen, auch wenn nur eine Position betroffen ist. Haben bucht dann nichts und nennt den Grund. Ordne die Zahlung als Teilzahlung zu; der Rest bleibt offen.
- **Höchstens der Aufwand:** Ist der Nachlass höher als der Aufwand des Belegs, bucht Haben ihn nicht. Auch dann bleibt nur die Teilzahlung.
- **Lässt der Verkäufer selbst etwas nach,** sinkt deine Vorsteuer ([§ 17 Abs. 1 Satz 1 und 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)). Nimm dafür **Rest … als erhaltenes Skonto**. Verkäufer ist, wer die Rechnung ausstellt; das kann auch der Marktplatz selbst sein.
- **Dasselbe gilt für den Großhändler oder Hersteller** weiter oben in der Lieferkette (UStAE 17.2 Abs. 3 Satz 1).

    - Ausnahme: Hat er die Ware aus einem anderen EU-Land oder aus dem Drittland nach Deutschland geliefert und kannst du das nachweisen, bleibt die Vorsteuer (Satz 2 und 4, Abs. 6a), und **Rest … als Nachlass eines Dritten** passt. Heb den Nachweis auf.
- **Schon als Teilzahlung zugeordnet?** [Heb die Zuordnung auf](bank-aufheben.md) und ordne die Zahlung mit dem Nachlass neu zu. In einem abgeschlossenen Jahr geht das nicht mehr.

## Kursdifferenz bei Fremdwährung

Rechnungen und Belege in Fremdwährung stehen im Bankabgleich mit ihrem Euro-Betrag zum Kurs der Rechnung (USt-Umrechnungskurs oder eigener Kurs). Die Bank rechnet zum Tageskurs, die Zahlung weicht also meist ab.

Weicht die Zahlung um höchstens 5 % ab, zählt das als Grund „Betrag passt bis auf eine Kursdifferenz (USD)“; vorgeschlagen wird die Rechnung, sobald ein weiterer Grund wie Rechnungsnummer, IBAN oder Name dazukommt. Ist eine Rechnung oder ein Beleg in Fremdwährung gewählt, bietet Haben **Ausgleichen, … als Kursdifferenz** an:

- **Weniger** als offen: Die Zahlung wird zugeordnet, der Rest ausgebucht.
- **Mehr** als offen: Haben teilt den Umsatz auf, den offenen Betrag auf die Rechnung bzw. den Beleg und den Überschuss als Kursdifferenz.

Die Differenz ist Aufwand oder Ertrag aus Kursdifferenzen, ohne Umsatzsteuer; die Umsatzsteuer bleibt beim Kurs der Rechnung (§ 16 Abs. 6 UStG):

| Fall | SKR03 | SKR04 |
| --- | --- | --- |
| Kunde zahlt weniger, du zahlst mehr | 2150 Aufwendungen aus der Währungsumrechnung | 6880 |
| Kunde zahlt mehr, du zahlst weniger | 2660 Erträge aus der Währungsumrechnung | 4840 |

Beispiel: Rechnung über 1.190,00 USD, zum USt-Kurs 1.100,63 €; der Kunde überweist 1.095,00 €. Haben bucht 5,63 € auf 2150 gegen Forderungen. Die Umsatzsteuer wird bei Ist trotzdem voll fällig; in der EÜR stehen die Erlöse voll und die 5,63 € als „Aufwendungen aus Kursdifferenzen“.

Hebst du die Zuordnung auf, hebt Haben Ausbuchung bzw. Aufteilung mit auf.
