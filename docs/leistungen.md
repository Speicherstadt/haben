---
title: "Zeiteinträge erfassen"
description: >-
  Zeiteinträge je Kunde mit Stundensatz erfassen, von Hand oder aus einem Zeiterfassungsprogramm wie Kimai über
  die REST-API, als Grundlage für die Rechnung.
---

# Zeiteinträge

Unter **Zeiteinträge** erfasst du abrechenbare Zeit je Kunde: Arbeitstag, Dauer oder Uhrzeit von–bis, Tätigkeit und Stundensatz.

Wer nach Stunden abrechnet, hat die Zeiten dort, wo auch die Rechnung entsteht, und muss sie nicht aus einem anderen Programm abtippen.

Eine Zeiterfassung wie Kimai oder Toggl schickt ihre Einträge über die [REST-API](api-leistungen.md#leistungen-und-zeiterfassung) an Haben; offene Zeiten aus FastBill und MOCO holt der Umzug ([FastBill](fastbill.md#offene-zeiten), [MOCO](moco.md#offene-zeiten)), aus Papierkram die Zeiteinträge im Jahres-ZIP ([Papierkram](papierkram-abbildung.md#zeiteintraege)).

Eine Buchung entsteht aus einem Eintrag nicht: Er ist die Grundlage, aus der die Rechnung wird ([Abrechnen](leistungen-abrechnen.md)).

Gebucht wird wie immer erst, wenn du die Rechnung festschreibst.

## Einträge anlegen

**Neuer Eintrag** öffnet das Formular:

| Feld | Bedeutung |
| --- | --- |
| Kunde | Nur Kunden stehen zur Wahl, kein reiner Lieferant und kein archivierter Kontakt; der Eintrag gehört diesem Kunden. |
| Arbeitstag | Der Tag, an dem du gearbeitet hast. |
| Zeit erfassen als | **Nur Dauer** oder **Von/Bis**. |
| Dauer | Als `1:30`, als Dezimalzahl `1,5` oder in Minuten `90 min`. Mindestens eine Minute, höchstens 24 Stunden; für mehr Zeit legst du mehrere Einträge an. |
| Von und Bis | Uhrzeiten am Arbeitstag, etwa `9:00` und `10:30`; die Dauer ergibt sich daraus. Ein Eintrag kennt keine Pause und endet am selben Tag, spätestens um 23:59: Bei einer Pause oder über Mitternacht legst du zwei Einträge an. |
| Abrechenbare Dauer | Optional. Leer gilt die erfasste Dauer. Eine andere Dauer, wenn du nur einen Teil berechnest, etwa 1:00 bei 1:30 erfasst. |
| Nicht abrechenbar | Erfasst, kommt aber nie in einen Rechnungsentwurf, etwa interne Zeit. Der Eintrag zählt in der Liste mit seiner Dauer, aber ohne Betrag. |
| Artikel | Optional. Zur Wahl stehen [Artikel](rechnungen-artikel.md#artikelkatalog) mit der Einheit Std. oder einer [eigenen Einheit](rechnungen-artikel.md#eigene-einheiten) mit dem Code `HUR`; dann kommen Satz und Text der Position aus dem Artikel, siehe [Sätze aus Artikeln](#sätze-aus-artikeln). |
| Projekt | Optional, freier Text zum Gruppieren und Filtern. Haben hat keine Projektverwaltung: keine Budgets und keine eigenen Sätze je Projekt, siehe [Roadmap](roadmap.md#bewusst-nicht). |
| Stundensatz | Optional. Ohne Angabe nimmt Haben den Satz des Kunden, siehe unten. Mit Artikel gesperrt. |
| Tätigkeit | Optional. Steht später im [Stundennachweis](leistungen-abrechnen.md#stundennachweis) zur Rechnung. |

Die Liste zeigt die neuesten Arbeitstage zuerst, innerhalb eines Tages die späteste Uhrzeit, bei Einträgen mit Von und Bis unter dem Tag die Uhrzeit.

- **Filter:** Kunde, Artikel, Zeitraum, Projekt, Tätigkeit und **Stand** (offen, abgerechnet, nicht abrechenbar). Die Kundenauswahl zeigt Kunden mit Einträgen. Die Adresse behält die gewählten Filter.
- **Summen:** Unter der Liste stehen Anzahl, Stunden und Summe der Einträge im Filter; ein Eintrag ohne Stundensatz zählt in der Summe nicht mit.
- **Ändern und löschen** geht, solange ein Eintrag auf keiner Rechnung steht. Jede Änderung steht im Änderungsprotokoll.
- **Vom Kontakt aus:** **Zeiteinträge** auf der Kontaktseite zeigt die Einträge des Kunden ([Kontakte](kontakte-rechnungen.md#rechnungen-und-belege-am-kontakt)).

## Stundensatz

Den Stundensatz eines Kunden pflegst du im **Kontakt** unter **Weitere Angaben › Stundensatz**. Er ist die Vorgabe für neue Einträge dieses Kunden.

Jeder Eintrag ohne [Artikel](#sätze-aus-artikeln) **behält den Satz vom Anlegen** als Kopie. Erhöhst du später den Satz am Kunden, bleiben bestehende Einträge bei ihrem Satz; nur neue bekommen den neuen.

So ändert sich der Betrag von Zeit, die schon erfasst ist, nicht rückwirkend.

Hat der Kunde beim Anlegen keinen Satz und gibst du keinen an, bleibt der Eintrag ohne Satz; in der Liste steht dann „fehlt“. Den Satz trägst du am Eintrag nach.

Der Betrag eines Eintrags ist die abrechenbare Dauer mal Stundensatz, auf ganze Cent gerundet: 90 Minuten zu 95,00 € sind 142,50 €, bei einer abrechenbaren Dauer von 1:00 sind es 95,00 €.

Ein nicht abrechenbarer Eintrag hat keinen Betrag.

## Sätze aus Artikeln

Wer verschiedene Leistungen zu verschiedenen Sätzen abrechnet, etwa Beratung und Entwicklung, legt sie als [Artikel](rechnungen-artikel.md#artikelkatalog) mit der Einheit Std. an und wählt den Artikel am Eintrag. Der Eintrag hat dann keinen eigenen Satz:

Es gilt der Nettopreis des Artikels, auf Rechnungen ohne Umsatzsteuer (etwa Kleinunternehmer oder § 13b) sein Preis unverändert.

- **Preis ändern:** Anders als beim Satz des Kunden zählt er **beim Abrechnen**. Offene Einträge ändern sich mit, abgerechnete behalten ihren Satz.
- **Artikel archivieren:** Für neue Einträge steht er nicht mehr zur Wahl, offene rechnen weiter mit seinem letzten Preis ab.
- **Einheit umstellen,** etwa auf Tage: Offene Einträge lassen sich erst wieder abrechnen, wenn er in Stunden rechnet oder am Eintrag ein anderer Artikel steht.
- **Artikel vom Eintrag nehmen:** Ohne eigene Angabe gilt der Satz des Kunden.
- **[Rabatt je Kunde](rechnungen-artikel.md#rabatte-je-kunde):** Liste und Summen der Zeiteinträge rechnen ihn nicht ein, erst das Abrechnen.

## Einträge aus einer Zeiterfassung

Zeiterfassungsprogramme liefern Einträge über die [REST-API](api-leistungen.md#leistungen-und-zeiterfassung); schickt ein Programm denselben Eintrag noch einmal, aktualisiert Haben ihn, statt ihn zu verdoppeln.

Beim Bearbeiten steht, woher ein Eintrag kommt, etwa „Übernommen aus kimai“. Ein Beispiel steht unter [Zeitbuchungen aus Kimai holen](api-leistungen.md#zeitbuchungen-aus-kimai-holen). Der [Zugang der Steuerberatung](steuerberatung.md) sieht die Seite nicht: Zeiteinträge sind keine Buchführungsunterlage.

Weiter geht es mit [Zeit abrechnen](leistungen-abrechnen.md).
