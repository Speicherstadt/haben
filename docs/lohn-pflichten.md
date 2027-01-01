---
title: "Pflichten einer Lohnsoftware und Quellen"
description: >-
  Aufbewahrung, Entgeltunterlagen und GoBD beim Lohn, was Haben nicht abdeckt, womit es rechnet und auf welche
  Quellen es sich stützt.
---

# Pflichten und Quellen

## Womit Haben rechnet

- **Rechnen geht ohne Zertifizierung:** Lohnsteuer, Soli und Kirchensteuer nach dem Programmablaufplan (PAP) des BMF, SV-Beiträge nach Rechengrößen und Beitragssätzen, Buchungen ins Journal.
- **Finanzamt über ERiC:** Lohnsteuer-Anmeldung wie UStVA und KapEStA mit der vorhandenen Hersteller-ID. Die Lohnsteuerbescheinigung geht ab dem Jahr 2026 als LSTMitteilung über ElsterKMV, deren Schnittstelle nicht im ERiC-Paket liegt ([Übermitteln](lohn-bescheinigung.md#übermitteln)).

## Pflichten einer Lohnsoftware

- Lohnkonto je Arbeitnehmer und Kalenderjahr (§ 41 Abs. 1 EStG, Einzelangaben in § 4 LStDV), aufbewahren bis zum Ablauf des sechsten Kalenderjahres, das auf die zuletzt eingetragene Lohnzahlung folgt (§ 41 Abs. 1 Satz 9 EStG).
- Entgeltunterlagen elektronisch (§ 28f SGB IV, § 8 BVV), aufbewahren bis Ende des Jahres nach der letzten Betriebsprüfung.
- Entgeltabrechnung in Textform (§ 108 GewO).
- GoBD: festgeschrieben, versiegelt, Korrektur nur als Storno; passt zu Haben.
- Nicht in Haben: elektronischer Lohnnachweis an die Berufsgenossenschaft, eAU-Abruf, A1, euBP. Alles über das SV-Meldeportal oder das BG-Portal.

## Quellen

??? info "Gesetze, Formate und Handbücher"

    - Datenart LStA: Schemas `LStA-2026.xsd` und `LStA-2027.xsd`, Jahresdokumentationen LStA_2026 und LStA_2027 und Beispiel `lsta_2026_ok.xml` in der Dokumentation zu ERiC 45.1.5.0 (`Datenarten/ElsterAnmeldung/LStA`); Muster der Lohnsteuer-Anmeldung 2026, BMF-Schreiben vom 14. August 2025
    - § 38 und § 38a EStG: <https://www.gesetze-im-internet.de/estg/__38.html>, <https://www.gesetze-im-internet.de/estg/__38a.html>
    - Altersentlastungsbetrag: § 24a und § 39b Abs. 2 Satz 3 EStG: <https://www.gesetze-im-internet.de/estg/__24a.html>, <https://www.gesetze-im-internet.de/estg/__39b.html>; Vollendung eines Lebensjahres: § 187 Abs. 2 Satz 2 und § 188 Abs. 2 BGB: <https://www.gesetze-im-internet.de/bgb/__187.html>, <https://www.gesetze-im-internet.de/bgb/__188.html>; nicht bei Pauschalbesteuerung: R 39b.4 Abs. 2 LStR im Lohnsteuer-Handbuch 2026: <https://lsth.bundesfinanzministerium.de/lsth/2026/A-Einkommensteuergesetz/VI-Steuererhebung-36-47/2-Steuerabzug-vom-Arbeitslohn-Lohnsteuer-38-42g/Paragraf-39b/r-39b-4.html>; Bruttoarbeitslohn der Lohnsteuerbescheinigung nicht gekürzt: dort Anhang 23 I: <https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-23/I/inhalt.html>
    - § 11 Abs. 2 EStG: <https://www.gesetze-im-internet.de/estg/__11.html>; § 40a Abs. 6 EStG: <https://www.gesetze-im-internet.de/estg/__40a.html>; § 41a EStG: <https://www.gesetze-im-internet.de/estg/__41a.html>
    - Dienstwagen: § 8 Abs. 2 Sätze 2 und 3 EStG: <https://www.gesetze-im-internet.de/estg/__8.html>; § 6 Abs. 1 Nr. 4 Satz 2 EStG: <https://www.gesetze-im-internet.de/estg/__6.html>; § 40 Abs. 2 Satz 2 Nr. 1 EStG: <https://www.gesetze-im-internet.de/estg/__40.html>; R 8.1 Abs. 9 LStR im Lohnsteuer-Handbuch 2026: <https://lsth.bundesfinanzministerium.de>; BMF-Schreiben vom 3. März 2022 (BStBl I S. 232), dort Anhang 24 IV 1: <https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-24/IV/IV-1/inhalt.html>; Abschnitt 15.23 Abs. 8 bis 11 UStAE: <https://www.bundesfinanzministerium.de/Web/DE/Themen/Steuern/Steuerarten/Umsatzsteuer/Umsatzsteuer_Anwendungserlass/umsatzsteuer_anwendungserlass.html>; § 3 Abs. 9a Nr. 1 und § 10 Abs. 4 Satz 1 Nr. 2 UStG: <https://www.gesetze-im-internet.de/ustg_1980/__3.html>, <https://www.gesetze-im-internet.de/ustg_1980/__10.html>
    - § 108 GewO: <https://www.gesetze-im-internet.de/gewo/__108.html>
    - Entgeltbescheinigungsverordnung §§ 1 und 2: <https://www.gesetze-im-internet.de/entgbv/__1.html>, <https://www.gesetze-im-internet.de/entgbv/__2.html>
    - § 41 EStG: <https://www.gesetze-im-internet.de/estg/__41.html>; § 4 LStDV: <https://www.gesetze-im-internet.de/lstdv/__4.html>
    - § 41b EStG: <https://www.gesetze-im-internet.de/estg/__41b.html>; § 41c EStG: <https://www.gesetze-im-internet.de/estg/__41c.html>; § 93c AO: <https://www.gesetze-im-internet.de/ao_1977/__93c.html>
    - Ausdruck der elektronischen Lohnsteuerbescheinigung für 2026, BMF-Schreiben vom 29.8.2025: <https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Lohnsteuer/2025-08-29-ausdruck-elektr-lstbesch-2026.html>
    - ERiC-Entwicklerhandbuch 45.1.5.0, Kap. 9.5 (Lohnsteuerbescheinigung bis 2025) und 9.8 (ElsterKMV, LSTMitteilung ab 2026); Schemas `lstb202501.xsd` und `lstb_storno_000002.xsd` im ERiC-Dokumentationspaket
    - § 23 SGB IV (Fälligkeit): <https://www.gesetze-im-internet.de/sgb_4/__23.html>; § 28a SGB IV (Meldungen): <https://www.gesetze-im-internet.de/sgb_4/__28a.html>; § 28f SGB IV (Beitragsnachweis): <https://www.gesetze-im-internet.de/sgb_4/__28f.html>
    - DEÜV §§ 5, 6, 8, 10: <https://www.gesetze-im-internet.de/de_v/__5.html>, <https://www.gesetze-im-internet.de/de_v/__6.html>, <https://www.gesetze-im-internet.de/de_v/__8.html>, <https://www.gesetze-im-internet.de/de_v/__10.html>
    - TK-Beratungsblatt „Beitragsnachweis“ (07/2026) mit Fälligkeitsterminen 2026: <https://www.tk.de/resource/blob/2032950/db10bad9264a10f8b84f84a1edd9ee10/beratungsblatt-beitragsnachweis-data.pdf>; Bankarbeitstage, 24. und 31. Dezember: <https://www.tk.de/firmenkunden/versicherung/beitraege-faq-und-mehr/angaben-beitragszahlung/zu-welchem-zeitpunkt-sind-die-beitraege-faellig-2031324>
    - PAP 2026, BMF-Schreiben 12.11.2025: https://www.ihk-muenchen.de/ihk/documents/Recht-Steuern/Steuerrecht/Einkommensteuer/2025-11-12-PAP-2026-anlage-1.pdf
    - Lohnsteuer ab Januar 2027 vorläufig nach dem PAP 2026, BMF-Schreiben 4.12.2026: https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2026-12-04-berechnung-ermittlung-LSt-ab-Januar-2027.pdf?__blob=publicationFile&v=3
    - PAP-XML: https://www.bmf-steuerrechner.de/jakarta.faces.resource/daten/xmls/Lohnsteuer2026.xml.xhtml
    - LstGen (PAP → PHP, Python, Java, JavaScript, Go; Lizenz am Repo prüfen): https://github.com/jenner/LstGen
    - lohnsteuer-bmf (MIT): https://github.com/L1nch-lab/lohnsteuer-bmf
    - Weitere: https://github.com/MarcelLehmann/Lohnsteuer (Apache-2.0), https://github.com/canida-software/lohnsteuer (MIT), https://github.com/taxcalcs/taxjs (MIT)
    - § 95b SGB IV: https://www.gesetze-im-internet.de/sgb_4/__95b.html; Herkunft aus § 28a Abs. 1 Satz 2 und 3 laut Änderungshistorie: https://www.buzer.de/95b_SGB_IV.htm
    - § 7a SGB IV: https://www.gesetze-im-internet.de/sgb_4/__7a.html
    - Systemprüfung: https://www.informationsportal.de/aok-hessen/sv-bibliothek/meldeverfahren/gemeinsame-meldeverfahren/sonstige-themen-3/systemuntersuchung/
    - Gemeinsame Grundsätze § 22 DEÜV: https://files.viactiv.de/uploads/sites/11/25_06_15_GG_22_DEUEV.pdf
    - sv.net abgeschaltet: https://www.tk.de/firmenkunden/versicherung/meldeverfahren-faq/faq-sv-meldeportal/sv-net-wird-abgeschaltet-2154774 (30.06.2024), https://www.tk.de/firmenkunden/versicherung/meldeverfahren-faq/faq-sv-meldeportal/sv-net-ist-abgeschaltet-2155552; verschobener Termin 29.02.2024: https://www.deutsche-rentenversicherung.de/DRV/DE/Ueber-uns-und-Presse/Presse/Meldungen/2024/240322-sv-meldeportal-schon-umgestiegen.html
    - SV-Meldeportal, Start, Kosten und dass es nicht rechnet: https://www.tk.de/firmenkunden/versicherung/meldeverfahren-faq/faq-sv-meldeportal/was-kostet-sv-meldeportal-2154136, https://www.tk.de/firmenkunden/versicherung/meldeverfahren-faq/faq-sv-meldeportal/varianten-im-sv-meldeportal-2155412, https://www.tk.de/firmenkunden/versicherung/meldeverfahren-faq/faq-sv-meldeportal/was-ist-das-sv-meldeportal-2154134
    - SV-Meldeportal, Primärquellen: Benutzerhandbuch (Stand 01.12.2025), Kap. 4.1 und 4.2: https://info.sv-meldeportal.de/wp-content/uploads/de-benutzerhandbuch.pdf, Fragen und Antworten https://info.sv-meldeportal.de/fragen-antworten/, Registrierung und Preise https://info.sv-meldeportal.de/registrierung/, Einführung https://info.sv-meldeportal.de/einfuehrung, Flyer https://info.sv-meldeportal.de/wp-content/uploads/Flyer_SVMeldeportal_05_08_24.pdf
    - SV-Meldeportal, weitere: https://www.barmer.de/firmenkunden/sozialversicherung/sozialversicherungswissen/meldungen-sozialversicherung/sv-meldeportal-1143484, https://www.tk.de/resource/blob/2157898/7fdcc5766678c59178a71c281bb963cf/beratungsblatt-sv-meldeportal-data.pdf, https://arbeitgeber.de/wp-content/uploads/bda-arbeitgeber-faq-fragen_und_antworten_zur_nutzung_des_SVMeldeportals-2025-09-08.pdf
    - Insolvenzgeldumlage 2026: https://www.tk.de/firmenkunden/versicherung/beitraege-faq-und-mehr/zahlen-und-grenzwerte/insolvenzgeldumlage-2047584, 2027: § 360 SGB III, Art. 1 Nr. 49a, https://www.recht.bund.de/bgbl/1/2026/411/VO.html
    - Minijobgrenze 2026 und 2027: § 8 Abs. 1a SGB IV, BMAS, BAnz AT 20.11.2025 B1
    - Krankenversicherung der Minijobs ab 2027: § 249b SGB V, Art. 1 Nr. 64, https://www.recht.bund.de/bgbl/1/2026/228/VO.html
    - Minijob: https://www.aok.de/fk/nordwest/tools/weitere-inhalte/beitraege-und-rechengroessen-der-sozialversicherung/beitraege-fuer-minijobs/
    - Statusfeststellung GGF: https://www.tk.de/firmenkunden/service/fachthemen/versicherung-fachthema/statusfeststellungsverfahren-2047006, BSG B 12 R 19/19 R: https://rewis.io/urteile/urteil/jsm-01-02-2022-b-12-r-1919-r/
    - ELStAM: https://www.elster.de/elsterweb/infoseite/elstam_(arbeitgeber), BMF-Schreiben 13.12.2024: https://elster.de/elsterweb/attachments/elstam_(arbeitgeber)/2024-12-13-ELStAM-elektr-lohnsteuerabzugsmerkmale.pdf
    - ELSTER-Entwickler: https://www.elster.de/eportal/infoseite/entwickler
    - Konten: DATEV-Kontenrahmen 2026 SKR 03 (Art.-Nr. 11174) https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf und SKR 04 (Art.-Nr. 11175) https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf; Übersicht bei Lexware: https://help.lexware.de/de-form/articles/548092-kontentabellen-der-lohnbuchungsmaske
