---
title: "Beleg buchen: Prüfungen, Buchungssatz, Vorsteuer"
description: >-
  Was zum Buchen nötig ist, wie die Dublettenwarnung wirkt, was gebucht wird und wie Haben die Vorsteuer abzieht,
  auch anteilig.
---

# Buchen

Vor dem Buchen prüft Haben den Beleg. Danach ist er festgeschrieben.

## Was du zum Buchen brauchst

- **Lieferant und Belegdatum.** Belegdatum und Leistungszeitraum müssen zwischen dem 01.01.2000 und dem 31.12.2100 liegen.
- **Kategorie** in jeder Position und mindestens ein eingetragener **Betrag**.
- **Gesamt:** Steht ein Gesamt laut Beleg da, müssen die Positionen es ergeben ([Trinkgeld](belege-bewirtung.md#trinkgeld) ausgenommen).
- **Abrechnung über einen Zeitraum:** Haben prüft stattdessen die Positionen gegen die Kosten des Zeitraums und den Betrag gegen den Saldo ([Abrechnung](belege-abrechnung.md)).
- **Fremdwährung:** den Umrechnungskurs. Fehlt er noch (ohne gestatteten Tageskurs), wartet der Beleg auf den Kurs ([Fremdwährung](belege-fremdwaehrung.md)).

Fehlt etwas, steht oberhalb der Knöpfe „Vor dem Buchen: …“.

## Mögliche Dublette

Gibt es schon einen nicht stornierten Beleg desselben Lieferanten mit derselben Rechnungsnummer, steht am Beleg ein Hinweis. Die Nummern vergleicht Haben ohne Leerzeichen und Groß- und Kleinschreibung.

- **Links:** auf höchstens fünf solche Belege (ab fünf „mindestens 5 Belege“).
- **Dialog:** Auch **Beleg buchen?** warnt. Er nennt den Betrag, der gebucht wird; bei einer [Abrechnung über einen Zeitraum](belege-abrechnung.md) ist das der Saldo, nicht die Kostensumme.
- Die [Liste](belege-liste.md) kennzeichnet jeden betroffenen Beleg.
- Speichern und Buchen bleiben möglich: Eine Rechnungsnummer darf ein Lieferant nur einmal vergeben ([§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)), aber nicht jeder hält sich daran.
- Ist es dieselbe Rechnung, buchst du sie nur einmal; sonst stünde die Ausgabe doppelt in den Büchern, mit Vorsteuerabzug auch die Vorsteuer.
- Belege desselben [Dauerbelegs](belege-dauerbelege.md) untereinander und Gutschriften zu einer Rechnung mit derselben Nummer gelten nicht als Dublette. Belege **In Vorlage übernommen** (Vertrag oder angekündigter Abschlag) und abgelegte Belege zählen mit, wenn sie dieselbe Nummer tragen.

## Die Buchung

Beim Buchen legt Haben einen Buchungssatz mit dem Belegdatum an, schreibt ihn fest und sperrt den Beleg. Bei § 13b und innergemeinschaftlichem Erwerb bucht Haben im Monat, in dem die Steuer entsteht ([§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger), [Innergemeinschaftlicher Erwerb](umsatzsteuer-vorsteuer.md#innergemeinschaftlicher-erwerb)).

Beispiel: Softwarelizenz über 100,00 € netto zu 19 %, über das Geschäftskonto bezahlt:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 4964 Software und Lizenzen | 6837 Software und Lizenzen | 100,00 | |
| 1576 Vorsteuer 19 % | 1406 Vorsteuer 19 % | 19,00 | |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | | 119,00 |

Bei privater Zahlung steht statt Verbindlichkeiten das Konto Privateinlagen (SKR03 1890, SKR04 2180) im Haben. Vorsteuer zu 7 % geht auf 1571 bzw. 1401. Bei Gutschriften tauschen Soll und Haben die Seiten. Die Zahlung selbst buchst du im [Bankabgleich](bank.md): Verbindlichkeiten an Bank.

Wie ein abweichendes **Bezahlt am** bei „Privat bezahlt (Privateinlage)“ gebucht wird, steht unter [Belege bezahlen](belege-bezahlen.md#bezahlung).

Die Vorsteuer zählt in der Voranmeldung im Monat des **Belegdatums**, auch bei Ist-Versteuerung; Ausnahmen stehen unter [Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66). Ist die Voranmeldung dafür schon abgegeben, [fragt Haben vor dem Buchen nach](umsatzsteuer-abgeben.md#buchen-in-einen-abgegebenen-zeitraum). 

- **Ungebuchte Belege** zählen nicht; die [Vorprüfung](umsatzsteuer-abgeben.md#vorprüfung) weist darauf hin.
- **Abgelegte und in eine Vorlage übernommene Belege** (Vorlagegrundlagen) sind nie buchbar und zählen nicht zu den offenen Vorgängen.

## So wird gebucht

Unter den Positionen klappst du **So wird gebucht** auf und siehst die Zeilen, mit denen Haben den Beleg buchen würde: Konto, Bezeichnung, Soll und Haben.

- **Aktuell:** Sie folgen dem Stand des Formulars, ohne zu speichern, und ändern sich mit jeder Eingabe.
- **Geldkonten:** Wie im Journal steht der Name des Kontos aus **Bank** dabei.
- **Offen:** Der Abschnitt bleibt offen, auch nach dem Speichern, solange du auf dem Beleg bleibst.

Bucht Haben die Zahlung getrennt (bar oder privat bezahlt, mit § 13b oder einem abweichenden „Bezahlt am“), steht sie als zweite Buchung mit ihrem Tag darunter. Lässt sich so nicht buchen, steht dort der Grund, etwa ein abgeschlossenes Jahr oder eine leere Kasse.

<a id="als-kleinunternehmer"></a>
## Ohne Vorsteuerabzug

Ohne Vorsteuerabzug bucht Haben den Bruttobetrag auf das Aufwandskonto, ohne Vorsteuerzeile; die Vorsteuer kommt nicht in Kz 66. Im Beispiel unter [Die Buchung](#die-buchung) stünden 119,00 € auf 4964 bzw. 6837.

Bei § 13b (Kz 46/47 bzw. 84/85) und, als Kleinunternehmer, beim [Erwerb aus der EU](belege-erwerb.md#als-kleinunternehmer) (Kz 89/93) bleibt die geschuldete Steuer. Sie wird Teil der Ausgabe statt Vorsteuer (Kz 67 bzw. 61).

- Für Leistungen, die du als Kleinunternehmer nach § 19 UStG bekommen hast, buchst du immer so, auch [nach einem Wechsel](#nach-einem-wechsel-beim-kleinunternehmer).
- Mit dem Haken **Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG)** in den Firmendaten gilt es als Vorgabe, etwa bei Heilbehandlung oder Unterricht.
- Am einzelnen Beleg gibst du unter **Abziehbare Vorsteuer in %** den Wert 0 ein; das geht der Firmenvorgabe vor.
- Mit der Kategorie **Geschenke an Geschäftspartner (über 50 € je Empfänger und Jahr, nicht abziehbar)** gilt es für deren Steuersatz, auch gegen Firmenvorgabe und Angabe am Beleg ([Kategorien](belege-kategorien.md)).
- Unterschreitest du bei einem Gegenstand die [Mindestnutzung](belege-privatanteil.md#mindestnutzung-für-den-vorsteuerabzug), entfällt der Abzug für seinen Steuersatz ebenfalls unabhängig von deiner Angabe.

## Nach einem Wechsel beim Kleinunternehmer

Bist du Kleinunternehmer geworden oder zur Regelbesteuerung gewechselt (du berechnest Umsatzsteuer), entscheidet der **Tag der Leistung** über die Vorsteuer, nicht der Eingang der Rechnung und nicht der Tag, an dem du buchst ([UStAE 15.1 Abs. 5 und 6](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/ae-15-1.html)). Das gilt auch bei § 13b, beim Erwerb (Tag der Lieferung) und bei der Einfuhrumsatzsteuer (Tag der Einfuhr).

| Wechsel | Leistung davor | Leistung danach |
| --- | --- | --- |
| [zum Kleinunternehmer](einrichtung-kleinunternehmer.md#wechsel-zum-kleinunternehmer), ab 1. Januar des Jahres, in dem du in den Firmendaten den Haken **Kleinunternehmer nach § 19 UStG** setzt | mit Vorsteuer | ohne |
| zur Regelbesteuerung, ab dem Tag unter [Regelbesteuerung ab](einrichtung-kleinunternehmer.md#wechsel-zur-regelbesteuerung) | ohne | mit Vorsteuer |

- **Tag der Leistung** ist das Ende von **Leistung von/bis**, auch wenn der Zeitraum über den Wechsel reicht ([UStAE 13.1 Abs. 3 Satz 2](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-13/ae-13-1.html)), ohne Angabe das Belegdatum. Trag ihn ein, wenn Leistung und Rechnung auf verschiedenen Seiten des Wechsels liegen, ebenso bei einer Gutschrift für eine Leistung davor (UStAE 19.7 Abs. 8 Satz 2).
- **Monat des Abzugs** ist der übliche ([Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)): Eine Rechnung vom Januar über eine Leistung im Dezember zählt im Januar, auch wenn du dann schon Kleinunternehmer bist. Wie diese Vorsteuer zum Finanzamt kommt, klärst du mit der Steuerberatung.
- **Mehrere Lieferungen oder Teilleistungen**, etwa Miete je Monat, zählen jede für sich (UStAE 15.2 Abs. 2 Satz 11, 13.1 Abs. 2 Satz 3). Liegen sie vor und nach dem Wechsel, erfasse sie als zwei Belege; bei [Teilleistungen je Monat](belege-ausland.md#wann-gemeldet-wird) nach § 13b verlangt Haben das.
- **Vor dem Wechsel bezahlt, danach geleistet:** Für das Gezahlte gilt [UStAE 15.3 Abs. 2](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=44#page=615). Haben beachtet das nicht; kläre den Beleg mit der Steuerberatung.
    - Zur Regelbesteuerung gibt es keinen Abzug, über der Bagatellgrenze aber eine mögliche [Berichtigung](einrichtung-kleinunternehmer.md#wechsel-zur-regelbesteuerung) zu deinen Gunsten.
    - Zum Kleinunternehmer bleibt ein schon vorgenommener Abzug; über der Bagatellgrenze ist er zu [berichtigen](einrichtung-versteuerung.md#wann-sich-die-einstellungen-ändern-lassen).
- **Haken erst später gesetzt:** Warst du schon vorher Kleinunternehmer und hast den Haken **Kleinunternehmer nach § 19 UStG** beim Einrichten nur vergessen, hält Haben die Jahre davor für regelbesteuert. Trag an Belegen aus dieser Zeit bei **Abziehbare Vorsteuer in %** 0 ein.
- **Schon gebuchte Belege** ändern sich nicht. Ist einer falsch gebucht, [storniere ihn und erfasse ihn neu](belege-stornieren.md); fehlte die Vorsteuer, leere dabei **Abziehbare Vorsteuer in %**. Anlagegüter und beim Umzug übernommene Belege lassen sich nicht stornieren; kläre sie mit der Steuerberatung.

## Anteiliger Vorsteuerabzug

Verwendest du einen Einkauf auch für Umsätze ohne Vorsteuerberechtigung, erfasst du unter **Steuer und Währung** im Feld **Abziehbare Vorsteuer in %** den **abziehbaren Anteil**.

- **Wert:** zwischen 0 und 100 %, mit bis zu zwei Nachkommastellen, für den Beleg oder je Steuersatz. Ohne eigene Angabe gilt die Firmenvorgabe.
- **Schlüssel:** Den wirtschaftlich passenden bestimmst du nach [§ 15 Abs. 2–4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html); Haben leitet ihn nicht aus deinem Umsatzverhältnis ab.

Beispiel: 100,00 € netto und 19,00 € Steuer bei 50 % Abzug ergeben 9,50 € Vorsteuer, 109,50 € Aufwand und weiterhin 119,00 € Verbindlichkeit.

Nicht abziehbare Steuer auf Anlagegüter gehört zu deren Anschaffungskosten ([§ 9b EStG](https://www.gesetze-im-internet.de/estg/__9b.html)). Für Leistungen an dich als Kleinunternehmer ist der Vorsteuerabzug auch mit einer eigenen Angabe ausgeschlossen. Bei § 13b und Erwerb mindert der Anteil nur die Vorsteuer, nicht die geschuldete Umsatzsteuer.

**Mit eingeschalteten [Betrieben](buchhaltung-betriebe.md#vorsteuerabzug-je-betrieb):** Vor der Firmenvorgabe gilt der Vorsteuerabzug des Betriebs der Position.

- **Gemischt:** Liegen Positionen desselben Steuersatzes in Betrieben mit und ohne Abzug, zieht Haben die Vorsteuer je Position ab; die nicht abziehbare Steuer bleibt Aufwand des Betriebs ohne Abzug.
- **Kein Prozentsatz:** Liegen die Positionen in mehreren Betrieben, gibt es keinen abweichenden Prozentsatz am Beleg oder Steuersatz.
- **Aufteilen:** Einen Beleg mit gemischtem Satz teilst du bei § 13b oder Erwerb, erstattetem Bezahltem, noch nicht ausgeführter Leistung und Abrechnungen auf.

Beim Buchen hält Haben den angewandten Anteil fest; eine spätere Vorgabe in den Firmendaten oder am Betrieb rechnet ihn nicht neu. Eine Vorsteuerberichtigung nach § 15a UStG rechnet Haben nicht; die Beträge der Steuerberatung trägst du [von Hand](jahreserklaerung-umsatzsteuer.md#berichtigung-nach--15a) ein.

## Gutschrift für schon Bezahltes

Eine Gutschrift mindert entweder ein noch offenes Entgelt (Storno, Preisnachlass vor der Zahlung) oder eines, das du schon bezahlt hast (Guthaben aus einer Jahresabrechnung, Bonus). Bei einem schon bezahlten Entgelt wird die Vorsteuer erst berichtigt, wenn das Geld zurückkommt oder verrechnet wird (§ 17 Abs. 1 Satz 2 und 8 UStG), bei Ist- wie bei Soll-Versteuerung.

Deshalb setzt du an der Gutschrift den Haken **Erstattet bereits Bezahltes**.

- **Wo:** nur an negativen Belegen, die über die Bank bezahlt sind, und nicht bei § 13b, Erwerb oder Einfuhrumsatzsteuer.
- **Ohne Haken:** Haben leitet ihn nicht aus dem Zahlungsstand ab; ohne ihn mindert die Gutschrift die Vorsteuer im Belegmonat.
- **Zu spät:** Ist der Belegmonat schon gemeldet oder das Jahr abgeschlossen, nimmt Haben den Haken nicht mehr an.

Mit dem Haken bucht Haben die Minderung zunächst auf ein Zwischenkonto, das in keiner Kennzahl steht:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 4964 Software und Lizenzen | 6837 Software und Lizenzen | | 100,00 |
| 1548 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 1434 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | | 19,00 |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | 119,00 | |

Kommt das Geld über die Bank zurück oder [verrechnest](belege-verrechnen.md) du die Gutschrift, bucht Haben den Anteil vom Zwischenkonto auf die Vorsteuer des Satzes um (bei 19 % 1548 an 1576 bzw. 1434 an 1406).

Kz 66 mindert sich im Zeitraum der Erstattung oder Verrechnung, bei einer Teilerstattung anteilig. Eine Gutschrift aus Dezember mit Erstattung im Januar mindert die Voranmeldung im Januar. Ausgebuchtes Skonto erstattet nichts und mindert die Vorsteuer nicht.

Hebst du eine Erstattung auf und ordnest sie mit einem früheren Tag neu zu, zählt sie nicht doppelt: Bis zum Tag der [Aufhebung](bank-aufheben.md) gilt die alte Zuordnung, die neue mindert erst ab diesem Tag, was die Aufhebung zurücknimmt.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1548 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 1434 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 19,00 | |
| 1576 Vorsteuer 19 % | 1406 Vorsteuer 19 % | | 19,00 |

Was das Zwischenkonto für die Auswertungen heißt:

- **Voranmeldung:** Die Zeile auf 1548/1434 trägt keine Kennzahl; Kz 66 sieht die Minderung erst mit der Umbuchung. Der [Abgleich](buchhaltung-abgleich.md) lässt beide Buchungen aus.
- **EÜR:** 1548/1434 ist ein Bestandskonto und ändert weder Einnahmen noch Ausgaben; der Saldo läuft ins nächste Jahr.
- **E-Bilanz:** unter den sonstigen Vermögensgegenständen aus Umsatzsteuer, mit Haben-Saldo unter den Verbindlichkeiten aus Umsatzsteuer.
- **DATEV:** Die Zeile geht ohne BU-Schlüssel raus, denn 1548/1434 ist kein Automatikkonto; mit Schlüssel rechnete DATEV die Steuer ein zweites Mal heraus.
- **Kontenrahmenwechsel:** Wird die Gutschrift erst nach dem Wechsel ausgeglichen, bucht die Umbuchung im neuen Rahmen (1434 an 1406); der Saldo des alten Kontos bleibt als Bestand stehen.
