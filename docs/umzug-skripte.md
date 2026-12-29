---
title: "Skripte im Browser für den Umzug"
description: >-
  Daten aus Lexware Office, sevDesk und FastBill, die die Schnittstelle nicht hergibt, mit einem Skript im
  Browser holen, und ob du das darfst.
---

# Skripte im Browser

Wo die Schnittstelle Daten nicht hergibt, holt ein Skript aus deiner Haben-Instanz sie in deinem angemeldeten Browser: die Sicherung aus [Lexware Office](lexoffice-sicherung.md#sicherung-aus-der-web-oberfläche) und [sevDesk](sevdesk-ohne-api.md#sicherung-aus-der-web-oberfläche) sowie [Belege](fastbill.md#belege-die-fastbill-nur-im-browser-herausgibt) und [Buchungsstapel](fastbill.md#buchungsstapel-per-skript) aus FastBill.

Du kopierst es in Haben mit **Skript kopieren**, fügst es in der Konsole der Entwicklerwerkzeuge (F12) ein und lädst die heruntergeladenen Dateien in Haben hoch. Es schickt nichts an Haben und ändert beim Anbieter nichts, außer dem [Auftrag für den DATEV-Export bei sevDesk](sevdesk-ohne-api.md#sicherung-aus-der-web-oberfläche).

> [!WARNING]
> Füge in die Konsole nur dieses Skript aus deiner eigenen Haben-Instanz ein, nie Code, den dir jemand schickt. Kein Support fragt dich danach.

## Darf ich das?

Wir halten das für zulässig, können es aber nicht zusichern; das ist keine Rechtsberatung. Das Skript ist dafür gedacht, deine eigenen Daten zum Umzug mitzunehmen, nicht für den laufenden Betrieb.

Du holst sie mit deiner eigenen Anmeldung, das Skript umgeht keinen Schutz und ändert nichts an deinen Daten. Dafür sprechen:

- **EU Data Act** ([Verordnung (EU) 2023/2854](https://eur-lex.europa.eu/eli/reg/2023/2854/oj), Art. 23 ff., seit 12. September 2025): Anbieter von Cloud- und Software-Diensten dürfen den Wechsel zu einem anderen Dienst und die Mitnahme deiner Daten nicht behindern.
- **Datenübertragbarkeit** ([Art. 20 DSGVO](https://eur-lex.europa.eu/eli/reg/2016/679/oj)), soweit die Daten dich als Person betreffen, etwa als Einzelunternehmer.
- **Aufbewahrungspflicht** ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)): Du musst Rechnungen, Belege und Buchungen zehn Jahre vorlegen können, auch nach der Kündigung.

Lies trotzdem die AGB deines Anbieters; sie gelten zwischen dir und ihm. Haben gehört nicht zu den Anbietern, aus denen es Daten übernimmt, und wird von ihnen weder unterstützt noch geprüft; ihre Namen sind Marken ihrer Inhaber.
