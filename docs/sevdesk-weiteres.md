---
title: "sevDesk: Tags, Dateien, Textvorlagen und E-Mails"
description: >-
  Was aus sevDesk ins Archiv kommt: Tags, Notizen, Dateiablage, Zeiten und versendete E-Mails, und wie du
  Kopf- und Fußtexte übernimmst.
---

# Tags, Dateien und Texte

## Tags, Kontaktfelder und Verlauf

Tags, eigene Kontaktfelder und der Verlauf (Notizen und Einträge von sevDesk) kommen ins Archiv und in den Jahresexport (`sevdesk/kontaktfelder.csv`, `sevdesk/verlauf.csv`, Spalte „Tags“ in `belege.csv` und `auftraege.csv`), ohne Wirkung auf Buchung und Steuer.

Die Tags deiner Kontakte übernimmt Haben zusätzlich als [Tags am Kontakt](kontakte.md#tags). Tags an Belegen und Aufträgen bleiben im Archiv, ebenso die an Ansprechpartnern, die in Haben keine eigenen Kontakte sind.

Notizen an deinen Kontakten übernimmt Haben zusätzlich als [Notizen am Kontakt](kontakte-notizen.md#notizen), mit der Zeit aus sevDesk und dem Vermerk „aus sevDesk“.

Notizen an Belegen und Aufträgen, die Einträge von sevDesk selbst und Notizen an Personen, die in Haben keine eigenen Kontakte sind, bleiben im Archiv.

- **Weiterer Abruf der Notizen:** Er bringt neue Notizen, keine doppelt und keine, die du in Haben gelöscht hast. Änderst du eine Notiz später in sevDesk, folgt Haben dem neuen Text, solange du sie in Haben nicht selbst geändert hast.
- **Weiterer Abruf der Tags:** Er ergänzt neue Zuordnungen aus sevDesk, bei einem umbenannten Tag am neuen Namen. Was du in Haben entfernt, zusammengeführt oder gelöscht hast, holt er nicht zurück.

    Trägt in sevDesk ein weiterer Kontakt einen Tag, den es in Haben so nicht mehr gibt, steht er unter den offenen Punkten. Von Hand vergebene Tags bleiben.
- **Nach einem [Umzug in eine neue Instanz](einrichtung-echtbetrieb.md)** bringt ein weiterer Abruf entfernte und umbenannte Tags und gelöschte Notizen wieder.
- **Andere Namen der Tags:** Ein Tag hat in Haben kein Komma und höchstens 40 Zeichen.

    Aus „Messe, Köln“ wird „Messe Köln“, ein längerer Name wird gekürzt. Der Abruf nennt solche Tags als Hinweis unter den offenen Punkten, übernommen sind sie trotzdem.
- **Umzug schon fertig:** Hast du mit Version 0.17 oder neuer abgerufen, liegen Tags und Notizen im Archiv.

    Haben ordnet sie nach dem Update beim Start von selbst zu, auch wenn es das Konto in sevDesk nicht mehr gibt. Aus einem älteren Abruf fehlen sie. Hole sie mit **Erneut abrufen**, solange das Konto besteht.

## Dateiablage, Zeiten und Textvorlagen

**Dateiablage:** Dateien an Kontakten und ohne Bezug legt Haben als „Sonstiges“ ins Archiv, im Jahr des Hochladens, mit Ordner und Kontakt in der Notiz.

Das PDF einer Rechnung, Gutschrift oder eines Auftrags, das sevDesk im Ordner des Kontakts ablegt, kommt nicht noch einmal, wenn Haben den Beleg oder Auftrag schon mit Datei übernommen hat. Ein erneuter Abruf holt nur neue Dateien.

**Zeiten** und **Textvorlagen** stehen im Archiv und im Jahresexport (`sevdesk/zeiten.csv` je Jahr, `sevdesk/textvorlagen.csv` in jedem Jahr). Offene Zeiten werden keine Leistungen in Haben.

Fehlt einem Beleg die Datei, gilt der [Dateistand](umzug-abruf.md#dateistand); als „ohne Datei“ bestätigst du nur, was du in sevDesk geprüft hast. sevDesk führt je Beleg eine Datei: Weitere, die du dort hinzufügst, hängt es als Seiten an, und Haben übernimmt die ganze Datei.

## Kopf- und Fußtexte übernehmen

Nach dem Abruf oder der Übernahme einer [Sicherung aus der Web-Oberfläche](sevdesk-ohne-api.md#sicherung-aus-der-web-oberfläche) zeigt der Schritt darunter **Kopf- und Fußtexte übernehmen**: jede Vorlage für Belege mit Art, Belegart, Text ohne HTML und der Angabe, ob sie in sevDesk Vorgabe war.

Hake an, was du brauchst, und klicke **Als Textbausteine übernehmen**; die Texte stehen danach unter [Textbausteine](rechnungen-texte.md#textbausteine).

- **Kein Standard:** Haben macht keinen Text von selbst zum [Standard einer Belegart](rechnungen-texte.md#standard-je-belegart), auch keine Vorgabe aus sevDesk.
- **Platzhalter** wie `[%KONTAKTPERSON%]` bleiben als Text stehen, und die Vorschau nennt sie. Ersetze sie im Textbaustein durch [Platzhalter von Haben](rechnungen-platzhalter.md#platzhalter) oder festen Text.
- **Von Hand:** Texte über 2000 Zeichen, Bezeichnungen über 200 Zeichen und Vorlagen ohne Bezeichnung übernimmt Haben nicht. Vorlagen ohne Text stehen als **Nicht nötig** in der Liste.
- **Nur im Archiv** bleiben Vorlagen für E-Mails und Signaturen.
- **Weitere Übernahme:** Übernommene Texte legt Haben nicht noch einmal an und lässt sie so, wie du sie geändert hast. Ein gelöschter Textbaustein steht wieder zur Auswahl.

Fehlt die Liste, hat sevDesk keine Vorlagen für Belege, oder sie fehlen im Archiv, weil ihr Abruf fehlgeschlagen ist oder aus einer Version stammt, die sie noch nicht geholt hat.

Dann hilft **Erneut abrufen** oder neu sichern, solange das Konto in sevDesk besteht.

## Versendete E-Mails

Was du aus sevDesk zu Rechnungen und Aufträgen verschickt hast, steht als Nachweis des Versands im Archiv und im Jahresexport (`sevdesk/emails.csv`): Zeitpunkt, Absender, Empfänger, Betreff, Text, Nummer der Rechnung oder des Auftrags, Namen und Prüfsummen weiterer Anhänge.

Dass das PDF der Rechnung oder des Auftrags mitging, sagt sevDesk nicht. Kopien an weitere Empfänger (Cc, Bcc) nennt sevDesk nicht. Am Versandstatus und an den Buchungen ändert das nichts.

Wie den Verlauf kannst du die E-Mails in Haben nicht einzeln löschen.
