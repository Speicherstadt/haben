---
title: "Gewinnausschüttung und Steuerbescheinigung"
description: >-
  Ausschüttungsbeschluss buchen, Kapitalertragsteuer anmelden und jedem Gesellschafter die Steuerbescheinigung
  geben.
---

# Gewinnausschüttung (GmbH und UG)

Unter **Steuern › Ausschüttungen** bucht Haben den Gewinnverwendungsbeschluss einer GmbH oder UG und meldet die Kapitalertragsteuer an.

## So gehst du vor

Du gibst ein:

- **Datum des Beschlusses**;
- **Auszahlungstag laut Beschluss**, wenn der Beschluss einen bestimmt;
- **Geschäftsjahr, dessen Gewinn ausgeschüttet wird** (vorbelegt mit dem Vorjahr; es steht in der Steuerbescheinigung);
- **Ausschüttung brutto**.

Ohne Auszahlungstag fließt die Ausschüttung am Tag nach dem Beschluss zu (§ 44 Abs. 2 Satz 2 EStG).

> [!WARNING]
> Haben fragt die Kirchensteuerabzugsmerkmale nicht selbst beim Bundeszentralamt für Steuern ab (KiStAM-Abfrage, jährlich zwischen 1. September und 31. Oktober); trag sie aus der Antwort ein.

## Steuerabzug je Gesellschafter

Gesellschafter, Beteiligung in Euro und Kirchensteuerabzugsmerkmal kommen aus den [Angaben zur Körperschaftsteuererklärung](jahreserklaerung-gmbh.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug) des Jahres.

- **Verteilung:** Betrag und Teil aus dem Einlagekonto teilt Haben nach dem Verhältnis der Beteiligungen in Euro, also der Nennbeträge der Geschäftsanteile, nicht nach dem gerundeten Anteil in Prozent ([§ 29 Abs. 3 Satz 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__29.html)).

    Übrige Cent gehen an die größten Rundungsreste.
    - Einen anderen Maßstab aus dem Gesellschaftsvertrag (§ 29 Abs. 3 Satz 2 GmbHG) bildet Haben nicht ab.
    - Steht bei einem Anteilseigner 0 € Beteiligung, bucht Haben nicht, denn jeder Geschäftsanteil lautet auf volle Euro ([§ 5 Abs. 2 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__5.html)).
    - Weicht ein Anteil in Prozent um mehr als 0,01 Prozentpunkte vom Verhältnis der Beteiligungen ab, nennt die Berechnung beide Werte; buchen geht trotzdem, nach der Beteiligung.
- **Ohne Kirchensteuer:** 25 % Kapitalertragsteuer.
- **Mit Kirchensteuer:** Die Kapitalertragsteuer ist ermäßigt auf Ertrag / (4 + Kirchensteuersatz), bei 9 % also 24,45 % (§ 43a Abs. 1 Satz 2, § 32d Abs. 1 Satz 4 EStG).

    Die Kirchensteuer selbst beträgt 8 oder 9 % der Kapitalertragsteuer.
- **Solidaritätszuschlag:** 5,5 % der Kapitalertragsteuer.
- **Rundung:** Bruchteile eines Cents fallen weg.
- **Einlagekonto:** Was über den ausschüttbaren Gewinn hinausgeht, kommt ohne Steuerabzug aus dem steuerlichen Einlagekonto, höchstens bis zu dessen Bestand (§ 27 Abs. 1 KStG).

    Der ausschüttbare Gewinn ist das Eigenkapital zum Schluss des Vorjahres, abzüglich Stammkapital und Einlagekonto und abzüglich der Ausschüttungen des Jahres davor.

## Buchung

Zum Datum des Beschlusses: Gewinnvortrag (SKR03 0860, SKR04 2970) an Gesellschafter-Verrechnungskonto (0730 bzw. 3510) mit der Nettodividende und an Verbindlichkeiten aus Einbehaltungen (1746 bzw. 3760) mit Kapitalertragsteuer, Soli und Kirchensteuer.

- **Grenze:** Mehr als den Gewinnvortrag zum Beschluss schüttet Haben nicht aus.
- **Auszahlung:** Die Auszahlung an die Gesellschafter ordnest du im Bankabgleich wie jede Zahlung an sie dem Gesellschafter-Verrechnungskonto zu.
- **Steuern an das Finanzamt:** Die Überweisung der einbehaltenen Steuern ordnest du als **Kapitalertragsteuer an das Finanzamt** zu.

## Kapitalertragsteuer-Anmeldung

