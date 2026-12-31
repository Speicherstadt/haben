---
title: "Rechnungsentwürfe aus der REST-API freigeben"
description: >-
  Entwürfe aus eigenen Werkzeugen oder vom KI-Assistenten prüfen und viele auf einmal festschreiben und versenden, etwa die Abos eines Monats.
---

# Entwürfe gemeinsam freigeben

Eigene Werkzeuge, etwa für Bestellungen aus Etsy oder eBay, legen über die [REST-API](api.md) Kontakte und Rechnungsentwürfe an. Du prüfst sie im Editor und schreibst sie fest, einzeln oder gemeinsam.

## Woher die Entwürfe kommen

Selbst schreibt nur ein Token mit dem Recht zum Festschreiben Entwürfe seiner Quelle fest ([Festschreiben und versenden](api-festschreiben.md#festschreiben-und-versenden)):

- bereits bezahlte Entwürfe schreibt es fest und versendet sie,
- unbezahlte nur mit dem Haken dafür am Token,
- Abschlags- und Schlussrechnungen nie.

Kommt dieselbe Bestellung noch einmal, entsteht kein zweiter Entwurf.

Auch ein [KI-Assistent](ki-assistenten-aufgaben.md#entwürfe-für-rechnungen-und-angebote) kann mit eigenem Recht Entwürfe anlegen; der Editor zeigt es dann oben an.

## Mehrere Entwürfe gemeinsam freigeben

Legt dein Werkzeug viele Entwürfe auf einmal an, etwa die Abos eines Monats, schreibst du sie als Inhaber gemeinsam fest. Den Weg dorthin findest du über der Rechnungsliste:

- **Gemeinsam prüfen und festschreiben**, ab zwei wartenden Entwürfen,
- sonst den Link **Entwürfe und E-Mails gemeinsam freigeben**, solange es Rechnungen aus der REST-API gibt.

> [!WARNING]
> Die Freigabe schreibt die ausgewählten Rechnungen fest. Danach änderst du sie nur noch über [Storno oder Korrektur](rechnungen-korrigieren.md). Auf Wunsch gehen sie gleich per E-Mail an die Kunden.

1. Wähle unter **Quelle und Rechnungsdatum** den Lauf. Dazu gehören alle Rechnungsentwürfe mit derselben Quelle und demselben Rechnungsdatum.
2. Mit **Entwürfe prüfen** geht Haben jeden Entwurf durch wie vor dem [einzelnen Festschreiben](rechnungen-festschreiben.md#was-vor-dem-festschreiben-geprüft-wird). Geändert wird dabei nichts.
3. Unter **Nicht dabei** steht, was liegen bleibt, mit dem Grund und einem Link zum Entwurf. Behebe ihn dort und prüfe noch einmal, oder schreib den Entwurf einzeln fest.
4. Unter **Bereit zum Festschreiben** siehst du Anzahl, Summen (ohne Umsatzsteuer nur den Gesamtbetrag) und Zahlungsarten. Nimm bei Bedarf Entwürfe aus der Auswahl und lege fest, ob die Rechnungen danach mit der Vorlage per E-Mail an die Kunden gehen.
5. Bestätige die Rückfrage. Lass die Seite offen, bis der Lauf fertig ist.

## Was nur einzeln geht

- Abschlags- und Schlussrechnungen,
- Rechnungen mit Reverse Charge und innergemeinschaftliche Lieferungen (Haben fragt dabei beim Bundeszentralamt für Steuern nach der USt-IdNr.),
- „Regulär“ zu 0 %,
- Ersatzrechnungen zu übernommenen Rechnungen am Sammelkontakt, die [den Empfänger nicht nennen können](rechnungen-fremdsystem-kunden.md#storno-korrektur-und-ersatzrechnung-aus-haben),
- Rechnungen, mit denen die Kleinunternehmergrenze oder die Schwelle für [Privatkunden in anderen EU-Ländern](rechnungen-eu-privatkunden.md) überschritten sein könnte.

Mit Versand per E-Mail auch Kunden ohne E-Mail-Adresse und Rechnungen mit zusätzlichen Anhängen, die nicht in der E-Rechnung stecken: Der gemeinsame Versand nimmt sie nicht mit.

**Entwürfe eines KI-Assistenten** kommen in keinem Lauf vor. Lies jeden im Editor und schreib ihn einzeln fest ([KI-Assistenten](ki-assistenten-aufgaben.md#entwürfe-für-rechnungen-und-angebote)).

## Was beim Lauf gilt

- **Wie einzeln:** Jede Rechnung bekommt ihre Nummer, PDF, E-Rechnung und Buchung wie beim Festschreiben von Hand.
- **Geänderte Entwürfe:** Festgeschrieben wird nur der geprüfte Stand. Ändert jemand einen Entwurf nach der Prüfung, bleibt er Entwurf. Anschrift und E-Mail-Adresse kommen wie beim einzelnen Festschreiben aus dem Kontakt, so wie er dann ist.
- **Fehler unterwegs:** Scheitert eine Rechnung, gehen die übrigen weiter. Sie steht danach mit dem Grund unter **Nicht freigegeben**.
- **Anhalten:** wirkt nach den laufenden Rechnungen, ebenso das Verlassen der Seite. Was festgeschrieben ist, bleibt es; den Rest prüfst du später noch einmal.

## E-Mails nachsenden

Unter **E-Mail gescheitert** und **Nicht per E-Mail gesendet** stehen die festgeschriebenen Rechnungen des Laufs ohne erfolgreiche Mail. Von dort sendest du sie nach einer Rückfrage gesammelt nach. Jede Rechnung geht auf diesem Weg höchstens einmal erfolgreich hinaus, stornierte und von Hand [als versendet markierte](rechnungen-versenden.md#anders-versendet) gar nicht.

Sind alle Entwürfe festgeschrieben, bietet die Auswahl den Lauf nur noch an, solange eine E-Mail gescheitert ist. Nie gesendete Rechnungen sendest du also gleich, oder später einzeln.
