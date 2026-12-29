---
title: "KI-Assistenten einrichten: Claude und andere Clients"
description: >-
  Zugang einschalten, Token anlegen und Claude Code, Claude Desktop, den Connector in claude.ai, die Handy-App
  oder andere Clients verbinden.
---

# Einrichten

Was der Assistent liest, geht an den Anbieter des Modells ([Datenschutz](ki-assistenten.md#datenschutz)). Gib Entwürfe und Bankabruf nur dem Assistenten, der sie braucht, und lies vorher [Anweisungen in fremden Texten](ki-assistenten-sicherheit.md).

Zugang einschalten und ein Token anlegen wie unter [REST-API › Einrichten](api.md#einrichten); unter **Rechte** steht **KI-Assistent (MCP)** schon auf *Lesen* (`haben:lesen`), mehr braucht ein Assistent zum Abfragen nicht.

*Entwürfe* (`haben:entwuerfe`) schließt das Lesen ein und lässt ihn dazu [Entwürfe](ki-assistenten-aufgaben.md#entwürfe-für-rechnungen-und-angebote) anlegen. Den [Bankabruf](ki-assistenten-aufgaben.md#bankabgleich-im-gespräch) (`haben:bankabruf`) erlaubst du unter **Weitere Rechte**. Gib jedem Assistenten sein eigenes Token, etwa „Claude Code am Laptop“.

### Claude Code

Haben zeigt den Befehl nach dem Anlegen fertig an:

```bash
claude mcp add --transport http haben https://haben.example.de/api/mcp \
  --header "Authorization: Bearer hb_…"
```

### Claude Desktop

Claude Desktop bindet lokal konfigurierte Server über die Datei `claude_desktop_config.json` ein (Einstellungen › Entwickler › Konfiguration bearbeiten). Für einen HTTP-Server wie Haben geht das über die Brücke `mcp-remote`:

```json
{
  "mcpServers": {
    "haben": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://haben.example.de/api/mcp", "--header", "Authorization: Bearer ${HABEN_TOKEN}"],
      "env": { "HABEN_TOKEN": "hb_…" }
    }
  }
}
```

### Connector in claude.ai

Ein Connector gilt für claude.ai im Browser, Claude Desktop und die Handy-App zugleich und braucht kein Token: Claude meldet sich per OAuth an, und du stimmst in Haben zu.

Dafür muss Haben unter seiner Adresse aus dem Internet erreichbar sein, denn Anthropic ruft es von seinen Servern auf.

1. In Haben den Zugang für KI-Assistenten einschalten ([Einrichten](#einrichten)). Solange er aus ist, gibt es den OAuth-Weg nicht: Alle seine Adressen antworten mit 404.
2. In claude.ai unter **Einstellungen › Connectors › Benutzerdefinierten Connector hinzufügen** einen Namen und die Adresse `https://haben.example.de/api/mcp` eintragen. Client-ID und Secret bleiben leer.
3. **Verbinden** öffnet Haben. Haben zeigt, wohin es danach zurückgeht und wie sich der Assistent nennt; den Namen wählt er selbst.

    Soll er Entwürfe anlegen, setzt du den Haken **Entwürfe für Rechnungen und Angebote anlegen**, für den Bankabruf **Bankabruf starten**; beide sind immer erst aus. **Zulassen** schließt die Einrichtung ab.

Zulassen geht nur innerhalb von fünf Minuten nach der Anmeldung. Ist deine Sitzung älter, meldest du dich mit **Erneut anmelden** neu an und kommst zurück.

Im [SSO-Modus](installation-sso.md) entscheidet der Anbieter, ob er bei der neuen Anmeldung wieder nach dem Passwort fragt.

Die Verbindung steht danach unter **API-Tokens** wie ein Token, mit dem Namen des Clients und „OAuth-Verbindung“, und lässt sich dort widerrufen.

Ihre Rechte ändern sich danach nicht mehr: Für andere trennst du den Connector in claude.ai und verbindest ihn neu. Wird die Verbindung 30 Tage nicht genutzt, endet sie, und du verbindest erneut. Wer den Zugang ausschaltet, sperrt auch die Verbindungen.

### Claude-App auf dem Handy über deinen Rechner

Läuft das Gespräch in einer Session von Claude Desktop oder Claude Code auf deinem Rechner, kannst du es mit [Remote Control](https://code.claude.com/docs/en/remote-control) in der Handy-App weiterführen; Claude Desktop lädt Haben aus `claude_desktop_config.json` auch in diese Sessions.

Den Aufruf an Haben macht dabei dein Rechner, Haben muss also nicht aus dem Internet erreichbar sein.

### Andere Clients

Jeder MCP-Client, der Streamable HTTP mit eigenem Header spricht, funktioniert: Adresse `https://<deine Adresse>/api/mcp`, Header `Authorization: Bearer <Token>`. Der Endpunkt ist zustandslos und nimmt nur POST an.

Agenten wie Hermes Agent oder OpenClaw laufen auf deinem Rechner oder im Heimnetz und können Haben nach Zeitplan abfragen, etwa täglich offene Posten und Fristen.

### Haben im Heimnetz mit eigenem Zertifikat

Caddy signiert Zertifikate für lokale Namen wie `haben.lan` mit seiner eigenen CA.

Node-Clients wie Claude Code und `mcp-remote` vertrauen ihr nur, wenn du sie angibst, etwa mit `NODE_EXTRA_CA_CERTS=/pfad/zu/caddy-root.crt` (das Root-Zertifikat liegt im Caddy-Datenverzeichnis unter `pki/authorities/local/root.crt`). Die Alternative ist eine echte Domain mit DNS-Challenge, die nur intern auflöst.