Sie geht über ERiC wie unter [Abgabe an ELSTER](elster-direkt.md#direkt-aus-haben). Die Frist ist der 10. des Monats nach dem Zufluss, an einem Wochenende oder Feiertag der nächste Werktag; sie steht in der [Fristenliste](fristen.md). Gemeldet werden:

- Kapitalerträge, Kapitalertragsteuer und Soli;
- der Gewinnverteilungsbeschluss mit Datum, Betrag und Zufluss;
- die Kirchensteuer je Religionsschlüssel aus dem Kirchensteuerabzugsmerkmal.

### Körperschaftsteuererklärung

In ihr stehen die Ausschüttungen des Jahres in der Anlage KSt 1 F, dazu der ausschüttbare Gewinn und der Abzug vom Einlagekonto.

Das Einlagekonto mindert sich nur um den Betrag, den die Steuerbescheinigung an die Gesellschafter als Leistung aus dem Einlagekonto ausweist (§ 27 Abs. 3 und 5 KStG). Haben setzt den berechneten Teil als bescheinigt an.

### Storno

Ein Storno ist eine Gegenbuchung und geht nur, solange die Anmeldung nicht echt übermittelt und keine Übermittlung [unklar](elster-fehler.md#unklare-übermittlung-klären) ist. Danach korrigiert eine berichtigte Anmeldung über das ELSTER-Portal.

## Steuerbescheinigung

Die GmbH bescheinigt jedem Gesellschafter als Schuldner der Kapitalerträge, was sie ausgeschüttet und einbehalten hat (§ 45a Abs. 2 EStG); er braucht die Bescheinigung für seine Einkommensteuererklärung. Unter jeder gebuchten Ausschüttung steht je Gesellschafter ein Link **Steuerbescheinigung … (PDF)**.

- **Muster:** Haben folgt dem amtlichen Muster II aus dem [BMF-Schreiben vom 16. Mai 2025](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Abgeltungsteuer/2025-05-16-kapitalertragSt-steuerbescheinigung.pdf) (BStBl I 2025 S. 1388; das Muster allein als PDF beim [Bayerischen Landesamt für Steuern](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/Formulare/Weitere_Themen_A_bis_Z/Kapitalertragsteuer/Steuerbescheinigung_Muster_II.pdf)), als Einzelsteuerbescheinigung für den Zahlungstag.

    Nach Rz. 1 des Schreibens darf nach Inhalt, Aufbau und Reihenfolge nicht vom Muster abgewichen werden.
- **Inhalt:** Schuldner, Gesellschafter mit Anschrift und Identifikationsnummer, Beschluss, Zahlungstag und Geschäftsjahr, dann Kapitalerträge nach § 43 Abs. 1 Satz 1 Nr. 1 EStG, Kapitalertragsteuer, Soli, Kirchensteuer mit Religionsgemeinschaft und Leistungen aus dem Einlagekonto.

    Zeilen für andere Kapitalerträge lässt Haben weg, weil sie bei einer Gewinnausschüttung nicht vorkommen.
- **Woher die Angaben kommen:** Beträge, Beschluss und Geschäftsjahr aus der gebuchten Ausschüttung; Anschrift, Identifikationsnummer und Religionsgemeinschaft aus den Angaben zur Körperschaftsteuererklärung des Beschlussjahres; der Schuldner aus den Firmendaten.
- **Was fehlt, steht dort:** Fehlt die Anschrift, die Identifikationsnummer (eine Steuernummer genügt nicht) oder bei Kirchensteuer der Name der Religionsgemeinschaft, zeigt Haben das statt des Links und erzeugt keine unvollständige Bescheinigung.

    Den Religionsschlüssel aus dem Kirchensteuerabzugsmerkmal braucht nur die Kapitalertragsteuer-Anmeldung; die Bescheinigung verlangt den Namen.
- **Ab dem Zahlungstag:** Weil der Zahlungstag zu bescheinigen ist, gibt es die Bescheinigung erst ab dem Zufluss; zu einer stornierten Ausschüttung gibt es keine.
- **Unterschrift:** Die Bescheinigung ist maschinell erstellt und nennt den Aussteller; eine Unterschrift braucht sie dann nicht (§ 45a Abs. 2 Satz 3 EStG).

### Übergabe und Aufbewahrung

Gib jedem Gesellschafter seine Bescheinigung und leg eine Kopie zu den Unterlagen der Ausschüttung.

Haben speichert die Bescheinigung nicht, sondern erzeugt sie bei jedem Abruf neu, mit dem Tag des Abrufs als Ausstellungsdatum. Die Datei heißt `Steuerbescheinigung-<Zahlungstag>-<Gesellschafter>-<Firma>.pdf`, mit dem heutigen Namen aus den Firmendaten.

> [!WARNING]
> Ist eine ausgegebene Bescheinigung falsch, ersetzt die GmbH sie unverzüglich durch eine berichtigte, die als solche gekennzeichnet ist, und meldet die Berichtigung ihrem Betriebsstättenfinanzamt nach § 93c AO ([§ 45a Abs. 5 EStG](https://www.gesetze-im-internet.de/estg/__45a.html)).
>
> Für eine falsche Bescheinigung haftet die GmbH (§ 45a Abs. 6 EStG).
>
> Eine berichtigte Bescheinigung erzeugt Haben nicht.

## Was nicht abgedeckt ist

Ausschüttungen aus der Kapitalrücklage, verdeckte Gewinnausschüttungen, Gesellschafter im Ausland, Freistellungsaufträge und Nichtveranlagungsbescheinigungen. Die Steuerbescheinigung deckt nur Gesellschafter mit steuerlicher Identifikationsnummer ab, also natürliche Personen; für eine Gesellschaft als Gesellschafterin stellt sie die Steuerberatung aus.
