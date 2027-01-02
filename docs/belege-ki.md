---
title: "Belege mit KI auslesen und Vorschläge nutzen"
description: >-
  Welche Daten an den KI-Dienst gehen, was zurückkommt, wie Haben Belege in einer Warteschlange ausliest und
  Kategorien vorschlägt.
---

# KI-Auslesung

Die KI-Auslesung ist optional. Sie liest PDFs und Fotos (JPEG, PNG, WebP) mit Claude, OpenAI, OpenRouter oder einem eigenen Modell. Ohne Anbieter funktioniert alles andere weiter, auch das Lesen von E-Rechnungen.

Welcher Anbieter gilt und wie du ihn einrichtest, steht unter [KI-Auslesung von Belegen](einrichtung-vorgaben.md#ki-auslesung-von-belegen).

## Was an den Dienst geht

- **Claude** erhält das PDF als Datei.
- **OpenAI-kompatibel:** standardmäßig die ersten vier Seiten als Bilder und der auslesbare Text aller Seiten in Reihenfolge, insgesamt bis zu 40.000 Zeichen. So kann etwa der Endbetrag auf Seite 6 mitkommen.
- **Scan ohne Textschicht:** Dann fehlt eine Seite wie diese, wenn sie außerhalb der [Bildgrenze](installation-konfiguration.md#umgebungsvariablen) (`EXTRACTION_MAX_PAGES`) liegt.
- **Hinweise:** Haben weist am Beleg auf fehlende Seiten und auf gekürzten oder nicht rechtzeitig gelesenen Text hin.
- **OCR-Text:** Hat ein Dokumentenarchiv zum Scan oder Foto seinen [OCR-Text mitgeschickt](api-belege.md#ocr-text-mitschicken), geht auch der mit.

Mit dem Beleg gehen eine feste Anweisung und die Liste der Ausgabenkategorien an den Dienst, sonst nichts aus deiner Buchhaltung. HEIC-Fotos und XML-Dateien gehen nicht an die KI.

## Was die KI liefert

Die KI liefert die Belegfelder, die Zeilen und einen IBAN-Vorschlag. Nennt der Beleg Anschrift und E-Mail des Rechnungsstellers, liefert sie auch diese für den neuen Kontakt.

- **IBAN:** In den Kontakt kommt sie nur als Vorschlag ([Lieferant wählen](belege-pruefen.md#lieferant-wählen)), in eine Überweisung nie.
- **Abweichung:** Weicht sie von der im Kontakt ab, [weist die Belegseite darauf hin](belege-iban.md#abweichende-iban-auf-pdf-oder-foto).

Haben prüft Summen, Vorzeichen, Rundung und Währung und schreibt Auffälligkeiten als Hinweis an den Beleg, dazu den Hinweis der KI zu unklaren Stellen. Hat Haben einen Betrag auf Cent gerundet, ist er gerechnet und nicht abgelesen: Prüfe ihn am Beleg.

## Steuersätze und Positionen

Den Steuersatz übernimmt Haben so, wie der Beleg ihn ausweist, bis 25 %, etwa 16 % aus dem zweiten Halbjahr 2020, 7,8 % eines Landwirts oder 20 % aus Österreich. War der Satz am Tag der Leistung keine Vorgabe, ist er ein [eigener Satz](belege-betraege.md#eigener-steuersatz), und ein Hinweis sagt, was dann gilt. Bei 19 % oder 7 % von einem Rechnungssteller im Ausland fragt ein Hinweis, ob es deutsche Umsatzsteuer ist.

Versicherungsbeiträge sind umsatzsteuerfrei ([§ 4 Nr. 10 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__4.html)), und die Versicherungsteuer darauf ist keine Vorsteuer ([§ 15 Abs. 1 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)): Der Beitrag steht mit ihr zu 0 % am Beleg. Ordnet die KI den Beleg unter **Versicherungen** ein und liest trotzdem Umsatzsteuer, nennt ein Hinweis die Schritte zu 0 %; **Buchen** sperrt er nicht. Bei **Kfz: Versicherung** kommt kein Hinweis.

Fehlt der Satz eines Betrags oder ist er unleserlich, ergänzt du die Position von Hand.

- **Über 25 %:** Auch so einen Betrag übernimmt Haben nicht; ist es ausländische Umsatzsteuer, ergänzt du ihn mit dem Bruttobetrag zu 0 %.
- **Kein 0 %:** Von selbst setzt Haben in keinem der Fälle 0 %.
- **Ohne Gesamt:** Hat die KI keins gelesen, rechnet Haben es aus allen gelesenen Beträgen, damit **Buchen** am fehlenden Betrag anhält; ein Hinweis sagt es.

Die erkannten Zeilen werden **Positionen** mit ihrer Beschreibung; lässt der Beleg keine erkennen, gibt es eine Position je Steuersatz. Zeilen ohne Betrag lässt Haben weg.

- **Abschlagsplan** mit gleich hohen Raten: eine Zeile je Rate; die Summe der Raten ist der Betrag am Beleg.
- **Privatanteil:** Ein [Privatanteil](belege-privatanteil.md) aus den Firmendaten gilt gleich für jede Zeile dieser Kategorie.

Die KI bucht nie selbst. Ein ausgelesener Beleg bleibt „Zu prüfen“, bis du ihn mit **Buchen** bestätigst; eine [Vorlagegrundlage](belege-vertraege.md) steht „In Vorlage übernommen“ oder „Abgelegt“ und wird nie gebucht.

## Neu auslesen

**Mit KI neu auslesen** im Menü **⋯** wiederholt die Auslesung, solange der Beleg nicht gebucht ist, und überschreibt Felder und Positionen.

- **Kostenstelle:** Sie bleibt, wenn alle betrieblichen Positionen dieselbe haben. Bekommt der Beleg dabei nur Privatanteile oder die Kategorie Einfuhrumsatzsteuer, entfällt sie.
- **Vorlagegrundlage:** Dort steht der Punkt gesperrt da und nennt den Grund.
- **Fehler,** etwa ein ungültiger Schlüssel oder eine Zeitüberschreitung, stehen am Beleg, der dann „Prüfen“ heißt. Eine Vorlagegrundlage bleibt auch dann „In Vorlage übernommen“ oder „Abgelegt“.

## Warteschlange und Grenzen

Haben liest höchstens so viele Belege gleichzeitig aus, wie unter **Parallele Anfragen** eingestellt ist (Vorgabe 4). Neu Hochgeladene, auch per E-Mail und REST-API, und **Mit KI neu auslesen** kommen vor allen Wartenden dran.

Über der Liste steht, wie viele Belege warten, ausgelesen werden und nicht ausgelesen sind, und wann der nächste Versuch kommt:

- **Anhalten** und **Fortsetzen:** Laufende Belege werden noch fertig, die übrigen warten, auch über einen Neustart hinweg.
- **Neu auslesen** für die markierten ungebuchten Belege und **Nicht ausgelesene erneut auslesen** für die angezeigten. Ein zweiter Lauf hilft auch ohne Fehler, denn ein Modell liefert nicht immer dasselbe.

Unter **Einstellungen › KI-Assistenten und API › Grenzen der Belegauslesung** stellst du die parallelen Anfragen und das Kontingent deines Anbieters ein: Tokens je Anfrage, Anfragen pro Minute und Tokens pro Minute, je optional.

Haben schickt eine Anfrage erst, wenn sie alle gesetzten Grenzen einhält. Eine, die allein schon darüber liegt, schickt es nicht und nennt den Grund am Beleg.

- **Dienst ausgelastet oder startet noch** (HTTP 429 oder 503, bei Anthropic auch 529): Am Beleg steht „KI-Dienst gerade nicht bereit“ statt eines Fehlers.
- **Nie sofort erneut:** Haben fragt nie sofort erneut, denn das verlängerte die Überlastung nur.

**Erneut auslesen nach** und **Versuche höchstens** in derselben Karte lassen Haben nach einem vorübergehenden Fehler selbst erneut auslesen: nach der Wartezeit in Minuten, höchstens so oft wie eingestellt, den ersten Versuch mitgezählt. Beide Felder leer heißt nie.

- **Vorübergehend** sind ein Dienst, der gerade nicht bereit ist, eine Zeitüberschreitung, ein nicht erreichbarer Dienst, ein ausgelasteter PDF-Leser, ein Fehler des Dienstes selbst (HTTP 5xx) und bei Claude eine Auslesung, die Anthropic abbricht, weil die Antwort nicht ins vorgegebene Format passt.
- **Nicht wiederholt** werden ein abgelehnter Schlüssel, ein unbekanntes Modell, ein unlesbares PDF, eine überschrittene Grenze je Anfrage, eine abgeschnittene Antwort und eine Ablehnung durch die KI.
- Der Beleg nennt den nächsten Versuch, etwa „Haben liest den Beleg um 14:35 Uhr erneut aus (Versuch 2 von 3)“. Dann reiht Haben ihn hinten in die Warteschlange. Nach dem letzten Versuch bleibt die Meldung stehen.
- **Anhalten** hält auch die Wiederholung an, über einen Neustart hinweg.
- **Von Hand:** **Mit KI neu auslesen**, **Neu auslesen** und **Nicht ausgelesene erneut auslesen** lesen sofort aus und zählen die Versuche von vorn, auch bei ausstehendem Versuch.
- **Speichern:** Speicherst du den Beleg von Hand, entfällt der nächste Versuch.

## Vorschläge aus früheren Belegen

Kategorie und Bezahlung schlägt Haben aus allen gebuchten Belegen desselben Lieferanten vor, ohne KI-Modell. Erkannt wird der Lieferant am gewählten Kontakt, an der USt-IdNr. oder am Namen. Stornierte Belege zählen nicht.

- **Kategorie je Position:** Hast du bei diesem Lieferanten schon Positionen mit derselben Beschreibung gebucht, die häufigste Kategorie dieser Positionen. Sie geht der Kategorie der KI vor.
    - Auf der Rechnung eines Marktplatzes bleibt so die „Anzeigengebühr“ Werbung und die „Verkaufsprovision“ eine Fremdleistung.
- **Kategorie der übrigen Positionen:** Kommt in allen Belegen des Lieferanten nur eine Kategorie vor, diese; ein Privatanteil zählt dabei nicht als zweite.
    - Sonst gilt die Kategorie der KI, und die häufigste des Lieferanten steht als Hinweis über den Positionen.
    - Bei einem Druckdienstleister kann die KI so je Beleg zwischen Fremdleistung und Werbung unterscheiden. Bei einer E-Rechnung gilt die häufigste.
- **Bezahlung:** nur wenn sie mindestens zweimal und bei mehr als der Hälfte der Belege so gebucht wurde.

Bei Gleichstand gilt die zuletzt gebuchte Kategorie. Von der Beschreibung zählen nur die Buchstaben, groß wie klein: „Anzeigengebühr 11/2026“ und „Anzeigengebühr 12/2026“ sind gleich. Ein ausgeschriebener Monat zählt mit: „Gebühr November“ und „Gebühr Dezember“ sind verschieden.

Diese Fälle weichen ab:

- **Nur eine Kategorie:** Bei [Fremdwährung](belege-fremdwaehrung.md), [innergemeinschaftlichem Erwerb](belege-erwerb.md) und einer [Abrechnung über einen Zeitraum](belege-abrechnung.md) schlägt Haben eine Kategorie für den ganzen Beleg vor, denn mehrere lassen sich dort nicht buchen. Wählst du den Erwerb erst danach, gib allen Positionen dieselbe Kategorie.
- **Anlagegüter:** War eine Position bisher ein Anlagegut, bleibt sie im Vorschlag eines. Stehen andere Positionen daneben, erfasst du sie als eigenen Beleg.
- **Eigene Konten:** Haben schlägt nur die Kategorie vor. Das [eigene Konto](buchhaltung-eigene-konten.md) wählst du selbst.
- **Privatentnahme** schlägt Haben nie vor. Eine private Position stellst du jedes Mal selbst um.

Die Begründung nennt, wie oft und wann zuletzt so gebucht wurde:

- **Über den Positionen** und unter **Bezahlung**, etwa „Bisher 7 von 9 Belegen als Software und Lizenzen (6837) gebucht, zuletzt am 03.11.2026“. Hatte jeder Beleg diese Kategorie, mindestens einer aber noch eine andere, steht „teils zusammen mit anderen Kategorien“ dabei.
- **Unter der Position**, etwa „Gleiche Beschreibung bisher 5× als Werbung (6600) gebucht, zuletzt am 03.11.2026“.

Liest Haben einen Beleg aus einer E-Rechnung oder mit der KI aus, trägt es Kategorien und Bezahlung gleich ein. Sonst steht der Vorschlag nach dem **Speichern** da, und du setzt ihn mit **übernehmen**; **für Positionen ohne Kategorie übernehmen** lässt Positionen mit eigener Begründung aus.

Für Bankumsätze ohne Beleg lernt der [Bankabgleich](bank-vorschlaege-ohne-rechnung.md) auf dieselbe Weise.
