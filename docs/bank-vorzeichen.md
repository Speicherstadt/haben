---
title: "CSV-Import: Richtung und Vorzeichen richtig setzen"
description: >-
  Soll und Haben, Richtungsspalte und Vorzeichen umkehren beim CSV-Import, und was tun, wenn Umsätze falsch herum
  importiert sind.
---

# Richtung und Vorzeichen

Manche Banken und Kreditkarten schreiben Ausgänge nicht mit einem Minus. Dafür gibt es Soll und Haben, eine Spalte für die Richtung oder den Haken zum Umkehren.

## Soll und Haben

Jeder Betrag unter „Soll“ ist ein Ausgang, mit und ohne Minus, ein Betrag unter „Haben“ ein Eingang. Trägt er dort ein Minus, könnte er ein Storno sein, etwa eine zurückgebuchte Gutschrift; Haben übernimmt die Zeile dann nicht.

Zeigt der Kontoauszug einen Ausgang, importierst du zuerst die übrigen Umsätze und holst die Zeile danach aus derselben Datei nach: **Zuordnung ändern**, „Soll“ und „Haben“ auf **nicht übernehmen**, **Betrag** auf die Spalte „Haben“. Schon vorhandene Umsätze überspringt Haben hier, auch wenn der Dialog vor Dubletten warnt.

Stell die Zuordnung danach auf demselben Weg zurück, sonst fehlen im nächsten Export alle Ausgänge.

## Spalte für die Richtung

Steht neben einem Betrag ohne Vorzeichen eine Spalte, die Ausgang oder Eingang nennt, ordnest du sie als **Richtung** zu.

Heißt sie etwa `CdtDbtInd` oder „S/H“, schlägt Haben sie vor, bei „Soll/Haben“ und „Richtung“ nur, wenn darin eine der Angaben unten steht.

Tragen Beträge schon ein Plus oder Minus und widerspricht ihnen keine Angabe, schlägt Haben die Richtung nicht vor: Dann zählt das Vorzeichen.

Groß- und Kleinschreibung ist egal:

| Ausgang | Eingang |
| --- | --- |
| `DBIT`, `D`, `Debit`, `DR` | `CRDT`, `C`, `Credit`, `CR` |
| `S`, `Soll` | `H`, `Haben` |
| `Ausgang` | `Eingang` |

Fehlt die Angabe oder kennt Haben sie nicht, übernimmt es die Zeile nicht. Dasselbe gilt für einen Betrag, der neben der Richtung ein Plus oder Minus trägt: Er könnte ein Storno sein.

Heißt die Spalte „Soll/Haben-Kennzeichen“ und sagt das Vorzeichen am Betrag nicht schon dasselbe, ordnest du sie selbst zu; der Dialog weist darauf hin. Was `S` heißt, hängt von der Datei ab:

- **Kontoauszug:** `S` steht üblicherweise für einen Ausgang, und so liest Haben es. Prüfe danach die Vorschau: An der Zahl der Ausgänge und Eingänge siehst du, ob die Datei es auch so meint.
- **DATEV-Buchungsstapel:** Das Kennzeichen bezieht sich auf das Feld „Konto“ ([DATEV-Format, Buchungsstapel](https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch), Feld 2). Steht dort das Bankkonto, ist `S` ein Eingang, steht es im Gegenkonto, ein Ausgang. Importiere stattdessen den Kontoauszug der Bank.

Gilt das Vorzeichen in der ganzen Datei, stelle **Richtung** auf **nicht übernehmen**. Tragen alle Ausgänge ein Minus, genügt das. Tragen stattdessen die Eingänge eins, etwa Erstattungen, setzt du zusätzlich **Vorzeichen umkehren**.

## Vorzeichen umkehren

Stehen Ausgänge ohne Minus in der Datei und Eingänge mit, wie bei manchen Kreditkarten, setzt du diesen Haken. Mit einer Richtung oder mit Soll und Haben gibt es ihn nicht, dort steht schon fest, was ein Ausgang ist.

