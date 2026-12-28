---
title: "Abweichende IBAN auf der Rechnung prüfen"
description: >-
  Schutz vor getauschter Bankverbindung: Haben vergleicht die IBAN aus E-Rechnung, PDF oder Foto mit dem Kontakt. So
  entscheidest du.
---

# Abweichende IBAN

Haben vergleicht gelesene IBANs mit der Bankverbindung im Kontakt. So prüfst und entscheidest du.

## Abweichende IBAN in der E-Rechnung

> [!WARNING]
> Eine geänderte Bankverbindung in einer Rechnung ist ein bekanntes Muster für Betrug: Jemand fängt die Rechnung ab und tauscht die IBAN aus.

Haben gleicht deshalb die IBAN einer E-Rechnung (ZUGFeRD oder XRechnung) mit allen aktiven [Bankverbindungen](kontakte.md#bankverbindungen) des Lieferanten ab, sobald der Kontakt am Beleg hängt. Das gilt für die SEPA-Datei und den GiroCode.

- **Bekannt:** Führt der Kontakt die IBAN, nennt die Belegseite die Bankverbindung mit ihrer Bezeichnung. Zu prüfen gibt es nichts. Die Überweisung geht dorthin, außer du hast dich an diesem Beleg schon für eine andere entschieden.
- **Abweichend:** Oben auf der Belegseite steht **Bankverbindung prüfen** mit der IBAN der E-Rechnung und allen bekannten des Kontakts.
    - Prüfe die Bankverbindung über einen bekannten Weg beim Lieferanten, nicht über Telefonnummer oder E-Mail aus dieser Rechnung.
    - Nach dem Buchen entscheidest du (ein offener Beleg lässt sich noch löschen, deshalb erst dann): **IBAN des Kontakts behalten** oder **IBAN der E-Rechnung nur für diesen Beleg**.
    - Der Kontakt bleibt in beiden Fällen unverändert. Die Belegseite zeigt danach, welche IBAN gilt, wer entschieden hat und wann. Eine spätere Entscheidung ersetzt die frühere.
- **Im Kontakt speichern** geht auch vor dem Buchen: Die IBAN kommt als weitere oder als bevorzugte Bankverbindung in den Kontakt, dazu, wenn du magst, Bezeichnung, Kontoinhaber und BIC.
    - Danach ist sie bekannt, und der Beleg ist nicht mehr gesperrt.
- **Ohne Entscheidung** ist der Beleg unter **Überweisungen** nicht auswählbar; die Zeile führt mit **Zum Beleg** dorthin. Danach geht die Überweisung an die gewählte IBAN, und die Zeile nennt die Entscheidung.
- **Neu entscheiden:** Die Entscheidung gilt nur für genau dieses Paar aus bevorzugter und Rechnungs-IBAN.
    - Ändert sich die bevorzugte im Kontakt (oder steht ein anderer Kontakt am Beleg), ist neu zu entscheiden, ebenso an einer [Neuerfassung](belege-stornieren.md).
- **Behalten heißt behalten:** Hast du die IBAN des Kontakts behalten, geht dieser Beleg auch dann nicht an die IBAN der E-Rechnung, wenn sie später als weitere in den Kontakt kommt; erst als bevorzugte gilt sie auch hier.
    - Umstellen kannst du ihn mit [**Andere Bankverbindung**](#andere-bankverbindung-für-einen-beleg).
- **Deaktiviert:** An eine IBAN, die im Kontakt deaktiviert ist, überweist Haben nicht, auch wenn du sie früher für diesen Beleg bestätigt hast. Soll sie wieder gelten, nimm **Im Kontakt speichern**.
- **Neu:** Hat der Kontakt keine IBAN oder hängt keiner am Beleg, steht oben auf der Belegseite **IBAN aus der E-Rechnung, noch nicht bestätigt**.
    - Sie gilt erst, wenn du sie nach dem Buchen mit **Nur für diesen Beleg übernehmen** bestätigst oder mit **Im Kontakt speichern** in den Kontakt nimmst; bis dahin ist der Beleg gesperrt wie bei einer Abweichung.

Jede Entscheidung steht im Änderungsprotokoll. Entscheiden und speichern kann nur der Inhaber; die [Steuerberatung](steuerberatung.md) sieht den Hinweis.

### Andere Bankverbindung für einen Beleg

Führt der Lieferant mehrere, wählst du am gebuchten Beleg unter [**Zum Überweisen**](belege-ueberweisen.md#überweisen-per-girocode) mit **Andere Bankverbindung**, wohin dieser eine geht.

- **Gilt für** GiroCode und SEPA-Datei und steht im Änderungsprotokoll; bevorzugt bleibt am Kontakt dieselbe.
- **Gewählte entfällt:** Entfernst oder deaktivierst du die gewählte im Kontakt, geht die Überweisung an die bevorzugte; **Zum Überweisen** am Beleg und die Zeile unter **Überweisungen** weisen darauf hin.
    - Nennt die E-Rechnung dann eine andere bekannte IBAN des Kontakts, geht die Überweisung an diese.
    - Nennt die E-Rechnung eine unbekannte IBAN, ist dann neu zu entscheiden.

## Abweichende IBAN auf PDF oder Foto

Nennt der [GiroCode auf dem Beleg](belege-e-rechnung.md#girocode-auf-dem-beleg) oder die [KI-Auslesung](belege-ki.md) eine IBAN, die keine aktive [Bankverbindung](kontakte.md#bankverbindungen) des Lieferanten ist, zeigt die Belegseite vor und nach dem Buchen **Bankverbindung prüfen**.

- **Gegenüberstellung:** die abweichende IBAN neben den bekannten.
- **KI und GiroCode weichen beide ab:** Der Hinweis zeigt die IBAN der KI, wenn vorhanden mit der Fundstelle auf dem Beleg. Die andere steht unter **Vorschlag aus dem GiroCode**.
- **Neuerfassung:** Nach [**Neu erfassen**](belege-stornieren.md) steht der Hinweis auch am neuen Beleg.
- **Nur ein Hinweis:** Die KI kann sich verlesen, ein GiroCode kann ausgetauscht sein. Vergleiche die IBAN zuerst mit dem Beleg.
    - Steht sie wirklich so da, frag vor einer Überweisung beim Lieferanten über einen bekannten Weg nach, nicht über Telefonnummer oder E-Mail aus diesem Beleg.
    - Verglichen wird mit den heutigen IBANs im Kontakt, auch an schon bezahlten Belegen und an Gutschriften.
- **Erst speichern:** Hast du den Kontakt gerade erst gewählt, drück vor dem Buchen **Speichern**. **Buchen und weiter** springt sonst zum nächsten offenen Beleg, ohne den Hinweis zu zeigen.
- **Keine Wirkung auf die Zahlung:** Zu entscheiden gibt es nichts, der Beleg bleibt unter **Überweisungen** auswählbar. SEPA-Datei und GiroCode gehen an die bevorzugte oder am Beleg gewählte IBAN des Kontakts, und im Bankabgleich zählt die gelesene IBAN nicht.
- **Kein Hinweis** erscheint ohne Kontakt am gespeicherten Beleg oder bei einem Kontakt ohne aktive IBAN. Haben vergleicht nur gelesene IBANs mit gültiger Prüfziffer.

Der aufgedruckte GiroCode bestimmt auch nicht den Betrag oder den Verwendungszweck der Überweisung. Dafür gelten die [Angaben der SEPA-Datei](belege-ueberweisen.md#überweisen-sepa-datei).
