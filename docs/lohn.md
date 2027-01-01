---
title: "Lohnabrechnung: Lohnsteuer, Minijob, Geschäftsführer"
description: >-
  Was Haben beim Lohn abrechnet und was nicht, für Gesellschafter-Geschäftsführer und Minijobs, und wo du zu
  jedem Schritt die Anleitung findest.
---

# Lohn

Unter **Personal › Lohn** legst du Mitarbeiter an, rechnest jeden Monat ab und schreibst die Abrechnung fest. Haben

- rechnet Lohnsteuer, Solidaritätszuschlag, Kirchensteuer und die Abgaben für Minijobs,
- erzeugt die Entgeltabrechnung als PDF und bucht die Abrechnung ins Journal,
- führt das Lohnkonto je Mitarbeiter und Jahr,
- übermittelt die [Lohnsteuer-Anmeldung](lohn-steueranmeldung.md#lohnsteuer-anmeldung) über ELSTER und erstellt die [Lohnsteuerbescheinigung](lohn-bescheinigung.md#lohnsteuerbescheinigung).

Den Stand der Abrechnungen, Anmeldungen und Meldungen liest auch ein KI-Assistent, über die Werkzeuge `lohn` und `sv_meldungen` ([KI-Assistenten](ki-assistenten.md#datenschutz)).

> [!IMPORTANT]
> Haben übermittelt nicht an die Sozialversicherung. Beitragsnachweise und Meldungen für Minijobs gibst du selbst im SV-Meldeportal ab; Haben liefert die Werte dafür Feld für Feld. Die [Lohnsteuerbescheinigung](lohn-bescheinigung.md#lohnsteuerbescheinigung) übermittelst du ab 2026 in Mein ELSTER.

Was Haben nicht sicher kann, meldet es als „nicht unterstützt“ und rechnet es nicht still falsch; der Lohn wird dann außerhalb von Haben abgerechnet.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-domain: **[Mitarbeiter anlegen](lohn-mitarbeiter.md)**

    Auch Geschäftsführer und externe Abrechnung.

- :material-truck-outline: **[Dienstwagen](lohn-dienstwagen.md)**

    Sachbezug des Geschäftsführers.

- :material-file-document-edit-outline: **[Monat abrechnen](lohn-abrechnung.md)**

    Festschreiben, Storno, Lohnkonto.

- :material-book-edit-outline: **[Buchen und zahlen](lohn-buchung.md)**

    Journal, Bank, SEPA-Datei.

- :material-rocket-launch-outline: **[Lohnsteuer-Anmeldung](lohn-steueranmeldung.md)**

    Zeitraum, Senden, Berichtigung.

- :material-receipt-text-outline: **[SV-Meldeportal](lohn-sv.md)**

    Beitragsnachweise und Meldungen.

- :material-file-certificate-outline: **[Lohnsteuerbescheinigung](lohn-bescheinigung.md)**

    Jahresende und Austritt.

- :material-shield-check-outline: **[Pflichten und Quellen](lohn-pflichten.md)**

    Was eine Lohnsoftware leisten muss.

</div>

## Was Haben abrechnet

| Stufe | Beschäftigung | Was Haben rechnet |
| --- | --- | --- |
| A | Gesellschafter-Geschäftsführer ohne Sozialversicherungspflicht | Lohnsteuer, Soli und Kirchensteuer ohne Renten- und Arbeitslosenversicherung; freiwillig gesetzlich oder privat versichert, ohne Zuschuss des Arbeitgebers; auf Wunsch mit [Dienstwagen](lohn-dienstwagen.md) als Sachbezug |
| B | Minijob im gewerblichen Bereich mit Pauschsteuer | Der Arbeitgeber zahlt Pauschalen zur Kranken- und Rentenversicherung, 2 % Pauschsteuer und die Umlagen einschließlich Insolvenzgeldumlage. Ohne Befreiung gehen 3,6 % für die Rentenversicherung vom Lohn ab, bei weniger als 175 € kann der [Mindestbeitrag](https://www.minijob-zentrale.de/DE/die-minijobs/rentenversicherungspflicht/detailseite.html) den Eigenanteil erhöhen. Haben rundet wie der Minijob-Rechner der Minijob-Zentrale. |

**Sozialversicherungspflichtig Beschäftigte** lässt du von einem Lohnbüro oder mit einem systemgeprüften Programm abrechnen. Für bereits angelegte Personen kannst du den Zeitraum unter [Kein Lohn in Haben](lohn-mitarbeiter.md#kein-lohn-in-haben) vermerken. Der Vermerk allein bucht keinen Lohn.

Hast du solche Beschäftigten früher in Haben abgerechnet, bleiben ihre Stammdaten, PDFs, Lohnkonten, Steueranmeldungen, Bescheinigungen und Buchungen erhalten. Eine festgeschriebene Abrechnung kannst du noch nachbuchen, wenn die Buchung fehlt. Stornieren kannst du sie nicht mehr. Auch alte Entwürfe bleiben lesbar. Du kannst sie weder neu berechnen noch festschreiben oder löschen. Sie zählen im Jahresabschluss nicht als offene Abrechnungen.

Nicht unterstützt sind:

- Stundenlohn (Haben rechnet mit dem Monatsgehalt),
- sonstige Bezüge (Einmalzahlungen, Abfindungen), andere Sachbezüge als der [Dienstwagen](lohn-dienstwagen.md) des Geschäftsführers, Betriebsrente,
- Kurzarbeit, Pfändungen, Teilmonate (Eintritt oder Austritt im Monat), Mehrfachbeschäftigung,
- Steuerklasse VI, das Faktorverfahren, Freibeträge aus den ELStAM,
- ein Zuschuss zur privaten Krankenversicherung des Geschäftsführers,
- Minijobs mit Lohnsteuer nach den ELStAM und im Privathaushalt.

Kirchensteuer rechnet Haben für die Merkmale ev, rk, lt, rf und ak, mit 8 % in Baden-Württemberg und Bayern, sonst 9 %; maßgeblich ist das Bundesland in den [Firmendaten](einrichtung-firmendaten.md#firmendaten).

Hat der Geschäftsführer vor Beginn des Kalenderjahres das 64. Lebensjahr vollendet, zieht Haben bei der Lohnsteuer den [Altersentlastungsbetrag](https://www.gesetze-im-internet.de/estg/__24a.html) ab (§ 24a, § 39b Abs. 2 Satz 3 EStG). Dafür zählt das Geburtsdatum in den Stammdaten; wer am 1. Januar geboren ist, vollendet das Lebensjahr schon am Tag davor. Der Bruttoarbeitslohn in Abrechnung, Lohnkonto und Lohnsteuerbescheinigung bleibt ungekürzt; einen eigenen Posten für den Betrag zeigt die Abrechnung nicht. Für Minijobs mit Pauschsteuer gibt es den Betrag nicht.

Du kannst auch Monate aus **2025** nachholen und [buchen](lohn-buchung.md#buchung). Haben rechnet mit dem [Programmablaufplan des BMF](https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml) und den Minijob-Werten des jeweiligen Jahres. Für 2025 gelten [556 € im Monat](https://www.bundesanzeiger.de/pub/publication/PmjQpsETXHxRXIbrk8c/content/PmjQpsETXHxRXIbrk8c/BAnz%20AT%2007.12.2023%20B1.pdf?inline+=) und [1,10 % U1](https://magazin.minijob-zentrale.de/minijob-abgaben-2025/). Fehlen die [Jahreswerte](entwicklung-jahreswerte.md#jahreswerte), bleibt die Abrechnung gesperrt.

**Ausnahme 2027: Die Lohnsteuer ist vorläufig**, mit Soli und Kirchensteuer: Der Programmablaufplan 2027 fehlt noch, und bis er gilt, schreibt das BMF den von 2026 vor ([Schreiben vom 4. Dezember 2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2026-12-04-berechnung-ermittlung-LSt-ab-Januar-2027.pdf?__blob=publicationFile&v=3)). Das steht an jeder betroffenen Abrechnung und in ihrem PDF. Danach ist die Lohnsteuer dieser Monate in der Regel zu korrigieren (§ 41c EStG); wie, legt das BMF mit dem neuen Programmablaufplan fest.

Minijobs mit Pauschsteuer sind davon nicht betroffen. Für sie gelten 2027 [633 € im Monat](https://magazin.minijob-zentrale.de/minijob-2027-alle-aenderungen/), [17,5 % Pauschale zur Krankenversicherung](https://magazin.minijob-zentrale.de/minijob-pauschalbeitrag-zur-krankenversicherung-2027/) und [0,12 % Insolvenzgeldumlage](https://www.recht.bund.de/bgbl/1/2026/411/VO.html).
