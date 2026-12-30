---
title: "Übersicht, Darstellung und App-Installation"
description: >-
  Was auf der Übersicht steht und wie du sie anpasst, Modus und Farbe wählen, Haben als App installieren und
  die Steuerberatung einladen.
---

# Übersicht, Darstellung und App

## Die Übersicht

**Zu erledigen** steht oben auf der Übersicht und zeigt die Aufgaben nach Dringlichkeit, Fristen der nächsten zwei Wochen zuerst. Sind es mehr als sechs, stehen die fünf dringendsten da, die übrigen hinter **n weitere**, ab 21 Aufgaben unter **Alle n Aufgaben** in einem eigenen Fenster.

Überfälliges ist als „Überfällig seit … Tagen“ markiert; mehrere überfällige [Fristen](fristen.md) stehen als eine Aufgabe mit Link auf **Fristen**. Eine Freigabe zum [Kontoabruf](bank-verbinden.md#zustimmung), die in den nächsten 30 Tagen abläuft, steht als eigene Aufgabe da. Die Kennzahlen darunter erscheinen, sobald es Rechnungen, offene Posten, eine Zahllast oder einen Kontostand gibt.

Ab Oktober steht dort auch, welche offenen Rechnungen [voraussichtlich zum Jahresende verjähren](rechnungen-mahnen.md#verjährung-zum-jahresende).

Offene [Belege](belege.md) unter **Zu prüfen** stehen dort als „n Belege zu prüfen“ mit „Noch nicht gebucht“ und führen direkt zur Belegliste mit diesem Filter; gibt es keinen, fehlt der Eintrag.

Wird für einen [Dauerbeleg](belege-dauerbelege.md) ein anderer Betrag abgebucht, steht hier „Dauerbeleg Software: 59,00 € statt 49,00 €“ und führt zu diesem [Umsatz](bank-dauerbelege.md#anders-abgebucht-als-im-dauerbeleg). Mehrere solche Abbuchungen stehen als eine Aufgabe „n Abbuchungen anders als im Dauerbeleg“, die zur ältesten führt.

Läuft an einem Eingangsbeleg das Skonto bald ab oder ist er bald fällig oder überfällig, steht das als Aufgabe da ([Erinnerung an Skonto und Fälligkeit](belege-ueberweisen.md#erinnerung-an-skonto-und-fälligkeit)).

Mit **Anpassen** oben auf der Seite ordnest du Kennzahlen, Letzte Voranmeldungen und Letzte Rechnungen mit den Pfeilen und blendest aus, was du nicht brauchst. Die Wahl hängt an deinem Zugang: Sie gilt auf allen deinen Geräten und ändert nichts bei weiteren Inhabern.

**Zu erledigen** bleibt immer oben, damit keine Frist verschwindet. **Zurücksetzen** und dann **Speichern** stellt alles wieder her. Bringt ein Update eine neue Karte mit, erscheint sie von selbst.

Voranmeldungen für Zeiträume vor dem [eingestellten Beginn](fristen.md#beginn-nach-einem-umzug), ohne Angabe vor deinem ersten Buchungsmonat, zeigt die Übersicht nicht als fällig.

War dein Unternehmen damals schon tätig, bleiben sie trotzdem beim Finanzamt abzugeben, wenn das niemand getan hat (§ 18 Abs. 1 UStG).

## Zugang für die Steuerberatung

Deine Steuerberatung bekommt auf Wunsch einen eigenen Zugang, der nur lesen kann; die Einladung erzeugst du unter **Einstellungen › Sicherheit › Zugänge**, siehe [Zugang für die Steuerberatung](steuerberatung.md). Ebenso lädst du Mitarbeiter ein, die nur [Angebote und Rechnungsentwürfe](steuerberatung.md#angebote-und-rechnungen) bearbeiten.

## Einstellungen und Darstellung

Die **Einstellungen** (unten links in der Navigation) sind in Bereiche geteilt: Die häufigen wie **Firma**, **Rechnungen**, **ELSTER**, **E-Mail**, **Bank** und **Sicherheit** stehen oben, Seltenes unter **Erweitert**.

Links aus der App, etwa „Zertifikat hochladen“ in der Übersicht, führen direkt in den passenden Bereich. Jede Änderung an Firmendaten und Einstellungen steht im Änderungsprotokoll.

Unter **Darstellung** unten links wählst du den Modus **System**, Hell oder Dunkel. Gibt der Betreiber keine feste Farbe vor, kannst du auch zwischen Wald, Ozean, Pflaume und Graphit wählen.

Die Wahl gilt für diesen Browser. Ein Link mit `?modus=`, etwa aus der Anwendung deines Betreibers, kann den Modus mitbringen und ändert dann diese Wahl. Rechnungen und PDFs bleiben in jeder Farbe gleich.

Darunter steht die **Version** von Haben, die auf dem Server läuft, verlinkt mit den Versionshinweisen auf GitHub. Nach einem Update siehst du dort, ob der neue Stand angekommen ist.

## Als App installieren

Haben lässt sich auf Handy und Rechner wie eine App installieren (Progressive Web App). Es öffnet sich dann in einem eigenen Fenster ohne Adressleiste und hat ein Symbol auf dem Startbildschirm bzw. im Startmenü.

| Gerät | So geht es |
| --- | --- |
| Rechner mit Chrome, Edge oder Brave | Haben öffnen, in der Adressleiste auf das Symbol **Installieren** klicken oder im Menü „App installieren“ wählen |
| Android | Haben in Chrome öffnen, im Menü **App installieren** bzw. „Zum Startbildschirm hinzufügen“ |
| Mac mit Safari (ab macOS 14) | Haben in Safari öffnen, **Ablage › Zum Dock hinzufügen**; Haben liegt dann als eigenes Programm im Dock |
| iPhone und iPad | Haben in Safari öffnen, **Teilen › Zum Home-Bildschirm** |

- **Kurzbefehle:** Die installierte App bringt **Beleg hochladen** und **Neue Rechnung** mit: am Handy lange auf das Symbol drücken, am Rechner mit der rechten Maustaste.
- **Teilen:** Unter Android steht Haben außerdem im **Teilen-Menü**: Ein PDF oder Foto aus einer anderen App teilst du direkt als Beleg ([Belege](belege.md)).

    Safari auf iPhone und iPad bietet das Teilen an Web-Apps nicht an; dort lädst du Belege in Haben hoch oder nimmst sie mit der Kamera auf. Aus Haben hinaus teilst du [Rechnungen und Angebote](rechnungen-liste.md#teilen).

Die App ist dieselbe Seite wie im Browser und speichert nichts auf dem Gerät zwischen.

Sie braucht also eine Verbindung zu deinem Server, und die Anmeldung mit Passkey gilt auch dort. Installieren lässt sich Haben nur über HTTPS, wie es die [Installation](installation.md) einrichtet.
