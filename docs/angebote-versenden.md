---
title: "Angebot festschreiben, senden und überarbeiten"
description: >-
  Angebot festschreiben, auch ohne USt-IdNr., als Revision ändern, per E-Mail senden, nachfassen und wie lange du es aufbewahrst.
---

# Festschreiben und senden

So wird aus dem Entwurf eines [Angebots](angebote.md) ein Beleg, den dein Kunde bekommt.

## Festschreiben

> [!WARNING]
> Ein festgeschriebenes Angebot ändert sich nicht mehr.

**Festschreiben** vergibt die Nummer und erzeugt das PDF:

- Angebote haben einen eigenen Nummernkreis, ab Werk `AN-2026-001` ([Nummernformat](einrichtung-nummern.md#nummernformat)).
- Das PDF hat dasselbe Layout wie die Rechnung, mit dem Satz „Dieses Angebot gilt bis zum …“ oder deinem eigenen aus den [Firmendaten](einrichtung-firmendaten.md#firmendaten). Eine E-Rechnung gibt es für Angebote nicht.
- Gebucht wird nichts: Ein Angebot ist kein Geschäftsvorfall.
- Steuernummer und USt-IdNr. dürfen noch fehlen, siehe [Angebot ohne eigene USt-IdNr.](#angebot-ohne-eigene-ust-idnr).

Für eine geänderte Fassung desselben Angebots gibt es [Revisionen](#neue-revision). **Kopieren** legt dagegen einen neuen Entwurf ohne Bezug zum Original an, der beim Festschreiben eine neue Nummer bekommt.

Er übernimmt alles außer Datum, „Gültig bis“ und Leistungszeitraum: Das Datum ist heute, „Gültig bis“ hat dieselbe Laufzeit wie bisher.

## Angebot ohne eigene USt-IdNr.

Hast du gerade gegründet und wartest noch auf Steuernummer oder USt-IdNr., kannst du Angebote trotzdem festschreiben. Das gilt auch bei Reverse Charge, innergemeinschaftlicher Lieferung und Ausfuhr. Im Entwurf steht dann oben ein Hinweis; im Fuß des PDF fehlt die Nummer.

- Ist die Nummer beantragt, schreib das in den Fußtext, etwa „USt-IdNr. ist beantragt und wird nachgereicht“. Für mehrere Angebote lohnt sich ein [Textbaustein](rechnungen-texte.md#textbausteine).
- Die **Rechnung** aus dem Angebot braucht Steuernummer oder USt-IdNr. in den [Firmendaten](einrichtung-firmendaten.md#firmendaten), bei Reverse Charge, innergemeinschaftlicher Lieferung und Ausfuhr die USt-IdNr.

    Auch die Auftragsbestätigung braucht Steuernummer oder USt-IdNr.; sie nennt dann die inzwischen eingetragenen Nummern, übernimmt aber den Fußtext des Angebots, wenn es keinen [Standard-Fußtext für Auftragsbestätigungen](rechnungen-texte.md#standard-je-belegart) gibt.
- Die USt-IdNr. des Kunden bleibt bei Reverse Charge und innergemeinschaftlicher Lieferung auch im Angebot Pflicht.

## Neue Revision

Ändert sich nach dem Versand etwas, etwa ein Preis oder die Gültigkeit, legt **Neue Revision** am festgeschriebenen Angebot einen Entwurf mit dessen Inhalt an. Datum und „Gültig bis“ sind neu wie beim Kopieren, der Leistungszeitraum bleibt.

- Beim Festschreiben trägt die Revision die Nummer des Angebots mit Zusatz: `AN-2026-004 Rev. 2`, danach `Rev. 3`. Der Nummernkreis zählt dafür nicht weiter. Rechnung und Auftragsbestätigung aus der Revision nennen diese Nummer.
- Die bisherige Fassung bekommt den Status **Ersetzt**. Sie bleibt unverändert samt PDF abrufbar.

    Eine Antwort des Kunden lässt sich an ihr nicht mehr festhalten oder zurücknehmen, abrechnen oder per E-Mail senden lässt sie sich auch nicht. Beide Seiten verweisen aufeinander.
- Eine Revision geht an denselben Kunden.
- Auch nach Ablauf oder Ablehnung gibt es eine neue Revision. Nicht möglich ist sie:
    - solange das Angebot angenommen ist,
    - wenn es dazu eine Rechnung (auch Entwurf oder Abschlag), eine Auftragsbestätigung oder eine wiederkehrende Rechnung gibt: Diese Belege beziehen sich auf genau diese Fassung, auch wenn die Annahme danach zurückgenommen wurde.

    Eine stornierte Rechnung zählt nicht.
- Je Fassung gibt es höchstens eine Revision. Liegt ihr Entwurf schon vor, öffnet ihn der Knopf **Revision … bearbeiten** (etwa „Revision 2 bearbeiten“); gelöscht, lässt sich die Revision neu anlegen.

## Per E-Mail senden

**Angebot senden** schickt das PDF über deinen [E-Mail-Zugang](einrichtung-email.md), mit Betreff und Text aus der Vorlage Angebot und den angehakten [Anhängen](angebote-positionen.md#anhänge), [wie bei der Rechnung](rechnungen-versenden.md#per-e-mail-versenden).

**Später senden …** [plant den Versand](rechnungen-versenden.md#später-senden). Der geplante Versand entfällt auch, wenn du das Angebot vorher durch eine Revision ersetzt oder die Antwort des Kunden einträgst.

Jeder Versand steht beim Angebot; ✉ in der Liste markiert versendete Angebote. Kam die E-Mail nicht an, kann Haben das [am Angebot melden](rechnungen-versenden.md#nicht-zugestellt); Nachfassen erledigt den Hinweis auch.

Hat der Kunde angenommen, sendest du an derselben Stelle die [Auftragsbestätigung](auftragsbestaetigungen.md#per-e-mail-senden).

Für Kunden mit Sprache Englisch sind Angebot und E-Mail englisch ([Rechnungen auf Englisch](rechnungen-ausland.md#rechnungen-auf-englisch)).

Wo der Browser es kann, gibst du ein festgeschriebenes Angebot mit [**Teilen**](rechnungen-liste.md#teilen) direkt an eine andere App, etwa an einen Messenger.

### Nachfassen

Ab sieben Tagen vor „Gültig bis“ ([einstellbar](einrichtung-vorgaben.md#ablaufende-angebote)) steht ein offenes Angebot auf der [Übersicht](einrichtung-oberflaeche.md#die-übersicht) unter **Zu erledigen**, mehrere als ein Eintrag.

**Nachfassen** am Angebot öffnet das Versandformular mit der Vorlage **Angebot nachfassen** ([ändern](rechnungen-versenden.md#per-e-mail-versenden)). PDF und angehakte [Anhänge](angebote-positionen.md#anhänge) gehen noch einmal mit. Von selbst fasst Haben nicht nach.

- Der Eintrag verschwindet, sobald du nachgefasst hast, der Kunde angenommen oder abgelehnt hat, eine Rechnung, Auftragsbestätigung oder wiederkehrende Rechnung dazu besteht, eine [neue Revision](#neue-revision) das Angebot ersetzt oder es abgelaufen ist. **Erneut senden** zählt nicht als Nachfassen.
- Unter **Per E-Mail** steht der Versand als **Nachgefasst**. Nachfassen geht auch früher und mehrmals, aber nur, solange das Angebot offen ist. Ein [geplanter Versand](rechnungen-versenden.md#später-senden) des Angebots bleibt dabei stehen.

## Aufbewahrung

Angebote sind Handelsbriefe (§ 257 HGB, § 147 AO) und werden sechs Jahre aufbewahrt.

- Nach dem Festschreiben sind sie unveränderlich und samt Positionen, Anhängen und PDF [versiegelt](buchhaltung-siegel.md); nur Antwort des Kunden, Auswahl und Rechnungsbezug ändern sich noch, mit Änderungsprotokoll.
- Im [Jahresarchiv](exporte-jahresarchiv.md#jahresexport) liegen sie unter `angebote/`, mit `angebote.csv` und den Anhängen.
