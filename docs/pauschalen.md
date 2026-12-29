---
title: "Pauschalen ohne Beleg"
description: >-
  Betriebsausgaben ohne Rechnung buchen: Homeoffice, Arbeitszimmer, Fahrten mit dem eigenen Fahrzeug,
  Verpflegung und Wege zur Betriebsstätte.
---

# Pauschalen ohne Beleg

Unter **Pauschalen** trägst du Betriebsausgaben ein, für die es keine Rechnung gibt. Pauschalen gibt es nur im Einzelunternehmen; bei einer GbR, GmbH oder UG fehlen sie im Menü ([Rechtsform](einrichtung-rechtsform.md#rechtsform-einzelunternehmen-ek-gbr-gmbh-oder-ug)).

## So trägst du eine Pauschale ein

1. Halte fest, wann du wo warst, zum Beispiel im Kalender oder im [Fahrtenbuch](fahrtenbuch.md). Das Finanzamt kann danach fragen.
2. Trag die Pauschale unter **Pauschalen** ein. Die Eingabe in Haben ist der Eigenbeleg.
3. Haben bucht sie sofort als Ausgabe an Privateinlage, weil du sie privat getragen hast.

In der [Anlage EÜR](jahreserklaerung-euer.md) landet sie in der passenden Zeile. Ein „Bezahlt am“ gibt es nur an privat bezahlten Belegen ([Belege bezahlen](belege-bezahlen.md#bezahlung)).

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-domain: **[Homeoffice](pauschalen-homeoffice.md)**

    Tagespauschale je Monat eintragen.

- :material-domain: **[Arbeitszimmer](pauschalen-arbeitszimmer.md)**

    Jahrespauschale und ihr Verhältnis zum Homeoffice.

- :material-truck-outline: **[Fahrten](pauschalen-fahrten.md)**

    Eigenes Fahrzeug und Wege zur Betriebsstätte.

- :material-receipt-text-outline: **[Verpflegung](pauschalen-verpflegung.md)**

    Reisen im Inland und Ausland.

</div>

## Buchung und Storno

Jede Pauschale wird beim Eintragen gebucht und festgeschrieben, zum Beispiel Homeoffice:

| Soll | Haben | Betrag |
|---|---|---|
| 4287 Tagespauschale für die Tätigkeit in der häuslichen Wohnung | 1890 Privateinlagen | 72,00 € |

Die Einlage erscheint in der Anlage EÜR bei den Einlagen. Umsatzsteuer und Vorsteuer sind nicht betroffen.

### Kostenstelle

Gibt es KOST1-Kostenstellen, kannst du über dem Formular unter **Kostenstelle** eine wählen. Sie bleibt nach dem Buchen und beim Wechsel der Art stehen, bis du sie änderst.

Haben setzt sie an die Aufwandszeile, die Einlage trägt keine; die Liste zeigt sie in der Spalte **KOST1**. Der Storno übernimmt sie.

### Stornieren

Eine falsche Eingabe hebst du mit **Stornieren** auf. Die Rückfrage nennt Datum oder Monat mit Jahr, Beschreibung, Angaben und Betrag der Zeile.

- Haben schreibt eine Gegenzeile mit negativem Betrag und eine Gegenbuchung am selben Tag, auf die Konten der ursprünglichen Buchung.
- Das Original bleibt durchgestrichen stehen.
- Danach trägst du die Pauschale richtig neu ein.

Ändern oder Löschen geht nicht (GoBD). Ein Datum bzw. bei Homeoffice und Wegen zur Betriebsstätte ein Monat in der Zukunft ist nicht möglich.

Im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport) stehen die Pauschalen mit allen Angaben und der KOST1 in `pauschalen/pauschalen.csv`.
