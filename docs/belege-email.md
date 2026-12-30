---
title: "Belege per E-Mail holen (IMAP, Microsoft 365)"
description: >-
  Haben holt Rechnungen aus einem Postfach und legt die Anhänge als Belege ab: IMAP oder Microsoft 365 einrichten,
  Absender freigeben, Mails behandeln.
---

# Belege per E-Mail

Haben holt Rechnungen aus einem Postfach und legt die Anhänge als Belege ab. Am besten nimmst du eine eigene Adresse wie `belege@…` oder einen Ordner mit Filterregel, in den du Rechnungen weiterleitest.

## Postfach eintragen

1. Öffne **Einstellungen › E-Mail › Belege per E-Mail**.
2. Wähle den Zugang: IMAP mit Server, Port, Verschlüsselung, Benutzername und Passwort oder [Microsoft 365](#postfach-in-microsoft-365).
3. Trage den Ordner für Eingangsrechnungen ein.

Ist der [IMAP-Zugang in der Instanz vorgegeben](installation-konfiguration.md#e-mail-zugang-der-instanz), hat er Vorrang vor dem gespeicherten Zugang. Du kannst direkt **Jetzt abrufen** und die Abrufregeln ändern. Den Eingangsordner wählst du selbst, sofern der Betreiber ihn nicht festgelegt hat.

- **Anbieter:** Für Gmail, GMX, web.de, Posteo und mailbox.org sind Server und Port vorbelegt; Gmail, GMX und web.de brauchen ein App-Passwort bzw. freigeschaltetes IMAP.
- **Sicherheit:** Ein hier eingegebenes Passwort speichert Haben verschlüsselt; mit neuem Server, Port, neuer Verschlüsselung oder neuem Benutzernamen gibst du es neu ein. Bei einem vorgegebenen Zugang liest Haben das Passwort aus der Umgebung oder einer Datei. Die Verbindung ist immer verschlüsselt (TLS oder STARTTLS).

## Was mit abgeholten Mails passiert

> [!WARNING]
> Mit **Löschen** sind Mailtext und Original weg. Stehen im Mailtext ergänzende Angaben, etwa abweichende Zahlungskonditionen, musst du die Mail aufbewahren ([BMF-Schreiben vom 28.11.2019](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 121). Wähle für solche Mails **In einen Ordner verschieben**.

Unter **Nach dem Abruf** wählst du:

- **Als gelesen markieren:** die Vorgabe.
- **In einen Ordner verschieben:** Den Zielordner muss es schon geben.
- **Löschen:** Gelöscht wird eine Mail nur, wenn jeder Anhang in Haben liegt, sonst bleibt sie als gelesen im Ordner.
- **[Unverändert lassen](#mails-unverändert-lassen):** Die Mail bleibt ungelesen.

Eine Mail, deren Verarbeitung scheitert, wird als gelesen markiert, außer mit **Unverändert lassen**.

## Welche Mails Haben abholt

- **Abruf:** stündlich, solange **Stündlich abrufen** an ist, oder sofort mit **Jetzt abrufen**, je Lauf höchstens 50 Mails je Ordner.
- **Anhänge:** Haben holt jede ungelesene Mail mit möglichem Beleg. Die Anhänge werden Belege wie beim Hochladen, mit Absender und Betreff als Notiz.
- **Ausgelassen:** Eingebettete Bilder wie Logos lässt es aus, ebenso Signaturen, Termine und Visitenkarten.
- **Übersprungen:** Hat eine Mail einen möglichen Beleg, [meldet Haben auf der Belegseite](#übersprungene-anhänge), was es daraus nicht übernehmen kann:
    - leere Dateien, Dateien über 20 MB und andere als die [erlaubten Formate](belege-hochladen.md#formate-und-doppelte-dateien), etwa Word oder ZIP,
    - die ganze Mail, wenn sie größer als 60 MB ist oder die Verarbeitung scheitert.
    - Ob sich ein PDF öffnen lässt, prüft Haben dabei nicht: Ein beschädigtes kann als Beleg ankommen.
- **Mails ohne möglichen Beleg** bleiben ungelesen und unverändert im Postfach, auch von freigegebenen Absendern.
    - Das sind Mails ohne Anhang oder nur mit eingebetteten Bildern, Office-Dokumenten, Archiven wie ZIP, Kalendereinträgen oder Signaturen.
    - Haben erkennt das am Aufbau der Mail, ohne sie zu laden. Ihre Zahl beim letzten Abruf steht in den Einstellungen unter **Abruf**; sie zählen nicht zu den 50 je Lauf.
    - Jeder andere Anhang gilt als möglicher Beleg, auch einer mit unbekanntem Typ.
- **Freigegebene Absender** (optional): Adressen oder Domains. Mails anderer Absender bleiben ungelesen im Postfach, Haben zählt sie nur.
    - So lässt sich auch ein Hauptpostfach anbinden. Bei Weiterleitungen trägst du im Zweifel beide Adressen ein.
    - Haben prüft nicht, ob ein Absender echt ist (SPF, DKIM): Die Freigabe hält Fremdes fern, schützt aber nicht vor gefälschten Absendern.
- **Ordner für Ausgangsrechnungen** (optional, ein anderer Ordner): PDFs oder E-Rechnungen als XML von Rechnungen, Stornos, Rechnungskorrekturen und Gutschriften (Typ 389) eines Fremdsystems wie eines Shops.
    - Sie werden nie Belege, sondern warten unter **Rechnungen › Zu übernehmen** ([Rechnungen aus einem Fremdsystem](rechnungen-fremdsystem.md#rechnungen-aus-einem-fremdsystem)).

## Übersprungene Anhänge

Konnte Haben einen Anhang oder eine ganze Mail nicht übernehmen, steht sie unter **Belege** in der Karte **Nicht übernommene Anhänge aus E-Mails**, mit Absender, Betreff, Datei und Grund.

1. Sieh in der Mail nach, ob eine Rechnung fehlt. Je nach Einstellung liegt sie noch im Ordner oder schon im Zielordner.
2. Lade die Datei selbst hoch oder lass sie dir neu schicken.
3. Klick auf **Abhaken**. Wer wann abgehakt hat, steht im [Änderungsprotokoll](buchhaltung-unveraenderbar.md#änderungsprotokoll).

Alle abgerufenen Mails stehen im Abrufprotokoll unter **Einstellungen › E-Mail › Abgerufene Mails**, auch abgehakte. **Mit Übersprungenem** zeigt nur die, bei denen etwas fehlt.

## Hauptpostfach anbinden

Ein Hauptpostfach geht auch ohne Absenderliste.

- **Alles mit Beleg:** Haben holt dann jede Mail mit möglichem Beleg, auch von neuen Lieferanten, aber ebenso Bewerbungen oder private Fotos.
- **Alte Mails:** Beim ersten Abruf kommen auch alte ungelesene Mails.
- **KI:** Ihre Anhänge werden Belege und gehen mit eingerichteter [KI-Auslesung](belege-ki.md) an deren Anbieter.
- **Protokoll:** Absender und Betreff bleiben im Abrufprotokoll, auch wenn du den Beleg löschst.
- **Kein Beleg:** Was laut KI keiner ist, zeigt die Liste unter [„Kein Beleg?“](belege-vertraege.md).

## Wenn etwas nicht klappt

- **Nicht doppelt:** Eine abgeholte Mail legt Haben kein zweites Mal ab, auch wenn du sie wieder als ungelesen markierst.
- **Gescheiterte Mail:** Haben holt sie nach, wenn du sie auf ungelesen setzt. Gelingt es, verschwindet der Hinweis auf der Belegseite von selbst.
- **Ganzer Abruf schlägt fehl,** etwa wegen eines falschen Passworts: Der Fehler steht in den Einstellungen und auf der Belegseite.
- **Vorgegebener Zugang:** Dort steht nur ein Hinweis, die Ursache im [Server-Log](installation-konfiguration.md#e-mail-zugang-der-instanz).

## Mails unverändert lassen

Mit **Unverändert lassen** bleibt jede Mail ungelesen in ihrem Ordner. Das passt, wenn du dasselbe Postfach auch am Handy oder im Mailprogramm liest und neue Mails dort weiter als neu sehen willst.

- **Nur ungelesene Mails:** Liest du eine Mail, bevor Haben sie abgeholt hat, fehlt ihr Beleg. Setz sie dann wieder auf ungelesen.
- **Abgeholte Mails** erkennt Haben beim nächsten Abruf an ihrer Kennung (Message-ID) und holt sie nicht noch einmal. Sie zählen nicht zu den 50 je Lauf. Die seltenen Mails ohne Kennung lädt Haben jedes Mal neu, um sie zu erkennen; angelegt wird nichts doppelt.
- **Gescheiterte Mails** versucht Haben bei jedem Abruf erneut, solange sie ungelesen sind, aber erst nach den neuen.

Wählst du später etwas anderes, gilt das auch für die Mails, die noch ungelesen im Ordner liegen: Mit **Löschen** löscht Haben dann auch früher abgeholte.

## Postfach in Microsoft 365

Microsoft 365 nimmt keine Anmeldung per IMAP mit Passwort mehr an ([Microsoft](https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online)). Haben holt die Mails dort über Microsoft Graph ab.

1. Richte zuerst den [Versand über Microsoft 365](einrichtung-email-microsoft.md#e-mail-über-microsoft-365) ein. Haben meldet sich für den Abruf mit derselben App an.
2. Wähle unter **Zugang** **Microsoft 365 (Graph)** und trage die Adresse des Postfachs ein.

Für das Postfach gilt:

- **Freigegebenes Postfach:** Am besten ein eigenes wie `rechnungen@…` ohne Lizenz. Wer nicht Mitglied ist, sieht es nicht in Outlook; Haben braucht keine Mitgliedschaft.
- **Berechtigung:** Die App braucht `Mail.ReadWrite` für dieses Postfach, damit sie Mails lesen, als gelesen markieren, verschieben und löschen kann ([Einrichtung](einrichtung-email-microsoft.md#belege-aus-microsoft-365-abholen)).
- **Ordner:** „INBOX“ oder „Posteingang“ ist der Posteingang, Unterordner trennst du mit „/“, etwa „Posteingang/Rechnungen“. Ein anderer Name oben ist ein Ordner neben dem Posteingang.
- **Löschen** legt die Mail in „Gelöschte Elemente“.
- **Mails ohne möglichen Beleg:** Haben prüft die Typen der Anhänge wie bei IMAP. Ein PDF, das nur „inline“ an der Mail hängt (manche Mailprogramme schicken es so), zählt Microsoft 365 nicht als Anhang; solche Mails bleiben ungelesen liegen.

Sonst gilt alles wie oben.

- **Vorgegebener SMTP-Zugang:** Er lässt die gespeicherte Microsoft-Anmeldung für den Abruf bestehen.
- **Versand auf SMTP umgestellt** (in der Oberfläche): Der Abruf bricht mit einer Meldung ab, bis du das Postfach wieder auf IMAP stellst oder den Versand zurück.
