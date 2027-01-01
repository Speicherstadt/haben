---
title: "Lohn buchen und Zahlungen vorbereiten"
description: >-
  Wie Haben den Lohn ins Journal bucht, wie du Lohn, Steuer und Beiträge im Bankabgleich zuordnest und eine
  SEPA-Datei erzeugst.
---

# Buchung und Zahlung

## Buchung

Beim Festschreiben bucht Haben den Aufwand des Monats an die Verbindlichkeiten gegenüber Beschäftigtem, Finanzamt und Minijob-Zentrale, auf den letzten Tag des abgerechneten Monats; ein Storno bucht dieselben Zeilen mit getauschten Seiten am selben Tag. Konten und Buchungssätze stehen unter [Buchungssätze](buchhaltung-buchungssaetze-lohn.md#buchung-der-lohnabrechnung).

Den Sachbezug für den [Dienstwagen](lohn-dienstwagen.md#buchung-und-umsatzsteuer) bucht Haben als eigenen Personalaufwand und zugleich als Erlös mit Umsatzsteuer.

**Bezahlen** ordnest du im [Bankabgleich](bank-direkt-buchen.md) mit **Direkt buchen** zu:

- „Lohn/Gehalt an Mitarbeiter“,
- „Lohnsteuer-Anmeldung (Zahlung oder Erstattung)“,
- „SV-Beiträge an Krankenkasse oder Minijob-Zentrale“.

Die Zuordnung bucht die Verbindlichkeit an Bank. Das geht erst, wenn es eine festgeschriebene Abrechnung gibt; ein Ausgang geht höchstens über den offenen Betrag, ein Eingang höchstens über eine Überzahlung auf dem Konto.

Was offen ist und an den nächsten Zahltagen kommt, zeigt die [Liquiditätsvorschau](liquiditaet.md#liquiditätsvorschau).

**Nebenbuch:** Die Lohnkonten (Aufwand und Verbindlichkeiten) bebucht nur die Lohnabrechnung; eine [manuelle Buchung](buchhaltung-manuell.md) darauf lehnt Haben ab. Die Konten für den Sachbezug bleiben frei bebuchbar.

Ausnahme ist die Eröffnung: Offene Lohnverbindlichkeiten aus der bisherigen Buchhaltung, etwa die Lohnsteuer für Dezember, übernimmst du dort und bezahlst sie im neuen Jahr über die Bank.

**Einzelunternehmen:** Die [EÜR](auswertungen-euer.md) zählt den Lohn bei Zahlung, nicht bei der Abrechnung.

- Was du als Lohn, Lohnsteuer oder SV-Beiträge im Bankabgleich zuordnest, zählt am Tag der Zahlung als „Löhne und Gehälter einschließlich Lohnsteuer und Sozialversicherung“, in der Anlage EÜR in der Zeile „Ausgaben für eigenes Personal“.
- Liegt eine Lohnzahlung zwischen 22. Dezember und 10. Januar, weist die Jahreserklärung darauf hin: Regelmäßig wiederkehrende Ausgaben gehören dann in das Jahr, zu dem sie wirtschaftlich gehören (§ 11 Abs. 2 Satz 2 EStG). Haben ordnet sie nicht selbst um.
- Einen Gesellschafter-Geschäftsführer gibt es im Einzelunternehmen nicht; seine Abrechnung lässt sich dort nicht festschreiben.

Nicht gebucht werden die Beiträge zur Berufsgenossenschaft (jährlich nach Bescheid, als Beleg der Kategorie „Beiträge“ oder von der Steuerberatung auf SKR03 4138 bzw. SKR04 6120) und ein Zuschuss zur privaten Krankenversicherung, den Haben nicht abrechnet.

## Zahlungen vorbereiten

Sobald eine Abrechnung festgeschrieben ist, erzeugst du unter **Personal › Lohn** im abgerechneten Monat eine SEPA-Datei (pain.001) für dein Online-Banking: Konto und Ausführungsdatum wählen, Personen ankreuzen, **SEPA-Datei erzeugen**.

Überwiesen wird die Auszahlung an die IBAN aus den Stammdaten, mit dem Verwendungszweck „Lohn“ samt Monat. Hat sich eine IBAN geändert, seit du die Seite geöffnet hast, entsteht keine Datei: Lad die Seite neu und prüf sie.

Haben bucht dabei nichts; die Abbuchung ordnest du wie oben im Bankabgleich zu. Die Datei liegt auch unter [Überweisungen](belege-ueberweisen.md#überweisen-sepa-datei) bei den erzeugten Dateien. Zahlungen ans Finanzamt und an die Minijob-Zentrale stehen nicht darin.

Gegen doppeltes Zahlen steht an der Person **Überweisung erzeugt am …**, auch wenn die damalige Abrechnung inzwischen storniert ist; **Alle ohne Datei auswählen** lässt sie aus. Gesperrt wird sie nicht: Ob die Bank die Datei ausgeführt hat, weiß Haben nicht.

Ist für den Monat auf dem Konto der Lohnverbindlichkeiten weniger offen, als seine Abrechnungen ergeben, etwa weil du ohne Datei bezahlt hast, steht das über der Liste. Ist gar nichts mehr offen, steht dort, dass der Lohn des Monats laut Buchhaltung bereits bezahlt ist.

Haben rechnet dabei die ältesten Monate als zuerst bezahlt. Was von früheren Monaten noch offen ist, zählt deshalb mit und kann den Hinweis verdecken.
