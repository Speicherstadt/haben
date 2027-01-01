---
title: "Mahnen: Erinnerung, Mahnung und Verzugszinsen"
description: >-
  Überfällige Rechnungen mahnen: drei Stufen, Mahngebühr, Verzugszinsen und Verzugspauschale, Erinnerungen vorbereiten lassen und Kunden ausnehmen.
---

# Mahnen

Zahlt ein Kunde nicht bis zur [Fälligkeit](rechnungen-zahlung.md#fälligkeit), erinnerst oder mahnst du ihn.

## Wer überfällig ist

Die folgenden Einstiege zum Mahnen erscheinen, wenn **Mahnwesen** unter [Einstellungen › Bereiche](einrichtung-fragen.md#bereiche-ausblenden) eingeschaltet ist. Bereits erstellte Mahnungen kannst du weiterhin als PDF öffnen.

Unter **Rechnungen › Mahnwesen** stehen alle überfälligen Rechnungen: festgeschrieben, nicht storniert, mit offenem Betrag und abgelaufener Fälligkeit.

Ob eine Rechnung bezahlt ist, ergibt sich aus den Zuordnungen im [Bankabgleich](bank.md), auch zu [von Hand eingetragenen](bank-von-hand.md) Umsätzen, und den Bareinnahmen im [Kassenbuch](kasse-rechnung.md#rechnung-bar-bezahlt).

Je Rechnung siehst du, auch am Handy, ihre Nummer mit Link auf die Rechnung, wie viele Tage sie überfällig ist, den offenen Betrag und die letzte Mahnung mit ihrer Frist.

Der Knopf rechts schlägt die nächste Stufe vor:

| Stufe | Titel auf dem Schreiben |
|---|---|
| Zahlungserinnerung | Zahlungserinnerung |
| 1. Mahnung | Mahnung |
| Letzte Mahnung | Letzte Mahnung, mit Hinweis auf gerichtliche Schritte |

Läuft die Frist der letzten Mahnung noch, steht unter „Zuletzt“ „Frist läuft bis …“. Mahnen kannst du trotzdem.

Bei einer aus sevDesk übernommenen Rechnung zählt die Mahnstufe aus sevDesk mit ([Mahnungen aus sevDesk](sevdesk-vorlagen.md#mahnungen)).

Rechnungen, die ein eigener Dienst über die REST-API anlegt, kann er mit eigenem Recht auch selbst mahnen, nie aber, solange eine passende Zahlung im Bankabgleich auf ihre Zuordnung wartet ([Rechnungen mahnen](api-mahnen.md)).

Gemahnt wird der volle offene Betrag, bei einer [Ratenzahlung](rechnungen-raten.md#ratenzahlung) nur, was an Raten fehlt.

Das Schreiben nennt dann jede fehlende Rate mit ihrem Termin.

Sind alle gemahnten Raten bezahlt, beginnt die nächste verpasste wieder mit der Zahlungserinnerung.

Bot die Rechnung [Skonto](rechnungen-zahlung.md#skonto) an, ist dessen Frist bei der Mahnung vorbei, denn sie endet spätestens mit dem Zahlungsziel. Das Schreiben sagt deshalb unter der Zahlungsaufforderung, dass das Skonto entfallen ist.

## Mahnung erstellen

Im Formular legst du fest:

| Feld | Bedeutung |
|---|---|
| Stufe | Vorschlag ist die nächste, frühere sind gesperrt; beim Wechsel tauscht Haben Einleitung und Schluss gegen die Vorlage der Stufe |
| Neue Zahlungsfrist | Vorschlag: heute plus die Frist aus den Einstellungen (10 Tage) |
| Mahngebühr | Vorschlag je Stufe aus den Einstellungen, höchstens 1.000 € |
| Verzugszinsen | Basiszinssatz plus Aufschlag, [siehe unten](#verzugszinsen) |
| Verzugspauschale | 40 € nach § 288 Abs. 5 BGB, nur gegenüber Geschäftskunden. Von Mahngebühr und Pauschale zählt nur der höhere Betrag. |
| Einleitung und Schluss | Vorlage je Stufe oder der [Standard-Textbaustein](rechnungen-texte.md#standard-je-belegart) der Stufe, frei änderbar, auch [fett, kursiv und Listen](rechnungen-texte.md#fett-kursiv-unterstrichen-und-listen). Die Anrede ist die erste Zeile der Einleitung. Du kannst sie ändern oder löschen |

### Verzugszinsen

- **Geschäftskunde:** Basiszinssatz plus 9 Prozentpunkte.
- **Verbraucher:** Basiszinssatz plus 5 Prozentpunkte (§ 288 BGB).
- **Zeitraum:** taggenau ab dem Tag nach der Fälligkeit bis heute, auf 365 Tage, auf den offenen Betrag.
- **Raten:** auf jede fehlende ab dem vereinbarten Termin, auch wenn du den Rest früher fällig gestellt hast (§ 286 BGB).
- **Voraussetzung:** nur mit Basiszinssatz in den Einstellungen.

### Vorschau und erstellen

Die Karte **Forderung** zeigt den Gesamtbetrag. Oben rechts im Kopf, am Handy in der Leiste unten:

- **Vorschau** zeigt das Blatt der Mahnung, während du änderst ([wie bei der Rechnung](rechnungen-entwurf.md#vorschau)).
- **Entwurf als PDF herunterladen** im Menü **⋯** lädt sie mit dem Vermerk „ENTWURF“ herunter, ohne zu speichern ([Entwurf als PDF](rechnungen-entwurf.md#entwurf-als-pdf)).
> [!WARNING]
> Eine erstellte Mahnung ist wie ein verschicktes Schreiben unveränderlich; eine falsche ersetzt du durch eine neue.

- **… erstellen** (am Handy **Erstellen**) fragt nach, speichert dann die Mahnung mit PDF und öffnet es: im Briefbogen der Rechnung mit Rechnungsnummer und -datum, Fälligkeit, offenem Betrag, Gebühren und Zinsen, Gesamtbetrag und Zahlungsaufforderung mit IBAN.

    Hat sich inzwischen der Betrag geändert, etwa durch eine Teilzahlung, oder der Name des Kunden, speichert Haben nichts und fragt mit den neuen Angaben erneut nach.

    Ist nichts mehr offen oder die Frist verstrichen, meldet Haben das stattdessen. Deine Texte bleiben dabei stehen.

Auf der Seite der Rechnung stehen alle Mahnungen mit Link zum PDF, bei überfälligen, nicht [ausgenommenen](#vom-mahnen-ausnehmen) Rechnungen auch der Knopf für die nächste Stufe.

Jede Mahnung lässt sich auf der Seite der Rechnung **per E-Mail** schicken, mit dem PDF der Mahnung im Anhang (siehe [Per E-Mail versenden](rechnungen-versenden.md#per-e-mail-versenden)). Daneben steht [**Teilen**](rechnungen-liste.md#teilen), wenn dein Browser das kann.

## Gebühren und Zinsen buchen

Mahngebühren und Verzugszinsen sind keine Rechnung und erhöhen nicht die Forderung.

Zahlt der Kunde mehr als die Rechnung, ordnest du im Bankabgleich die Rechnung und den Rest als **Mahngebühren und Verzugszinsen** zu. Gebucht wird Bank an 2650 bzw. 7100 „Sonstige Zinsen und ähnliche Erträge“, ohne Umsatzsteuer (Schadensersatz, kein Entgelt).

Zur Zuordnung in der EÜR siehe [Einnahmen ohne gesonderte Umsatzsteuer](auswertungen-euer.md#einnahmen-ohne-gesonderte-umsatzsteuer). Hat der Kunde nur zu viel überwiesen und bekommt es zurück, ist der Rest eine [Überzahlung](bank-ueberzahlung.md#überzahlung-eines-kunden).

## Zahlungserinnerungen vorbereiten lassen

Bei Kunden, die eine Rechnung gern übersehen, legt Haben dir die Zahlungserinnerung fertig zur Freigabe vor. Ohne deinen Klick geht nichts hinaus.

1. Schalte beim Kunden unter [Weitere Angaben](kontakte-felder.md#weitere-angaben) **Zahlungserinnerungen vorbereiten** ein. Ab Werk ist das aus.
2. Ist eine seiner Rechnungen 7 Tage überfällig, steht sie unter **Rechnungen › Mahnwesen › Zahlungserinnerungen freigeben**, mit Empfänger und offenem Betrag. **Zu erledigen** auf der Übersicht nennt die Zahl. Die Tage änderst du unter **Einstellungen › Firma › Mahnwesen**.
3. Wähle ab, was nicht hinausgehen soll, und sende den Rest gesammelt.

Gesendet wird die erste Stufe mit den Texten und der E-Mail-Vorlage der Zahlungserinnerung, ohne Gebühr, Verzugspauschale und Zinsen, mit der Zahlungsfrist aus den Einstellungen.

Sie geht an die Adresse, an die Haben die Rechnung zuletzt geschickt hat. Bei einem [Sammelkontakt](rechnungen-fremdsystem-kunden.md#buchung-und-mahnung) zählt nur die E-Mail-Adresse des Empfängers auf der Rechnung. Fehlt sie oder seine Anschrift, hält Haben die Erinnerung an.

An der Rechnung steht sie wie jede andere, mit dem Zusatz „von Haben vorbereitet“. Alle weiteren Stufen erstellst du selbst.

Haben hält eine Erinnerung an und nennt den Grund, wenn

- im Bankabgleich ein Eingang wartet, der zur Rechnung passen kann, oder irgendeiner vom Kunden (beim Sammelkontakt vom [Empfänger](rechnungen-fremdsystem-kunden.md#empfänger)), auch über einen anderen Betrag oder erst vorgemerkt,
- das Konto auf der Rechnung nicht im Bankabgleich ist oder dort Umsätze fehlen:
    - Vom Rechnungsdatum bis vor höchstens drei Tagen müssen sie ohne Lücke da sein.
    - Umsätze von Hand und gefilterte Exporte zählen nicht.
    - Nennt eine Datei weder Zeitraum noch Saldo, etwa von N26, C24 oder der Commerzbank, zählen ihr erster und letzter Umsatz. Ob zwischen zwei solchen Dateien eine fehlt, erkennt Haben nicht.
- Haben die Rechnung nicht per E-Mail gesendet hat, auch wenn sie [als versendet markiert](rechnungen-versenden.md#anders-versendet) ist,
- die Rechnung vom Mahnen [ausgenommen](#vom-mahnen-ausnehmen), abgetreten, als bereits bezahlt ausgestellt oder in fremder Währung ist oder per Lastschrift eingezogen wird.

Beim Senden prüft Haben jede Rechnung noch einmal.

Ist inzwischen eine Zahlung da oder haben sich Betrag oder Empfänger geändert, geht diese Erinnerung nicht hinaus.

Haben bereitet je Rechnung höchstens eine vor, und keine, wenn es schon eine Mahnung gibt, auch eine aus der bisherigen Buchhaltung.

Scheitert der Versand, steht sie mit dem Grund unter **Nicht gesendet**, und beim nächsten Versuch geht dieselbe hinaus.

Wurde der Versand unterbrochen, weiß Haben nicht, ob die E-Mail ankam: Diese wählst du selbst aus, nachdem du im Postfach nachgesehen hast.

Ist der letzte Tag der Frist erreicht, steht sie unter **Angehalten**, und du mahnst von Hand.

## Vom Mahnen ausnehmen

Beanstandet der Kunde eine Rechnung oder hat er die Zahlung zugesagt, nimmst du sie vom Mahnen aus, mit Datum und kurzem Grund.

**Nicht mahnen bis …** findest du in der Liste im Menü **⋯** der Zeile oder auf der Seite der überfälligen Rechnung.

- Die Rechnung bleibt offen und überfällig und zählt überall weiter mit. Gebucht wird nichts, die Voranmeldung ändert sich nicht.
- Bis einschließlich des Datums steht sie im Mahnwesen unter **Vom Mahnen ausgenommen**, mit Datum und Grund statt der letzten Mahnung. Es entsteht keine Mahnung, auch nicht als Entwurf oder über die [REST-API](api-mahnen.md), und eine vorhandene geht nicht per E-Mail hinaus.
- Am Tag danach ist sie von selbst wieder dabei. **Aufheben** geht jederzeit.
- Der Grund ist nur intern und steht auf keinem Schreiben. Setzen und Aufheben stehen im Änderungsprotokoll.

## Verjährung zum Jahresende

Ab dem 1. Oktober meldet die [Übersicht](einrichtung-oberflaeche.md#die-übersicht) offene Rechnungen, die **voraussichtlich** am 31.12. verjähren. Eine Mahnung allein hält die Verjährung nicht auf; hemmen kann sie etwa die Zustellung eines Mahnbescheids (§ 204 Abs. 1 Nr. 3 BGB).

Haben rechnet mit der regelmäßigen Frist: drei Jahre (§ 195 BGB) ab dem Ende des Jahres, in dem der Anspruch entstanden ist (§ 199 Abs. 1 BGB). Dafür nimmt es die Jahre von Leistung (ohne Angabe das Rechnungsdatum) und Fälligkeit, bei Raten die Fälligkeit laut Rechnung. Liegen sie in verschiedenen Jahren, zählt das frühere; der Hinweis kommt dann im Zweifel zu früh und im späteren Jahr nicht noch einmal.

Gezählt wird, was der Kunde noch schuldet, Korrekturen abgezogen. Ausgebuchte, bezahlte, stornierte und [abgetretene](rechnungen-zahlungswege.md) Rechnungen fehlen.

Eine Teilzahlung unterdrückt den Hinweis nicht. Sie kann als Anerkenntnis die Frist neu beginnen lassen (§ 212 Abs. 1 Nr. 1 BGB); darauf weist der Text hin.

> [!NOTE]
> Fachlich noch abzustimmen: dass bei verschiedenen Jahren das frühere zählt und dass der Hinweis auch nach einer Teilzahlung bleibt.

Der Hinweis ist keine Rechtsauskunft. Haben berücksichtigt nicht,

- eine Hemmung, etwa durch Verhandlungen (§ 203 BGB) oder Mahnbescheid (§ 204 BGB),
- einen Neubeginn (§ 212 BGB), auch durch ein anderes Anerkenntnis,
- andere Fristen, etwa zehn Jahre beim Kaufpreis für ein Grundstück (§ 196 BGB), oder vertraglich geänderte.

Ob eine Forderung verjährt ist, klärst du im Zweifel mit einer Anwältin oder einem Anwalt.
