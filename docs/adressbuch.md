---
title: "Kontakte als Adressbuch aufs Handy (CardDAV)"
description: >-
  Haben-Kontakte per CardDAV auf iPhone, Android oder Thunderbird bringen: Token anlegen, Konto einrichten und Verbindungsfehler beheben.
---

# Adressbuch am Handy

Deine [Kontakte](kontakte.md) stehen dann neben den eigenen im Telefon.

## Was du bekommst

Haben gibt Kontakte und Ansprechpartner als Adressbuch heraus (CardDAV, nur zum Lesen).

Im Handy steht es neben den eigenen Kontakten: Ruft ein Kunde oder Lieferant an, zeigt das Telefon seinen Namen, und ein neuer Kontakt in Haben kommt beim nächsten Abgleich an.

## Einrichten

1. Unter **Einstellungen › KI-Assistenten und API** den Zugang einschalten und ein Token anlegen: **KI-Assistent (MCP)** auf **Aus** stellen, unter **Weitere Rechte** nur **Adressbuch (CardDAV)** anhaken, Gültigkeit **1 Jahr**.
2. Das Konto im Handy anlegen, überall mit beliebigem Benutzernamen und dem Token als Passwort:
    - iPhone: **Einstellungen › Apps › Kontakte › Kontakteaccounts › Account hinzufügen › Anderen Account hinzufügen › CardDAV-Account hinzufügen** (unter iOS 18 heißt der vorletzte Punkt **Andere**). Server ist die Adresse von Haben ohne `https://`, etwa `haben.example.de`.
    - Android: eine App für CardDAV wie DAVx⁵, Anmeldung mit URL und Benutzername, URL `https://haben.example.de`.
    - Thunderbird: neues CardDAV-Adressbuch mit der Adresse `https://haben.example.de/api/carddav/`.

## Was in den Karten steht

Im Adressbuch entsteht:

- je aktivem Kontakt eine Karte: sein Name als Firma, Telefonnummern, E-Mail-Adressen, Webseite, Anschrift und Kundennummer,
- je aktivem Ansprechpartner eine eigene Karte: Firma, Funktion, Telefon und E-Mail.

Der Name eines Ansprechpartners wird für die Sortierung in Nach- und Vorname geteilt („Muster, Erika“ am Komma, sonst am letzten Leerzeichen). Sammelkontakte stehen nie im Adressbuch.

Ein archivierter oder gelöschter Kontakt verschwindet beim nächsten Abgleich samt seinen Ansprechpartnern, ein deaktivierter oder gelöschter Ansprechpartner ebenso.

- Bankverbindung, USt-IdNr. und alles andere aus Haben stehen nicht darin.
- Geändert wird nur in Haben; Änderungen am Handy übernimmt Haben nicht. Das iPhone lässt eine Karte trotzdem bearbeiten, die Änderung bleibt aber nur dort, bis sich in Haben etwas ändert, das auf der Karte steht.
- Im Handy sehen alle Apps mit Zugriff auf die Kontakte auch diese Karten, etwa Messenger.
- Das Handy gleicht nur ab, wenn es Haben erreicht, unterwegs also nur, wenn Haben aus dem Internet oder per VPN erreichbar ist.
- Ein API-Token gilt höchstens ein Jahr; danach legst du ein neues an und trägst es am Handy als Passwort ein.

## Wenn es nicht klappt

| Am Handy | Was du tust |
| --- | --- |
| iPhone, beim Anlegen: keine Verbindung per SSL möglich | Prüfen, ob Safari die Adresse öffnet, ob sie ohne `https://` und bei einem anderen Port mit `:Port` eingetragen ist und ob das Token das Recht **Adressbuch (CardDAV)** hat. Ohne SSL weiterzumachen ablehnen, sonst geht das Token unverschlüsselt. Danach das Formular abbrechen und neu beginnen. |
| iPhone, beim Sichern: der Account könne Kontakte möglicherweise nicht synchronisieren | Das Formular hat vorher einen Fehler gemeldet: abbrechen und neu beginnen. |
| Fragt nach dem Passwort | Das Token ist abgelaufen oder widerrufen, oder der Zugang ist ausgeschaltet: den Zugang einschalten oder ein neues Token anlegen und eintragen. |
