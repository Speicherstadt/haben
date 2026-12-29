---
title: "Markenprofile: mehrere Marken, eine Firma"
description: >-
  Je Marke ein eigenes Profil mit Gestaltung, Kontaktangaben und Zahlungskonto anlegen und den Umsatz je Marke
  über Kostenstellen auswerten.
---

# Markenprofile

Änderungen gelten für das, was ab dann erzeugt wird, auch für Mahnung, Auftragsbestätigung und Lieferschein zu älteren Belegen; schon festgeschriebene PDFs bleiben unverändert.

Trittst du mit einem Unternehmen unter mehreren Marken auf, etwa mit zwei Angeboten unter eigener Domain, legst du unter **Einstellungen › Beleggestaltung › Markenprofile** je Marke ein Profil an.

Ein Profil bündelt alles, was ein Beleg zeigt, ohne die Firma zu ändern:

- Gestaltung: Logo, Akzentfarbe, Schrift, Briefpapier, Fußzeile und Layouts, also alle Karten unter **Einstellungen › Beleggestaltung**.
- Kontaktangaben: **Marke**, **E-Mail**, **Telefon** und **Website**. E-Mail und Telefon ersetzen die aus den [Firmendaten](einrichtung-firmendaten.md#firmendaten), auf dem Blatt und in der E-Rechnung (BT-34, BT-42, BT-43); leer bleiben die der Firma.

    Marke und Website stehen in den Platzhaltern `{marke}` und `{website}` der [Fußzeile](beleggestaltung-fusszeile.md#fußzeile) und im [Feldvertrag](belegvorlagen-felder.md#felder).
- **Zahlungskonto**: eines der [weiteren Zahlungskonten](rechnungen-zahlungswege.md#zahlungskonto); es gilt, wenn am Beleg keins gewählt ist.
- E-Mails: [Absender](einrichtung-email.md#absender-je-marke), Vorlagen und [Signatur](einrichtung-email.md#signatur) unter **Einstellungen › E-Mail**.
- Texte: eigene Sätze unter **Einstellungen › Belegtexte** und eigene [Standard-Textbausteine](rechnungen-texte.md#standard-je-belegart) für Kopf- und Fußtext.
- **Kostenstelle (KOST1)** und **Kostenstelle (KOST2)** für den [Umsatz je Marke](#umsatz-je-marke), beide freiwillig; ein Feld steht da, sobald es dafür eine [Kostenstelle](buchhaltung-kostenstellen.md) gibt.

Was ein Profil nicht angibt, kommt von der Firma. Name, Anschrift, Steuernummer, USt-IdNr., Registerangaben und Nummernkreise bleiben die der Firma, auf jedem Beleg.

- Das erste Profil heißt **Standard**; es ist die Gestaltung, die du bisher hattest. Ein neues Profil übernimmt dessen Akzentfarbe, Schrift, Fußzeile und Layouts; Logo und Briefpapier lädst du je Profil hoch. Höchstens zehn Profile.
- Ab dem zweiten Profil wählst du oben in der Karte, für welches Profil die Karten darunter gelten (**Gestaltung bearbeiten für**). Das Zahnrad in der [Vorschau](rechnungen-entwurf.md#vorschau) bearbeitet das Profil des Belegs.
- **Als Standard** macht ein anderes Profil zum Standard. Es gilt für Kontakte und Entwürfe ohne eigene Wahl, für Lohnabrechnungen und Ausschüttungen, Auftragsbestätigungen und Lieferscheine ohne Angebot oder Rechnung sowie das Logo in der Navigation.
- Am [Kontakt](kontakte-felder.md#markenprofil) wählst du unter **Weitere Angaben** das Profil, das neue Rechnungen, Angebote und Serienrechnungen an ihn vorschlagen.

    In Rechnung und Angebot steht das Feld **Markenprofil** unter dem Kunden; ein anderer Kunde bringt sein Profil mit. Kopf- und Fußtext wechseln mit, solange du sie nicht geändert hast.
- Beim Festschreiben hält der Beleg sein Profil mit Kontaktangaben und Zahlungskonto fest wie die übrigen Angaben zum Verkäufer.

    Storno, Korrektur, Kopie, Mahnung, Auftragsbestätigung, Lieferschein und die Rechnung aus dem Angebot oder aus Lieferscheinen erscheinen im Profil des Belegs, auf den sie sich beziehen, mit der Gestaltung von heute.
- **Löschen** fragt nach; das Standardprofil lässt sich nicht löschen. Kontakte, Entwürfe und Serienrechnungen mit diesem Profil nehmen danach das Standardprofil; Kopf- und Fußtext der Entwürfe bleiben stehen, prüfe sie vor dem Festschreiben.

    Festgeschriebene Belege behalten ihr PDF und ihre Angaben. Seine Textbausteine bleiben, sind aber kein Standard mehr.

Mit nur einem Profil gibt es keine Auswahl.

## Umsatz je Marke

1. Unter **Einstellungen › Eigene Konten › Kostenstellen** je Marke eine KOST1 anlegen. Nutzt du KOST1 schon anders, etwa für Fahrzeuge, nimm KOST2.
2. Am Markenprofil wählen. Neue Rechnungen und die Rechnungen aus Vorlagen bekommen sie für ihre Positionen; je Position kannst du sie bis zum Festschreiben ändern.

    Wechselst du im Entwurf das Profil, wechselt sie mit, außer wo du eine andere gewählt hast. **Ohne Kostenstelle** bleibt nur stehen, wenn für neue Positionen vorher eine galt.
3. Unter **Auswertungen › Kostenstellen** den Filter **KOST1** oder **KOST2** auf die Marke setzen. In der Zeile **Gesamt** steht ihr Ertrag.

Bestehende Entwürfe und festgeschriebene Rechnungen bleiben, wie sie sind. Eine Abschlagsrechnung vor der Leistung trägt keine Kostenstelle.

Bei Bilanzierung steht der ganze Erlös mit der Schlussrechnung unter der Marke, bei EÜR nur ihr Rest; der angezahlte Teil bleibt unter **Ohne Kostenstelle**.

Eine Teilleistung steht ganz unter ihrer Marke, die Schlussrechnung zieht sie dort ab, soweit sie dort etwas berechnet. Wie sich eine Korrektur der Schlussrechnung verteilt, steht unter [Kostenstellen](buchhaltung-kostenstellen-steuer.md#schlussrechnungen-mit-abschlägen).

Eine Rechnung aus einem Angebot nimmt die Kostenstellen des Angebotsprofils. Storno, Korrektur, Kopie und Ersatzrechnung behalten die Kostenstellen ihrer Rechnung. Eine archivierte Kostenstelle gibt das Profil nicht mehr vor.
