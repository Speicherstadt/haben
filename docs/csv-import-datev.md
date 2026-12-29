---
title: "CSV-Import: Debitoren und Kreditoren aus DATEV"
description: >-
  DATEV-Stammdaten als CSV übernehmen: Spalten, USt-IdNr. und Land, Zuordnen über das Personenkonto und
  Vorschläge in der Vorschau.
---

# Kontakte aus DATEV

Eine Datei „Debitoren/Kreditoren“ aus einem DATEV-Export (EXTF, Formatkategorie 16), etwa `EXTF_GP_Stamm_….csv` aus dem [Export von sevDesk](sevdesk-ohne-api.md#ohne-rest-api), wählst du wie jede andere Datei unter **Kontakte**.

Haben erkennt sie an der Kopfzeile und liest die Spalten nach ihren Namen im DATEV-Format; zuzuordnen gibt es nichts. Auch der Stamm aus BuchhaltungsButler (`EXTF_DebKred_Stamm_….csv`) geht, obwohl er „Adressattyp“, „EU-Land“ und „EU-UStID“ schreibt. Kodierung wie bei [jeder CSV-Datei](csv-import.md#datei), Windows-1252 oder UTF-8.

| Spalte | In Haben |
| --- | --- |
| Konto | Debitor (10000 bis 69999, macht zum Kunden) oder Kreditor (70000 bis 99999, macht zum Lieferanten); ein anderes Konto ist ein Fehler |
| Name (Adressatentyp Unternehmen), Vorname und Name (Adressatentyp natürl. Person), Name (Adressatentyp keine Angabe), Kurzbezeichnung | Name: die erste belegte Spalte in dieser Reihenfolge |
| EU-Mitgliedstaat und EU-UStId. | USt-IdNr., zusammengesetzt (`DE` und `136695976` ergibt `DE136695976`) und geprüft wie in [Kontakte](csv-import-kontakte.md#kontakte); trägt die Nummer das Kennzeichen schon, kommt keines davor (`GR` und `EL` gelten als gleich, nordirische `XI`-Nummern gehören zu `GB`). Steht in „EU-Mitgliedstaat“ etwas anderes als zwei Buchstaben, etwa die Zahl, die BuchhaltungsButler bei manchen Partnern schreibt, bleibt die Nummer nur, wenn sie mit eigenem Länderkennzeichen eine USt-IdNr. ist (eine deutsche mit richtiger Prüfziffer); sonst bleibt die USt-IdNr. ohne Hinweis leer |
| Adresszusatz, Straße, Postleitzahl, Ort, E-Mail, IBAN-Nr. 1 | wie in [Kontakte](csv-import-kontakte.md#kontakte), die PLZ aber ohne Prüfung |
| Land | wie in [Kontakte](csv-import-kontakte.md#kontakte); `UN`, das sevDesk bei Kontakten ohne Anschrift schreibt („UNKNOWN“), gilt wie leer. Ist das Land leer, nimmt Haben DE an und nennt das in der Vorschau, damit du es vor dem Import prüfen kannst. Passt das Land nicht zur USt-IdNr. (etwa leer, also DE, bei `ATU…`; Monaco mit `FR…` passt, es gilt als Gebiet Frankreichs nach [§ 1 Abs. 2a UStG](https://www.gesetze-im-internet.de/ustg_1980/__1.html)), übernimmt Haben es und nennt das in der Vorschau |
| Telefon | wie in [Kontakte](csv-import-kontakte.md#kontakte) |
| Kundennummer | Kundennummer, nur beim Debitor; was die Spalte beim Kreditor meint, ist nicht belegt (im Export von sevDesk ist sie leer) |
| Steuernummer | nur zum Zusammenführen, Haben speichert sie nicht |

Haben führt Personenkonten fünfstellig ([Kontakte](kontakte-felder.md#nummern)). Nennt die Kopfzeile eine andere Sachkontenlänge als 4, lehnt Haben die Datei ab, statt Nummern zu kürzen; exportiere sie dann mit Sachkontenlänge 4.

Wiedererkannt wird ein Kontakt am Personenkonto, nicht am Namen:

- **Zweiter Import:** Trägt ein Kontakt schon alle Personenkonten des Partners, ist die Zeile eine Dublette, auch wenn sich der Name geändert hat. Derselbe Import ein zweites Mal ändert nichts.
- **Debitor und Kreditor eines Partners:** Haben sie dieselbe USt-IdNr. oder Steuernummer, wird daraus ein Kontakt mit beiden Rollen; die Vorschau zeigt beide Zeilen.

    Leere Felder des Debitors füllt der Kreditor, die Anschrift aber nur ganz: Adresszusatz, Straße, PLZ, Ort und Land kommen aus derselben Zeile.
- **Gleicher Name allein** führt nie still zusammen, denn zwei Kunden dürfen gleich heißen. Heißt genau ein Kontakt in Haben so, fehlt ihm die Nummer für die Rolle und widerspricht seine USt-IdNr. nicht, zeigt die Vorschau einen Vorschlag:
    - **Zuordnen** gibt ihm die Nummer,
    - **Neu anlegen** legt die Zeile als eigenen Kontakt an,
    - **Überspringen** (vorgewählt) übernimmt nichts.

    Passt der gleichnamige Kontakt nicht eindeutig (andere Nummer oder USt-IdNr., mehrere gleichnamige, schon anders vorgeschlagen), wird die Zeile ein eigener Kontakt mit Hinweis.

- **Vorhandener Kontakt ohne Personenkonto für die Rolle,** mit gleicher USt-IdNr. oder Kundennummer oder mit dem anderen Personenkonto desselben Partners: Die Vorschau zeigt einen Vorschlag.

    Die Nummer bekommt der Kontakt nur, wenn du ihn mit **Bestätigen** annimmst; er wird dabei Kunde bzw. Lieferant, sonst ändert sich nichts an ihm. Ohne Bestätigung überspringt Haben die Zeile und legt keinen zweiten Kontakt an.
- **Fehler:** Trägt ein Kontakt mit anderer USt-IdNr. die Nummer oder dieselbe Kundennummer schon, hat der passende Kontakt für diese Rolle eine andere Nummer oder passen mehrere Kontakte, übernimmt Haben die Zeile nicht.

    Eine Nummer, die schon in einem DATEV-Export stand, bleibt fest. Eine Nummer, die Haben für einen gelöschten Kontakt aus dem [sevDesk-Umzug](sevdesk-kontakte.md#kontaktrollen-und-nummern-prüfen) freihält, übernimmt Haben ebenfalls nicht.
