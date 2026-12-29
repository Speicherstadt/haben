---
title: "Mehrere Instanzen: eine je Firma"
description: >-
  Mehrere Firmen mit Haben führen: je Firma eine eigene Instanz, mit Werkzeug oder von Hand, mit Firmenportal
  und eigener Marke.
---

# Mehrere Instanzen

Haben führt genau eine Buchhaltung: ein Unternehmen mit einem oder [mehreren Inhabern](steuerberatung.md#weitere-inhaber), auf Wunsch mit einem [Zugang für die Steuerberatung](steuerberatung.md).

Für ein zweites Gewerbe, für die eigene Firma von Partner oder Familie betreibst du je eine eigene Instanz mit eigener Datenbank, eigenen Belegen, eigenen Schlüsseln und eigenem ELSTER-Zertifikat; sichern, umziehen und löschen lässt sich jede für sich. Eine Instanz mit mehreren Mandanten gibt es bewusst nicht: Ein Fehler in der Mandantentrennung legte fremde Buchhaltungsdaten offen.

Am einfachsten geht das mit [Docker Compose](installation-docker.md#docker-compose), je Instanz ein Verzeichnis, alle hinter einem gemeinsamen Reverse Proxy. Mit dem Werkzeug geht es auch mit [Podman Quadlets](installation-instanzen-werkzeug.md#mit-podman-quadlets); die Dateien für eine [einzelne Installation](installation-quadlets.md#podman-quadlets) haben feste Namen wie `haben-app` und taugen nur für eine Instanz.

Gib jeder Instanz ein eigenes [Zeichen in der Navigation](einrichtung-firmendaten.md#zeichen-in-der-navigation), etwa eine eigene Farbe, damit du sie auseinanderhältst.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-code-tags: **[Mit dem Werkzeug](installation-instanzen-werkzeug.md)**

    Anlegen, aktualisieren, prüfen.

- :material-truck-outline: **[Übergeben und löschen](installation-instanzen-uebergabe.md)**

    Export, SSO, Löschen, Abgleich.

- :material-book-edit-outline: **[Von Hand](installation-instanzen-von-hand.md)**

    Ohne Werkzeug einrichten.

- :material-domain: **[Firmenportal](installation-firmenportal.md)**

    Alle Firmen auf einer Seite.

- :material-file-document-edit-outline: **[Eigene Marke](installation-marke.md)**

    Farben, Zeichen, Links.

- :material-account-cash-outline: **[Für andere betreiben](installation-fuer-andere.md)**

    Nur-Lese-Modus, Exporte.

</div>
