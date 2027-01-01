---
title: "Doppelte Bankumsätze vermeiden und klären"
description: >-
  Wie Haben Dubletten erkennt, was beim Mischen von Datei und Abruf gilt, Saldenprüfung und warum Importe
  unveränderlich sind.
---

# Was beim Import passiert

Hier steht, was Haben mit den Umsätzen aus Datei und Abruf macht.

## Dubletten

Gleiche Umsätze (Buchungsdatum, Betrag, IBAN der Gegenseite und Verwendungszweck) überspringt Haben. Du kannst also überlappende Zeiträume oder dieselbe Datei noch einmal importieren. Zwei echte, gleiche Buchungen in einer Datei bleiben beide.

Beim Abruf erkennt Haben Umsätze zuerst an der Kennung der Bank. Bei FinTS und bei einer Kennung aus Tag und laufender Nummer (etwa `2026-10-05-0`) vergleicht es zwischen Abrufen die vier Angaben oben. Die Nummer verschiebt sich, sobald am selben Tag eine Zahlung dazukommt. Beim [Vergleich mit einer Datei](#datei-und-abruf-mischen) berücksichtigen Bankabruf und Vivid auch den Namen.

> [!WARNING]
> Die Gegen-IBAN gehört zum Vergleich. Hast du einen Zeitraum über eine [Spaltenzuordnung](bank-spaltenzuordnung.md) ohne IBAN-Spalte importiert, importiere ihn nicht noch einmal im Format der Bank (etwa Consorsbank, Deutsche Bank, Volks- und Raiffeisenbank), sonst kommen Umsätze mit Gegen-IBAN doppelt. Ebenso CAMT.053 von Vivid Business, die du bis Version 0.11.0 importiert hast: Damals blieb die Gegenpartei leer.

## Mögliche Dublette

Ähnliche Umsätze, die getrennt abgerufen wurden und nicht beide eine belastbare Bankreferenz haben, zeigt Haben als **Mögliche Dublette**; in den Umsatzdetails stehen beide Texte, und Vorschläge lassen den Verdacht aus.

Nennt ein FinTS-Abruf einen Umsatz aus einem früheren FinTS-Abruf jetzt einen Tag später, steht der Verdacht am alten, damit der richtige Tag bleibt; ist der alte schon zugeordnet und liegen beide Tage im selben Monat, steht er am neuen.

- **Ist eine Dublette** nimmt den Umsatz aus den offenen Beträgen und aus dem berechneten Guthaben eines Zahlungsdienstleisters. Hat er schon eine Zuordnung, Verrechnung oder Ausbuchung, hebe sie zuerst auf.
- **Keine Dublette** kennzeichnet die Zahlung als eigenständig.
- **Entscheidung zurücknehmen** hebt die Entscheidung auf. Der Umsatz bleibt erhalten; das Änderungsprotokoll hält alles fest.

Ohne automatischen Verdacht wählst du im offenen Umsatz am Pfeil neben dem Hauptknopf **Als Dublette markieren**, suchst den vollständig offenen Originalumsatz desselben Kontos, prüfst beide mit **Auswahl prüfen** und bestätigst mit **Als Dublette markieren**.

## Datei und Abruf mischen

Abruf und Datei schreiben denselben Umsatz oft verschieden, dann erkennt Haben ihn nicht als Dublette. Ein Konto bekommt seine Umsätze deshalb ab einem Tag aus einer Quelle; wer wechselt, beginnt am Tag nach dem letzten vorhandenen Umsatz.

- **Nach einem Dateiimport** beginnt der [Abruf](bank-abruf.md) von selbst am Tag nach dem letzten Umsatz, auch wenn der im Vorjahr liegt. Ein selbst eingetragener Tag unter **Umsätze abrufen ab** gilt nur, wenn die Datei nicht bis dahin reicht.
- **Datei nach einem Abruf:** Der nächste Abruf beginnt erst nach der Datei, wenn sie ohne Lücke an den Stand des letzten Abrufs anschließt oder ihn überdeckt, auch über mehrere Dateien hinweg.

    Beginnt sie später, holt der Abruf die Tage dazwischen, bei Bankabruf, FinTS und Vivid.

    - **Bankabruf und Vivid** vergleichen bei gleichem Tag und Betrag die Gegen-IBAN, den Namen und den Verwendungszweck mit der Datei.

        - „STROMWERK NORD GMBH“ und „Stromwerk Nord“ erkennt Haben als dieselbe Zahlung und vermerkt das im Importprotokoll.
        - Gleiche Gegen-IBANs können auch bei abweichenden Namen genügen. Bei verschiedenen IBANs bleiben beide Zahlungen erhalten.
        - Ohne IBAN bleiben erkennbar verschiedene Empfänger wie „Bäcker Nord“ und „Stromwerk Nord“ getrennt. Fehlen Angaben zur Gegenseite, können Tag und Betrag allein genügen.

        Ist ein Umsatz doch doppelt, wählst du **Als Dublette markieren**.
    - **FinTS:** Haben erkennt einen Umsatz nur als Dublette, wenn auch Gegen-IBAN und Verwendungszweck übereinstimmen; sonst markierst du ihn im offenen Umsatz über **Als Dublette markieren** ([Dubletten](#dubletten)).
- **Stichtag:** Mit dem ersten Abruf merkt sich Haben, ab welchem Tag die Bank liefert.

    - **Automatischer Abruf** zeigt ihn hinter dem Konto („Bankabruf seit …“, mit „davor Dateien oder FinTS“).
    - Abgerufene Umsätze davor übernimmt Haben nicht und nennt sie im Importprotokoll; fehlt einer in deiner Datei, exportiere diesen Tag neu und importiere ihn.
- **Datei nach dem Stichtag:** Aus einer Datei übernimmt Haben nur Buchungen vor dem Stichtag; die Meldung nennt die ausgelassenen.

    Gibt es ab dem Stichtag eine echte Lücke, exportiere nur den fehlenden Zeitraum, importiere ihn und wähle in der Meldung **Trotzdem übernehmen**. Diese Ausnahme kann doppelte Umsätze bringen.

Kommen in einen Zeitraum, der schon Umsätze aus einem anderen Format oder dem Abruf hat, neue dazu, meldet Haben Quelle, Zeitraum und Anzahl.

## Saldenprüfung

Haben vergleicht den Anfangssaldo der neuen Datei mit dem Endsaldo des vorigen Imports desselben Kontos. Passen sie nicht zusammen, meldet Haben eine Lücke mit Differenz, etwa: „Lücke: Anfangssaldo … passt nicht zum Endsaldo … des vorigen Imports. … vermutlich fehlen Umsätze dazwischen.“

Reicht der vorige Import über den Anfang der neuen Datei hinaus, kommt ein Hinweis auf die Überschneidung. Importiert wird trotzdem. Welche Formate Salden haben, steht in der [Formattabelle](bank-import.md#unterstützte-formate).

### Erster Import eines Kontos

Zur ersten Datei gibt es keinen Endsaldo, an dem Haben fehlende Umsätze erkennt. Nach dem Import stehen deshalb Anzahl, erster und letzter Tag und die Summe der Umsätze da, bei einer Datei mit Endsaldo auch der Kontostand vor dem ersten Umsatz, berechnet aus Endsaldo und Umsätzen.

Vergleiche die Zahlen mit deiner Bank, denn die Umsätze müssen vollständig sein (GoBD, [BMF-Schreiben vom 28.11.2019](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 36 und 40). Weicht der Kontostand davor ab, fehlen Umsätze in der Datei. Lade sie dann neu herunter und importiere sie noch einmal; schon vorhandene Umsätze überspringt Haben. Brach die erste Datei mitten im Verwendungszweck ab, steht dieser Umsatz danach doppelt da: Markiere ihn als [Dublette](#mögliche-dublette).

## Unveränderlichkeit

Importe, Umsätze, auch [von Hand eingetragene](bank-von-hand.md) mit ihren Fundstellen, Zuordnungen und [Verrechnungen](bank-aufheben.md#gegenläufige-umsätze-verrechnen) lassen sich nur ergänzen, nicht ändern oder löschen. Ein Fehler wird nicht überschrieben, sondern mit einer Gegenzeile aufgehoben (siehe [Zuordnung aufheben](bank-aufheben.md)).
