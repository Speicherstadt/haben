---
title: "Belegliste: Status, Filter, Suche und ZIP"
description: >-
  Belege finden, filtern und als ZIP laden. Was die Status wie „Zu prüfen“, „Wartend“ oder „Bezahlt“ bedeuten und
  wann Haben Dubletten markiert.
---

# Liste und Status

Das Suchfeld über der Liste filtert nach Lieferant, Rechnungsnummer, Dateiname und Bruttobetrag, ab drei Zeichen auch nach [Notiz, Beschreibung der Positionen und Text im PDF](suche.md#was-sie-findet); die [Schnellsuche](suche.md) sucht über alle Bereiche.

Die Liste zeigt je Beleg ein kleines Bild der ersten Seite, Datum, Lieferant mit Rechnungsnummer und Quelle (ZUGFeRD, XRechnung, KI oder Hand), Kategorie mit Kontonummer, Bruttobetrag und Status.

- **Aufteilung:** Statt der Kategorie steht „Aufgeteilt auf 3 Zeilen“.
- **Vorlagegrundlage:** In der Betragsspalte steht „Abschlag“ nur bei angekündigtem Abschlag; ohne ihn (etwa bei einem Vertrag) **„Vertrag“**, abgelegt „–“.

Unter „Zu prüfen“ steht, wann der Beleg hochgeladen wurde. Ein aus einem [Dauerbeleg](belege-dauerbelege.md) angelegter Termin-Beleg nennt stattdessen „angelegt“ mit Tag.

Ein Klick auf das Bild öffnet das Dokument mit seinen Angaben, der Rest der Zeile die Seite des Belegs. Ohne gewählte Spalte steht der zuletzt hochgeladene Beleg oben. Die Liste zeigt höchstens 500 Belege; Suche, Filter und Sortierung gelten trotzdem für alle.

## Mögliche Dubletten

Hat derselbe Lieferant die Rechnungsnummer noch auf einem anderen, nicht stornierten Beleg, steht unter der Zeile **Mögliche Dublette**, bei mehreren Treffern mit deren Zahl, ab 100 „Über 99 mögliche Dubletten“.

- **Link:** öffnet den anderen Beleg, bei mehreren den mit dem jüngsten Belegdatum, auch wenn der Filter ihn gerade ausblendet.
- **Stornierte Belege** tragen das Merkmal nicht. Was als Dublette gilt, steht unter [Buchen](belege-buchen.md).

## Filtern, sortieren, teilen

| Filter | zeigt |
| --- | --- |
| **Alle** | alle Belege |
| **Zu prüfen** | ungebuchte ohne Vorlagegrundlagen und ohne die auf den Umrechnungskurs wartenden |
| **Kein Beleg** | laut KI keiner, weder abgelegt noch in einer Vorlage |
| **In Vorlage** | in einen Dauerbeleg übernommen |
| **Abgelegt** | kein Buchungsbeleg, als Gutschrift oder als Ausgangsrechnung übernommen |
| **Gebucht** | gebuchte, dazu die auf den Umrechnungskurs wartenden |
| **Abzurechnen** | [an Kunden weiterberechnet](belege-weiterberechnen.md), aber noch nicht abgerechnet (nur solange es welche gibt) |

Ohne Wahl öffnet die Liste mit **Zu prüfen**, solange dort Belege warten, sonst mit **Alle**; kommst du mit einer Suche, zeigt sie **Alle**.

- **Zeitraum wählen:** Jahr, Quartal, Monat oder **Von** und **Bis** nach Belegdatum; ohne Belegdatum zählt der Tag des Hochladens. Der Link **Zu den Belegen** aus der [BWA](bwa-hinweise.md) wählt **Offen im Zeitraum**: alle ungebuchten Belege des Zeitraums, auch ohne Belegdatum.
- **Sortieren:** über die Spaltenköpfe Datum, Lieferant, Kategorie, Brutto und Status.

Filter, Suche, Zeitraum und Sortierung stehen in der Adresse; ein Link zeigt dieselbe Liste.

## Als ZIP herunterladen

**Als ZIP herunterladen (14)** über der Liste packt alle Belege, die der Filter gerade findet, etwa die eines Lieferanten aus einem Quartal für einen Förderantrag.

- **Inhalt:** je Beleg die Originaldatei mit Datum, Nummer und Lieferant im Namen (`2026-04-14_4711-Bürobedarf-Köhler.pdf`), dazu `belege.csv` mit den Beträgen in Euro.
- **Aufbau und Grenze:** wie bei der [Rechnungsliste](rechnungen-liste.md#liste-als-zip).
- **Ohne Steuer und Betrag:** Bei § 13b und innergemeinschaftlichem Erwerb steht dort wie auf dem Beleg keine Steuer; abgelegte Belege und Verträge stehen ohne Betrag da.
- **Ungebuchte** kommen mit; ohne Belegdatum beginnt der Name mit `ohne-Datum`.

Mit **Original herunterladen** im Menü **⋯** bekommst du die Datei so zurück, wie du sie hochgeladen hast. Für HEIC und für XML, das Haben nicht [als E-Rechnung anzeigen](belege-e-rechnung.md#e-rechnung-ansehen) kann, zeigt es keine Vorschau, sondern einen Link zum Öffnen der Datei.

## Status

| Status | Bedeutung |
| --- | --- |
| Wartet auf Auslesung | In der [Warteschlange](belege-ki.md#warteschlange-und-grenzen) der KI; das Formular ist gesperrt. |
| Wird ausgelesen | Die KI liest den Beleg gerade; das Formular ist gesperrt. |
| Zu prüfen | Bereit zur Prüfung, noch nicht gebucht. |
| Kein Beleg? | Laut KI kein Beleg, offen ([Anhänge ohne Beleg](belege-vertraege.md)). |
| In Vorlage übernommen | Nicht buchbar, hängt an einem Dauerbeleg mit derselben Datei (siehe unten). |
| Abgelegt | Nicht buchbar: kein Buchungsbeleg oder als Gutschrift oder Ausgangsrechnung übernommen. |
| Prüfen | Der Beleg ist nicht ausgelesen; der Grund steht am Beleg. |
| Gebucht | Festgeschrieben, bar oder privat bezahlt (mit dem Buchen erledigt). |
| Wartend | Zum Buchen freigegeben, wartet auf den USt-Umrechnungskurs ([Fremdwährung](belege-fremdwaehrung.md)). |
| Offen | Gebucht, über das Geschäftskonto zu bezahlen, noch keine Zahlung zugeordnet; „fällig …“, wenn vorhanden. |
| Teilbezahlt | Gebucht, ein Teil ist zugeordnet, ausgebucht oder verrechnet; „100,00 € von 238,00 €“. |
| Bezahlt | Gebucht und ganz bezahlt, auch mit ausgebuchtem Skonto oder verrechnet; mit Tag der letzten Zahlung. |
| Storniert | Gebucht und per Gegenbuchung aufgehoben ([Stornieren](belege-stornieren.md)). |

- **Kein Beleg?:** weder abgelegt noch in einer Vorlage, noch nicht gebucht.
- **In Vorlage übernommen:** angekündigter Abschlag (nicht bei einer Zeitraum-Abrechnung mit mindestens einem erkannten nicht-null-Wert (Aufwand, Zahlung oder Saldo), auch wenn sie einen künftigen Abschlag nennt) oder „Kein Beleg?“ (Vertrag) an einem Dauerbeleg mit derselben Datei.
    - Statt Positionen steht „Abschlag laut Schreiben“ (bei negativem Betrag „Betrag laut Schreiben“), wenn ein Betrag gelesen wurde.
- **Abgelegt:** „als Gutschrift“ oder „als Ausgangsrechnung“. Rückgängig zu machen, bei einer Ausgangsrechnung aus derselben Datei erst nach deren Storno.
- **Gebucht:** Im Kopf der Belegseite, in der Schnellsuche und am Kontakt heißt jeder gebuchte, nicht stornierte Beleg so.
- **Wartend:** Haben versucht die Buchung, sobald der Kurs des Monats da ist.
- **Offen, Teilbezahlt, Bezahlt:** Zahlungen kommen aus dem [Bankabgleich](bank.md) oder dem [Verrechnen](belege-verrechnen.md); einzeln stehen sie unter [Zahlungen](belege-bezahlen.md#zahlungen-am-gebuchten-beleg).
