---
title: "Fahrtenbuch: Kilometer und betrieblicher Anteil"
description: >-
  Fahrten je Fahrzeug mit Kilometerstand festhalten, betrieblichen Anteil ausrechnen, als CSV und PDF
  ausgeben. Einträge sind sofort fest.
---

# Fahrtenbuch

Unter **Fahrtenbuch** hältst du Fahrten je Fahrzeug fest, privat oder betrieblich, in jeder Rechtsform. Haben rechnet daraus die Kilometer je Art und den betrieblichen Anteil. Gebucht wird dort nichts.

## Wofür du es brauchst

| Zweck | Zeitraum | Was genügt |
| --- | --- | --- |
| Als Einzelunternehmen oder GbR zeigen, dass ein Fahrzeug zu mehr als 50 % betrieblich genutzt wird, etwa für die [1-%-Regel](anlagen.md#private-nutzung-von-firmenwagen) | zusammenhängend und repräsentativ, in der Regel drei Monate | betriebliche Fahrten mit Anlass und Strecke, Kilometerstand zu Beginn und am Ende |
| Private Nutzung mit den tatsächlichen Kosten statt nach der 1-%-Regel ansetzen | das ganze Jahr, ohne Lücke | jede Fahrt mit allen Angaben, zeitnah eingetragen |
| Fahrten mit dem Privatfahrzeug belegen, die du als [Pauschale](pauschalen.md#fahrten-mit-dem-privatfahrzeug) buchst | die einzelnen Fahrten | Anlass, Dauer und Weg der Reise; das Fahrtenbuch ist ein möglicher Nachweis (R 9.4 Satz 5 LStR) |

Quellen: BMF-Schreiben vom 18.11.2009 (BStBl I S. 1326), [Rn. 4 bis 7 und 21 bis 32](https://esth.bundesfinanzministerium.de/esth/2024/C-Anhaenge/Anhang-16/III/inhalt.html), und [R 8.1 Abs. 9 Nr. 2 LStR](https://lsth.bundesfinanzministerium.de/lsth/2026/A-Einkommensteuergesetz/II-Einkommen-2-24b/4-Ueberschuss-d-Einnahmen-ueber-die-Werbungsk-8-9a/Paragraf-8/inhalt.html). Ob das Finanzamt ein Fahrtenbuch anerkennt, entscheidet es im Einzelfall.

## Fahrzeug anlegen

Ein Fahrzeug hat eine Bezeichnung, ein Kennzeichen und eine Zuordnung: **Privates Fahrzeug** oder **Betriebliches Fahrzeug**. Ein betriebliches kannst du mit seiner [Anlage](anlagen.md) oder dem [gemieteten oder geleasten Fahrzeug](anlagen.md#gemietete-und-geleaste-fahrzeuge) verknüpfen; an deren Buchungen ändert das nichts.

- Bezeichnung und Kennzeichen änderst du jederzeit unter **Bearbeiten**.
- Die Zuordnung steht ab dem ersten Eintrag fest. Wechselt das Fahrzeug zwischen privat und betrieblich, legst du es neu an.
- Ein Fahrzeug, das du nicht mehr fährst, archivierst du unter **⋯**. Seine Einträge bleiben sichtbar und im Export. Löschen lässt es sich nicht.

## Fahrten eintragen

| Art | Angaben |
| --- | --- |
| Betriebliche Fahrt | Datum und Kilometerstand zu Beginn und am Ende, Ziel, Zweck; Geschäftspartner, wenn du jemanden besucht hast; Umweg, wenn du einen gefahren bist |
| Weg zur Betriebsstätte, auch Familienheimfahrt bei doppelter Haushaltsführung | Datum und Kilometerstand zu Beginn und am Ende; die Betriebsstätte, wenn du mehrere hast |
| Privatfahrt | Datum und Kilometerstand zu Beginn und am Ende |
| Nur Kilometerstand | Datum und Kilometerstand, ohne Fahrt |

- **Beginnen:** Trag zuerst den Kilometerstand ein, dann zählt jeder Kilometer ab diesem Tag. Danach ist der Stand zu Beginn mit dem letzten vorbelegt.
- **Zeitraum begrenzen:** Trag auch am letzten Tag den Kilometerstand ein, etwa am 31. Dezember. Eine Fahrt über das Ende hinaus zählt ganz in den Zeitraum, in dem sie beginnt; willst du sie aufteilen, trag sie als zwei Fahrten ein.
- **Mehrere Kunden auf einer Fahrt** stehen in einem Eintrag, in der Reihenfolge der Besuche (BFH vom 16.03.2006, [VI R 87/04](https://lexetius.com/2006,606)). Fährst du dazwischen privat, beginnt ein neuer Eintrag.
- **Geschäftspartner:** Haben schlägt deine [Kontakte](kontakte.md) vor, ein freier Text geht auch. Gespeichert wird nur der Text, ohne Verbindung zum Kontakt.

Überschneiden sich die Kilometerstände mit einem anderen Eintrag oder passen die Tage nicht zur Reihenfolge, lehnt Haben den Eintrag ab und nennt den anderen.

## Korrigieren

Mit dem Eintragen steht eine Fahrt fest: Ändern oder Löschen geht nicht, weil ein elektronisches Fahrtenbuch Änderungen ausschließen oder offenlegen muss (BFH vom 16.11.2005, [VI R 64/04](https://lexetius.com/2005,3467)). Ein falscher Eintrag wird mit **Stornieren** aufgehoben und neu eingetragen. Der stornierte bleibt durchgestrichen stehen, auch im Export, und zählt nicht mit. Jede Zeile trägt ein [Siegel](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel).

Zu jedem Eintrag zeigt Haben den Tag der Erfassung. Liegt er mehr als sieben Tage nach der Fahrt, steht dort **Spät erfasst**. Das ist nur ein Hinweis: Eine Frist in Tagen gibt es nicht, das BMF verlangt aber zeitnahe Einträge (Rn. 24 des Schreibens).

## Auswertung

Oben wählst du Monat, Quartal, Wirtschaftsjahr oder **Von–bis**. Haben zeigt die Kilometer je Art und den betrieblichen Anteil:

- Betriebliche Fahrten zählen als betrieblich, bei Einzelunternehmen und GbR auch die Wege zur Betriebsstätte (BMF-Schreiben vom 18.11.2009, Rn. 1).
- In einer GmbH oder UG zählen die Wege nicht als betrieblich: Beim Dienstwagen gehören sie zusammen mit den Privatfahrten zum Arbeitslohn ([§ 8 Abs. 2 Satz 4 EStG](https://www.gesetze-im-internet.de/estg/__8.html)).
- Kilometer zwischen zwei Einträgen, zu denen nichts eingetragen ist, stehen als **Ohne Aufzeichnung** in der Liste und zählen als nicht betrieblich. Mit **Als privat eintragen** machst du daraus eine Privatfahrt. Können die Kilometer in zwei Zeiträumen gefahren sein, zählt die Lücke in beiden ganz. Steht am letzten Tag ein Kilometerstand, zählt erst im nächsten, was danach fehlt, außer dort steht gleich am ersten Tag wieder einer.
- Bei Einzelunternehmen und GbR sagt ein Hinweis, wenn der Anteil nicht zur Zuordnung passt: ein privates Fahrzeug mit mehr als der Hälfte, ein betriebliches mit höchstens der Hälfte betrieblicher Kilometer.

## Export

**CSV** und **PDF** enthalten den gewählten Zeitraum eines Fahrzeugs mit allen Angaben, dem Tag der Erfassung, Stornos und Lücken. Im [Jahresarchiv](exporte.md#inhalt) liegt unter `fahrtenbuch/` für jedes Fahrzeug mit Einträgen beides für das Kalenderjahr.

## Was noch fehlt

- Haben bucht aus dem Fahrtenbuch nichts: Pauschalen für Fahrten trägst du unter [Pauschalen](pauschalen.md) ein, die private Nutzung eines Firmenwagens rechnet Haben nur nach der [1-%-Regel](anlagen.md#private-nutzung-von-firmenwagen).
- Nach einem Tausch des Tachos legst du das Fahrzeug neu an: Einen niedrigeren Kilometerstand an einem späteren Tag lehnt Haben ab.
- Fahrten aus einer App oder Tabelle kannst du nicht importieren.
