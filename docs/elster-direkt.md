---
title: "ELSTER direkt aus Haben senden (ERiC)"
description: >-
  Voranmeldung und Jahreserklärungen mit ERiC prüfen, testweise und echt senden, was nach dem Senden gilt und der simulierte Modus.
---

# Direkt aus Haben

Haben sendet über ERiC, die Bibliothek der Finanzverwaltung, mit deiner Zertifikatsdatei. Was du dafür brauchst und wie du es einrichtest: [ELSTER einrichten](einrichtung-elster.md#was-du-brauchst).

Der Bereich zum Senden steht auf der Seite der Voranmeldung, der Jahreserklärung oder Meldung:

| Knopf | Braucht | Was passiert |
| --- | --- | --- |
| **Nur prüfen** | vollständige Firmendaten, mit ERiC die eigene Hersteller-ID | ERiC prüft die Daten gegen Schema und Plausibilitätsregeln des Jahres, ohne zu senden. |
| **Prüfen und testweise senden** (Haken **Nur Testübermittlung** gesetzt) | dazu Zertifikat und PIN | Der ELSTER-Server nimmt die Daten an, leitet sie aber nicht ans Finanzamt weiter. Der Entwurf bleibt ein Entwurf. |
| **Prüfen und senden** (Haken entfernt) | wie oben | Echte Übermittlung nach der Rückfrage **Verbindlich senden**. Der Dialog nennt, was gesendet wird: Steuerart, Zeitraum und, wo es ihn gibt, den Betrag. |

Vor jedem Prüfen oder Senden speichert Haben den Entwurf und rechnet einen aus den Buchungen berechneten Entwurf neu. Danach arbeitet ERiC auf dem Server, je nach Vorgang Sekunden bis zwei Minuten.

Währenddessen sind die Knöpfe gesperrt; der Sendeknopf zeigt **Läuft …**. Schließt du die Seite, läuft die Übermittlung trotzdem zu Ende und steht danach im **Verlauf**. Ein zweiter Klick, auch in einem anderen Tab, startet keine zweite.

Die PIN fragt Haben bei jeder Übermittlung ab und speichert sie nicht; nur für den [automatischen Postfachabruf](finanzamt.md#automatisch-abrufen) kannst du sie verschlüsselt hinterlegen.

Je Serverprozess laufen höchstens zwei ELSTER-Vorgänge gleichzeitig. Sind beide Plätze belegt, weist Haben dich darauf hin; warte ein Ergebnis ab und versuche es erneut.

Nach einer echten Übermittlung:

- Die Voranmeldung bzw. Erklärung ist festgeschrieben und ändert sich nicht mehr.
- Die [Frist](fristen.md) ist erledigt.
- Im **Verlauf** steht jeder Versuch, auch ein fehlgeschlagener, ein [unklarer](elster-fehler.md#unklare-übermittlung-klären) erst nach der Klärung, mit Ergebnis, Transfer-Ticket, gesendetem XML und Protokoll-PDF. Die Einträge lassen sich nur ergänzen, nicht ändern oder löschen; im [Jahresexport](exporte-jahresarchiv.md#jahresexport) liegen die Protokolle bei.
- Eine Korrektur der Voranmeldung ist eine [berichtigte Anmeldung](umsatzsteuer-abgeben.md#berichtigte-anmeldung) aus Haben; eine berichtigte Jahreserklärung gibst du meist in Mein ELSTER ab (Ausnahmen unter [Jahreserklärungen](jahreserklaerung.md#übermitteln-und-berichtigen)).

Nur dieser Weg kann außerdem Bescheide aus dem [ELSTER-Postfach](finanzamt.md#bescheide-aus-dem-elster-postfach) holen, dem Finanzamt [Nachrichten](finanzamt.md#freie-nachricht) schicken, die [Vorauszahlungen herabsetzen](finanzamt.md#vorauszahlungen-herabsetzen) und die [Bankverbindung ändern](finanzamt.md#bankverbindung-ändern).

## Was der Bereich zeigt

Der Bereich zeigt nur, was mit deiner Einrichtung geht:

- **Ohne ERiC** steht er zugeklappt als **Über ERiC senden** mit „nicht eingerichtet“ und dem Link **ERiC einrichten**. Aufgeklappt läuft alles [simuliert](#simulierter-modus).
- **Mit ERiC, ohne eigene Hersteller-ID** steht dort nur ein Satz mit Link auf [Hersteller-ID beantragen](einrichtung-elster.md#hersteller-id-beantragen), ohne Knopf: ERiC lehnt dann schon das Prüfen ab. Dasselbe gilt für das Postfach.
- **Ohne Zertifikat** geht nur **Nur prüfen**; PIN, Haken und Sendeknopf kommen mit dem Zertifikat.
- **Ohne eigene Hersteller-ID** stehen **In Mein ELSTER eintragen** und **Schon anders abgegeben?** über dem Senden, denn dann ist Mein ELSTER der Hauptweg.

    Bei Umsatzsteuererklärung und Anlage EÜR ist **Für ELSTER kopieren** der Knopf; **Abgabe außerhalb von Haben vermerken** und **Über ERiC senden** stehen hinter dem Pfeil daneben, mit eingerichtetem ERiC statt des Sendens **Hersteller-ID für ERiC beantragen**.

## Simulierter Modus

Ohne eingerichtetes ERiC zeigen alle Seiten, die an ELSTER senden, den Hinweis „Senden ist noch nicht eingerichtet: Prüfen und Senden laufen nur simuliert, nichts geht an das Finanzamt.“ (bei der Zusammenfassenden Meldung: an das Bundeszentralamt für Steuern).

Der Hinweis trägt den Link **ERiC einrichten**; bei Umsatzsteuererklärung und Anlage EÜR steht er im Dialog **Über ERiC senden**.

So probierst du die Seiten aus, bevor ERiC, Hersteller-ID und Zertifikat da sind:

- **Nur prüfen** prüft nur, ob das XML wohlgeformt ist, bei der Voranmeldung auch, ob Kz 83 gesetzt ist.
- Eine Testübermittlung bekommt ein erfundenes Ticket (`fake-…`) und ein Protokoll-PDF mit dem Text „Testprotokoll – keine echte Übermittlung“.
- Der Postfachabruf liefert erfundene Beispielbescheide.

Eine echte Übermittlung lehnt Haben ab, solange kein ERiC eingerichtet ist; der Haken **Nur Testübermittlung** bleibt gesetzt. So wird nichts als gesendet festgeschrieben, das nie beim Finanzamt war.

Bleibt eine Übermittlung ohne Antwort, lies [Unklare Übermittlung](elster-fehler.md#unklare-übermittlung-klären).