## Vor dem Import prüfen

Prüfe in der Vorschau vor dem Import, ob Ausgänge ein Minus tragen; darüber steht, wie viele Ausgänge und Eingänge es sind. Importierte Umsätze lassen sich nicht löschen.

Bei einer Kreditkarte nimmst du als **Buchungstag** schon beim ersten Import am besten die Spalte mit dem Tag des Einkaufs ([warum](bank-kreditkarte.md#ausgaben-und-tag-des-einkaufs)). Wechselst du die Spalte später, kommen schon importierte Umsätze mit dem anderen Tag ein zweites Mal.

## Mit falschem Vorzeichen importiert

Hast du Ausgänge schon als Eingänge importiert und stellst Richtung oder Vorzeichen erst danach richtig ein, bleiben die falschen Umsätze stehen: Löschen lassen sie sich nicht. Enthält eine Datei sie noch einmal, stehen sie danach doppelt da, als Eingang und als Ausgang.

Der Dialog warnt, wenn Richtung oder Vorzeichen anders sind als in der Zuordnung, die am Konto gespeichert ist. Das Konto merkt sich nur eine: Nach einer Datei mit anderer Kopfzeile warnt er nicht. Auch eine alte Datei, die nach der Änderung ohne Dialog durchgeht, bringt ihre Umsätze ohne Hinweis ein zweites Mal.

> [!WARNING]
> Verrechne einen falschen Eingang nicht mit dem richtigen Ausgang. Beide heben sich dann auf, und die Ausgabe fehlt in der EÜR.

Richtig wird es mit einer neu angelegten **Kreditkarte**:

1. Hebe an den Umsätzen der alten Karte alle [Zuordnungen](bank-aufheben.md), [Verrechnungen](bank-aufheben.md#gegenläufige-umsätze-verrechnen) und [Ausbuchungen](bank-skonto.md#rest-ausbuchen-skonto-und-forderungsausfall) auf.
2. Bucht sie auf die Kreditkartenabrechnung (SKR03 1730, SKR04 3610), stelle das **Sachkonto** unter [Name und Zweck](bank-konto-einstellungen.md#name-und-zweck) auf **Verrechnungskonto**, damit die neue Karte die Kreditkartenabrechnung nehmen kann.

    Hatte die alte schon einen zugeordneten Umsatz, auch einen aufgehobenen, oder einen Anfangsbestand, ist das Feld gesperrt; die neue Karte bekommt dann ein Verrechnungskonto.
3. [Schließe die alte Karte aus](bank-konto-entfernen.md#fremdes-konto-ausschließen). Ihr Verrechnungskonto behält sie; davon gibt es neun, gemeinsam mit den Zahlungsdienstleistern.
4. Lege die Karte neu an und gib einen Anfangsbestand wieder an. Hatte die alte eine IBAN, lässt du sie bei der neuen weg: Dieselbe IBAN nimmt Haben kein zweites Mal an.
5. Importiere die Dateien mit der richtigen Zuordnung, die älteste zuerst. Umsätze von Hand trägst du dazwischen wieder ein, jeden vor der nächsten späteren Datei: Danach nimmt Haben ihn nicht mehr an ([Quellenwechsel](bank-von-hand.md#quellenwechsel)), und ein Import lässt sich nicht zurücknehmen.
6. Ordne die Umsätze neu zu.

Lässt sich die alte Karte nicht ausschließen, etwa wegen eines festgeschriebenen Kontoauszugs oder eines stornierten Umsatzes von Hand, geht dieser Weg nicht.

Ein **Bankkonto** lässt sich so nicht ersetzen, weil es seine IBAN braucht. Dort bleiben die falschen Umsätze offen in der Liste. Ordne sie nicht zu, verrechne sie nicht und hebe vorhandene Zuordnungen auf: Ohne Zuordnung bucht Haben nichts, ein aus den Umsätzen berechneter Kontostand stimmt aber nicht. Prüfe deshalb die Vorschau vor dem ersten Import besonders genau.
