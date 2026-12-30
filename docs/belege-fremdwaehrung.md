---
title: "Belege in Fremdwährung: Kurs und Umrechnung"
description: >-
  Rechnungen in US-Dollar oder Pfund buchen: BMF-Umrechnungskurs, wartende Belege, gestatteter Tageskurs, eigener
  Kurs und Grenzen.
---

# Fremdwährung

Rechnungen in US-Dollar, Pfund oder einer anderen Währung (Software-Abos, Hosting, Werbung) buchst du so:

1. Unter **Steuer und Währung** bei **Währung** den Code eintragen, z. B. `USD`. Bei E-Rechnungen und der KI-Auslesung steht er schon da.
2. Die Beträge so eintragen, wie sie auf dem Beleg stehen, also in der Fremdwährung.
3. **Kurs: 1 EUR = …** leer lassen.
    - Für die Umsatzsteuer gilt der Umsatzsteuer-Umrechnungskurs, den das Bundesministerium der Finanzen (BMF) für jeden Monat veröffentlicht (§ 16 Abs. 6 UStG).
    - Haben nimmt den Kurs für den Monat, in dem die Leistung ausgeführt wurde (das Datum bei **Leistung bis**, sonst bei **Leistung von**) aus den [abgerufenen Kursen](einrichtung-vorgaben.md#fremdwährung).
    - Haben zeigt ihn mit Herkunft an, z. B. „1 EUR = 1,0812 USD (USt-Umrechnungskurs 09/2026)“.

Ohne Leistungszeitraum und bei einer Leistung nach dem Belegdatum gilt der Monat des Belegdatums. Beim innergemeinschaftlichen Erwerb gilt der Monat, in dem die Erwerbsteuer entsteht: der des Belegdatums, bei einer späten Rechnung der Monat nach der Lieferung (Art. 91 Abs. 2 MwStSystRL).

Beispiel: 100,00 USD netto zu 19 % bei 1 EUR = 1,0812 USD ergibt 92,49 € netto und 17,57 € Vorsteuer (19,00 USD / 1,0812).

> [!NOTE]
> Das BMF veröffentlicht die Kurse eines Monats [regelmäßig am ersten Werktag des Folgemonats](https://www.bundesfinanzministerium.de/Datenportal/Daten/offene-daten/steuern-zoelle/umsatzsteuer-umrechnungskurse/umsatzsteuer-umrechnungskurse.html). Ein vorläufig von Hand eingetragener Tabellenkurs rechnet wartende Belege um, bucht sie aber nicht. Erst ein abgerufener oder hochgeladener BMF-Kurs löst die automatische Buchung aus. Einen gebuchten Beleg ändert ein später abgerufener oder geänderter Kurs nicht.

## Wenn der Kurs noch fehlt

- **Kurs fehlt noch:** Buchst du den Beleg, prüft Haben alles andere und setzt ihn auf **Wartend** (blauer Punkt, darunter „Kurs 11/26“).
    - Das gilt für jeden Monat, dessen Kurs fehlt, auch für einen länger zurückliegenden; Haben setzt nie einen Ersatzkurs.
    - Mit dem Kurs bucht Haben den Beleg so, wie du ihn freigegeben hast, mit dem Datum, das er auch sonst bekäme, und mit dir als Akteur.
    - Fehlt bei eingeschalteten [Sphären](buchhaltung-sphaeren.md) eine KOST1 mit Sphäre, wartet er nicht, sondern nennt gleich die Position.
- **Bis dahin ist er nicht festgeschrieben:** Jede Änderung am Beleg nimmt die Freigabe zurück, auch ein neues Auslesen mit der KI, und er ist wieder „Zu prüfen“.
    - Lehnt das Buchen mit dem Kurs ab, etwa weil sich die Firmendaten geändert haben oder die Kasse leer wäre, bleibt er umgerechnet, aber ungebucht „Zu prüfen“.
    - Der Beleg zeigt den Grund und die verfallene Freigabe, bis er erneut gebucht oder freigegeben wird.
- **Kurs überfällig:** Fehlt der Kurs mehr als sieben Tage nach Monatsende, warnt der Beleg mit Währung und Monat. **Einstellungen › Fremdwährung** zeigt dazu die Zahl der Belege.
    - Die sieben Tage sind eine Warnschwelle von Haben, keine gesetzliche Frist; gebucht wird deshalb nicht anders. Rufe die Kurse ab oder lade die CSV-Datei des BMF hoch.
- **Voranmeldung:** Ein wartender Beleg fehlt in den Zahlen, bis er gebucht ist. Entwurf und Prüfung bleiben möglich.
    - Für **Senden** bereitet Haben Zahlen und Wartendprüfung aus demselben Datenstand vor. Wartet darin ein Beleg, den Haben in diesem Zeitraum buchen würde, lehnt Haben das Senden ab.
    - Brauchst du die Voranmeldung, bevor das BMF den Kurs bekanntgibt, trag am Beleg den Kurs ein und buche ihn selbst; das nimmt die Freigabe zurück.
    - Spätere Freigaben oder Buchungen ändern die vorbereitete oder gesendete Anmeldung nicht; gegebenenfalls gibst du eine berichtigte Anmeldung ab.
- **Gestatteter Tageskurs** ([§ 16 Abs. 6 Satz 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__16.html)): Der Monatskurs des BMF gilt für dich nicht, also wartet kein Beleg. Trag den Kurs des Tages selbst ein.
    - Ein wartender Beleg geht zurück auf „Zu prüfen“, sobald Haben den BMF-Kurs übernimmt oder du den Beleg änderst.

??? info "Beispiel: Kurs und Voranmeldung bei § 13b aus dem Drittland"

    Beispiel: Beratung aus dem Drittland vom 07. bis 19.10., Rechnung vom 05.11.: Kurs für 10/2026; die Steuer nach § 13b steht trotzdem in der Voranmeldung für November, weil sie mit der Rechnung entsteht ([§ 13b Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)).

### Eigener Kurs

Einen eigenen Kurs trägst du ein,

- wenn das Finanzamt dir den Tageskurs gestattet hat: Einstellung **Tageskurs** unter **Einstellungen › Fremdwährung**, dann mit **Kursdatum**; ohne Kursdatum nimmt Haben dasselbe Datum wie für den USt-Kurs;
- oder wenn du einen Kurs aus der Bankabrechnung nehmen willst.

Ein eigener Kurs bleibt; ein übernommener USt-Kurs wechselt mit, wenn sich der Monat des Kurses ändert (Belegdatum, Leistungszeitraum oder innergemeinschaftlicher Erwerb). Jede Änderung steht im Audit-Log des Belegs.

### Umrechnung

- **Je Zeile:** Haben rechnet jede Zeile durch den Kurs in Euro um und rundet kaufmännisch auf den Cent. Unter **Gesamt** steht der Betrag in Euro, die Euro-Beträge je Steuersatz zeigt die Vorschau unter **Steuer und Währung**.
- **Gebucht wird in Euro:** Gebucht, in die Voranmeldung übernommen und im Bankabgleich zugeordnet wird nur der Euro-Betrag. Währung, Kurs und Originalbeträge bleiben am Beleg gespeichert und stehen im Jahresexport in `belege.csv`.
- **§ 13b:** Auf der Rechnung steht keine Steuer. Haben rechnet dann das Netto in Euro um und berechnet die Steuer aus diesem Euro-Betrag.
- **Andere Belastung der Bank:** Belastet die Bank einen anderen Euro-Betrag als den umgerechneten, gleichst du die Differenz im Bankabgleich als [Kursdifferenz](bank-skonto.md#kursdifferenz-bei-fremdwährung) aus.

## Grenzen

Weitere Grenzen für § 13b und Bezahlung stehen unter [Belege aus dem Ausland](belege-ausland.md#grenzen).

- **Kurs bei Fremdwährung:** Wird vor der Leistung gezahlt, nennt § 16 Abs. 6 UStG den Monat der Zahlung; Haben kennt die Zahlung nicht und nimmt den Monat der Leistung, liegt sie nach dem Belegdatum, den Belegmonat. Beim Erwerb nimmt Haben den Monat, in dem die Erwerbsteuer entsteht.
