---
title: "Anlage EÜR je Betrieb abgeben"
description: >-
  Mit mehreren Betrieben gibst du für jeden eine eigene Anlage EÜR ab. Stand je Betrieb, Steuernummern und wann
  ein Jahr als erledigt gilt.
---

# Mehrere Betriebe

Sind [mehrere Betriebe](buchhaltung-betriebe.md) eingeschaltet, gibst du für jeden Betrieb eine eigene Anlage EÜR ab ([Anleitung zur EÜR](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), „Allgemeines“).

## Die Kacheln

Über der Karte steht bei **Anlage EÜR für** eine Kachel je Betrieb und für **Gesamt**, mit Stand („Übermittelt“, „Vermerkt“, „Offen“) und Gewinn oder Verlust; ein Klick wählt die Karte darunter.

Offene Punkte stehen wie auf der Karte als „2 Warnungen“, bei einem abgegebenen Betrieb dahinter: „Übermittelt · 1 Warnung“.

Je Betrieb stehen Stand, Zeilen, Anlagenverzeichnis und die Abgabe: übermitteln, vermerken oder für ELSTER kopieren. **Gesamt** zeigt die Summe ohne Abgabe.

Die Wahl steht in der Adresse (`?betrieb=`): Neu laden und Zurück bleiben beim Betrieb, und du kannst den Link teilen. Beim Betrieb für Buchungen ohne KOST1 steht, was davon „ohne Zuordnung“ ist.

## Was übermittelt wird

Haben übermittelt den Namen des Betriebs als Art des Betriebs ([höchstens 25 Zeichen](jahreserklaerung.md#angaben-für-die-anlage-eür)) und seine Einkunftsart. Fehlt die Einkunftsart, sperrt ein Fehler die Abgabe. Der Link **Zum Betrieb** öffnet den Betrieb in den Einstellungen zum Bearbeiten.

- **Ohne eigene Steuernummer** geht der Betrieb unter der Steuernummer der Firma raus.
- **Mit eigener** steht sie in jedem Jahr im Vorsatz, ab dem Jahr 2025 mit der Steuernummer der Firma als Leitsteuernummer.
- **W-IdNr:** Die W-IdNr des Betriebs übermittelt Haben ab dem Jahr 2025, wenn du sie erfasst hast, auch ohne eigene Steuernummer.

Als Leitsteuernummer gehört in die Anlage EÜR die Steuernummer der Einkommensteuererklärung, der sie zuzuordnen ist ([Hilfe zur Anlage EÜR](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)).

Ein Feld dafür hat Haben nicht; es nimmt die Steuernummer der Firma. Das ist eine Vorgabe von Haben; stimme sie mit der Steuerberatung ab.

## Ganz je Betrieb oder ganz gemeinsam

Ein Jahr geht ganz je Betrieb oder ganz gemeinsam:

- Mit eingeschalteten Betrieben ist die gemeinsame Abgabe gesperrt; ein Jahr, das du vorher gemeinsam abgegeben hast, bleibt gemeinsam.
- Sind die Betriebe nach einer Abgabe je Betrieb wieder ausgeschaltet, gilt ein vollständig abgegebenes Jahr als abgegeben.
- Fehlt noch ein Betrieb, bietet die Seite keine Abgabe an; schalte die Betriebe dafür wieder ein. Bis dahin bleiben Frist und Wechsel zur Bilanz offen.

Übermittlung und Vermerk eines Jahres laufen nacheinander, auch bei verschiedenen Betrieben; so entsteht nie eine gemeinsame Abgabe neben einer je Betrieb.

## Welche Betriebe für ein Jahr zählen

Es zählen der Betrieb für Buchungen ohne KOST1 und jeder Betrieb,

- für den das Jahr schon abgegeben ist,
- oder dessen Anlage EÜR Werte hat: Einnahmen oder Ausgaben in seiner EÜR oder eine Korrektur zum Investitionsabzugsbetrag.

Auch ein offener IAB (ungeprüft oder mit abgelaufener Frist) hält den Betrieb im Jahr (seine Meldung sperrt die Abgabe). Seine Anteile an den Zahlungen ans Finanzamt zählen mit, etwa die Abschlusszahlung des Vorjahres.

Es ist dieselbe Rechnung wie bei der Meldung „Keine Betriebseinnahmen und -ausgaben im Jahr“: Ein Betrieb ohne Werte bekommt keine Abgabe angeboten.

Entnahmen und Einlagen allein zählen nicht als Werte. Trägt eine Entnahme die KOST1 eines Betriebs, der in dem Jahr sonst nichts gebucht hat, steht sie in keiner Anlage EÜR.

Eine Anlage im Bestand zählt nur mit, wenn sie im Jahr Abschreibung oder Privatnutzung bucht. Die Gewerbesteuer allein gibt keine Werte, weil sie keine Betriebsausgabe ist.

Ihre Erstattungszinsen (§ 233a AO) sind Betriebseinnahmen und gehören wie die Gewerbesteuer zum einzigen Gewerbebetrieb, sonst zum Betrieb für Buchungen ohne KOST1.

> [!IMPORTANT]
> Wann es einen Betrieb gab, weiß Haben nicht; die Regel ist eine Vorgabe von Haben. Stimme mit der Steuerberatung ab, für welche Betriebe du eine Anlage EÜR abgibst.

## Wann das Jahr erledigt ist

Die Frist der Anlage EÜR und der Wechsel zur Bilanz warten, bis alle Betriebe abgegeben sind, die für das Jahr zählen; das sagt auch der Dialog beim Vermerk. Haben hält mit jeder Abgabe fest, welche das sind (eine Berichtigung ausgenommen).

- Haben alle diese Betriebe abgegeben, ist das Jahr erledigt; wie bei der gemeinsamen Abgabe öffnen es weder eine spätere Buchung noch das Ausschalten der Betriebe.
- Hat ein Betrieb seitdem keine Werte mehr, etwa weil du seinen IAB zurückgenommen hast, wartet das Jahr nicht mehr auf ihn.
- Die Übersicht des Jahres zeigt einen später „wertig“ gewordenen Betrieb als offen.

Eine [Berichtigung](jahreserklaerung.md#übermitteln-und-berichtigen) wegen des Investitionsabzugsbetrags betrifft nur den Betrieb des IAB. Wie sich die Zahlungen ans Finanzamt aufteilen, hält die erste Abgabe für alle Betriebe fest ([Zahlungen ans Finanzamt](buchhaltung-betriebe-steuer.md#zahlungen-ans-finanzamt)).
