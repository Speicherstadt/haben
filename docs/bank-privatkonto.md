---
title: "Privatkonto in Haben: Entnahme und Einlage"
description: >-
  Geschäftsvorfälle auf einem privaten Konto buchen: gegen Privatentnahme und Einlage, Ausnahmen und Umsätze ohne
  Buchungsart.
---

# Privates Konto

Ein Konto mit dem Zweck **privat** behandelt Haben anders als ein Geschäftskonto. Den Zweck stellst du unter [Name und Zweck](bank-konto-einstellungen.md#name-und-zweck) ein.

## Was der Abgleich nicht anbietet

Auf einem Privatkonto bietet der Abgleich Kontoführung und Bankgebühren, Zinserträge, Privat, Spende, Geldtransit und Überzahlung nicht an.

Gebühren und Zinsen eines privaten Kontos sind privat: kein Betriebsaufwand (§ 12 Nr. 1 EStG) und keine Betriebseinnahme (§ 20 EStG); „Privat“ und „Spende“ buchten privat gegen privat, Geldtransit wäre Entnahme gegen Entnahme, und auf ein privates Konto zahlt kein Kunde.

Die Auszahlung eines Zahlungsdienstleisters bucht Haben auch auf einem Privatkonto, als Privatentnahme gegen den Geldtransit ([Zahlungsdienstleister](bank-zahlungsdienstleister.md#auszahlungen)).

Das Konto eines Zahlungsdienstleisters ist entweder Zahlungsdienstleister oder Privatkonto. Auf dem privaten buchst du auch Gebühren zu betrieblichen Zahlungen ([Privat genutztes Konto](bank-zahlungsdienstleister.md#privat-genutztes-konto)).

<a id="privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage"></a>

## Geschäftsvorfälle gegen Entnahme und Einlage

Geschäftsvorfälle darfst du auf einem Konto mit dem Zweck **privat** buchen. An der Stelle der Bank steht dann:

- ein Eingang als Privatentnahme (SKR03 1800, SKR04 2100, § 4 Abs. 1 Satz 2 EStG),
- ein Ausgang als Privateinlage (SKR03 1890, SKR04 2180, § 4 Abs. 1 Satz 8 EStG),
- in GmbH und UG in beiden Richtungen das Gesellschafter-Verrechnungskonto (SKR03 0730, SKR04 3510), weil § 4 EStG die Buchung dort nicht trägt.

Das gilt für jede Buchungsart, von Voranmeldung und Steuerzahlungen des Betriebs über Rechnung, Beleg und Kategorie bis zu Lohn und Darlehen.

Der Vorgang selbst bleibt richtig gebucht, nur das Geld kam nicht über das Geschäftskonto. In der GbR wählst du dazu den [Gesellschafter](gbr-kapitalkonten.md#gesellschafter-wählen).

Ausgenommen sind die Arten, die der Abgleich auf einem privaten Konto nicht anbietet ([Name und Zweck](bank-konto-einstellungen.md#name-und-zweck)), und die Steuern des Inhabers ([Steuerzahlungen](bank-steuern-darlehen.md)).

Ältere Zuordnungen auf einem privaten Konto bucht Haben nicht um; wer eine umgestellt haben will, hebt sie auf und ordnet neu zu.

<a id="privates-konto-umsätze-ohne-buchungsart"></a>

## Umsätze ohne Buchungsart

Für manche Umsätze auf einem privaten Konto gibt es keine Buchungsart, etwa für eine private Einkommensteuer-Erstattung. Einen solchen Umsatz kennzeichnest du rechts mit **Privat, kein Betriebsvorgang**.

Gebucht wird nichts, die EÜR bleibt unberührt. Der Umsatz zählt nicht mehr als offener Posten, steht in der Liste nur unter **Alle** mit dem Status „Privat“, und die [Vorprüfung der Voranmeldung](umsatzsteuer.md#vorprüfung) mahnt ihn nicht an. **Kennzeichnung aufheben** macht ihn wieder offen.

Kennzeichnen lässt sich nur ein ganz offener Umsatz. Zuordnen, Direkt buchen, Aufteilen und Verrechnen gehen erst nach dem Aufheben.

Die Kennzeichnung wirkt nur, solange das Konto privat ist: Änderst du den Zweck, zählt der Umsatz wieder als offen.
