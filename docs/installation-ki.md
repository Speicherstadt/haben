---
title: "KI-Auslesung für Belege einrichten"
description: >-
  KI-Auslesung als Betreiber einrichten: mit Anthropic oder einer OpenAI-kompatiblen Schnittstelle, auch
  selbst betrieben mit Ollama.
---

# KI-Auslesung

## KI-Auslesung (Anthropic)

Optional. Ist `ANTHROPIC_API_KEY` gesetzt, liest Haben Belege, die keine E-Rechnung sind, mit Claude Opus 5.6 aus. Lehnt es eine Anfrage ab, kann ein älteres Claude-Modell von Anthropic antworten. Ohne die Variable trägst du den Schlüssel in Haben unter **Einstellungen › KI-Assistenten und API** ein ([Erste Schritte](einrichtung-vorgaben.md#ki-auslesung-von-belegen)); ist sie gesetzt, gilt nur sie. Mit Podman:

```sh
read -rs KEY   # Schlüssel einfügen, Enter; so landet er nicht in der Shell-Historie
printf '%s' "$KEY" | podman secret create haben-anthropic-key - && unset KEY
# in haben-app.container die Zeile "Secret=haben-anthropic-key,…" einkommentieren
systemctl --user daemon-reload && systemctl --user restart haben-app
```

An Anthropic geht nur die Belegdatei mit einer festen Anweisung, nach dem Hochladen oder mit „Mit KI neu auslesen“; E-Rechnungen liest Haben immer lokal. Was genau gesendet wird und zurückkommt, steht unter [KI-Auslesung](belege-ki.md).

Anthropic bewahrt Anfragen und Antworten bei diesem Modell [mindestens 30 Tage auf](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention#model-specific-data-retention-requirements). Länger behalten kann es bei jedem Modell, was das Gesetz verlangt oder seine Sicherheitssysteme markieren, Markiertes [bis zu zwei Jahre](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention#retention-regardless-of-arrangement).

Hat deine Organisation vereinbart, dass Anthropic nichts aufbewahrt (Zero Data Retention), kann die Auslesung mit „… must have data retention enabled“ scheitern. Dann hast du drei Wege:

- in der Claude Console [für einen eigenen Workspace die 30 Tage einschalten](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention#enable-30-day-retention-for-a-workspace) und einen Schlüssel daraus nehmen; sie gelten dort für alle Anfragen, auch an andere Modelle,
- bei Anthropic [klären, ob das Modell für euch auch ohne Aufbewahrung geht](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention#legacy-zdr-eligibility),
- einen anderen Dienst wählen.

## KI-Auslesung über OpenAI-kompatible Schnittstelle

Optional und statt Anthropic. Haben spricht jeden Dienst an, der die OpenAI-Schnittstelle `POST /v1/chat/completions` anbietet. Den Zugang kannst du auch unter **Einstellungen › KI-Assistenten und API** eintragen, solange die Umgebung keinen Anbieter vorgibt ([Erste Schritte](einrichtung-vorgaben.md#ki-auslesung-von-belegen)):

- **Selbst betrieben:** etwa mit [Ollama](https://docs.ollama.com/api/openai-compatibility), LM Studio, vLLM oder Docker Model Runner (`docker model run`). Ein schon laufender Dienst genügt; einen Modell-Container bringt Haben nicht mit.
- **In der Cloud:** etwa [OpenRouter](https://openrouter.ai/docs/quickstart), OpenAI oder ein anderer Anbieter mit OpenAI-kompatibler API.

Für die Standardeinstellung brauchst du ein Vision-Modell wie `qwen2.5vl`. Für PDFs mit auslesbarer Textschicht kannst du mit `EXTRACTION_INPUT=text` auch ein reines Textmodell verwenden. Reine Texterkennung (OCR) reicht zum Ausfüllen der Belegfelder nicht aus.

```sh
# .env (Compose) bzw. haben.env (Quadlets)
EXTRACTION_BASE_URL=http://host.docker.internal:11434/v1
EXTRACTION_MODEL=qwen2.5vl:7b
```

Für einen Dienst in der Cloud kommen Adresse, Modellname und Schlüssel vom Anbieter, etwa für OpenRouter:

```sh
EXTRACTION_BASE_URL=https://openrouter.ai/api/v1
EXTRACTION_MODEL=qwen/qwen2.5-vl-72b-instruct   # Modellname wie in der Modellliste des Anbieters, mit Bildeingabe
EXTRACTION_API_KEY=sk-or-…                      # Quadlets: als Secret haben-extraction-key
```

Was dabei passiert:

- **Nur dieser Dienst.** Ist `EXTRACTION_BASE_URL` gesetzt, gehen Belege ausschließlich an diese Adresse, auch wenn zusätzlich `ANTHROPIC_API_KEY` gesetzt ist. Ist der Dienst nicht erreichbar, zu langsam oder antwortet er falsch, steht der Fehler am Beleg; Haben weicht nie auf Anthropic oder einen anderen Anbieter aus.

    Leitet der Dienst auf eine andere Adresse um (HTTP 3xx), folgt Haben dem nicht und meldet es am Beleg.
- **Fotos und PDFs.** Standardmäßig sendet Haben Fotos als Bild. Bei PDFs kommt auch [Text von Seiten jenseits der Bildgrenze](belege-ki.md) mit. Für längere Scans kannst du die Bildgrenze mit `EXTRACTION_MAX_PAGES` erhöhen. Im Textmodus meldet Haben bei Fotos und PDFs ohne auslesbare Textschicht einen Fehler am Beleg und sendet nichts, außer ein Dokumentenarchiv hat den [OCR-Text mitgeschickt](api-belege.md#ocr-text-mitschicken).
- **Daten.** Bei einem selbst betriebenen Modell verlässt der Beleg deinen Server nicht; bei einem Dienst in der Cloud liest ihn dieser Anbieter und, bei Vermittlern wie OpenRouter, der Anbieter des Modells. Was sie speichern oder zum Training nutzen, regeln deren Bedingungen, nicht Haben. Anfragen an OpenRouter [ordnet Haben öffentlich dem Projekt zu](https://openrouter.ai/docs/app-attribution), mit `https://haben.app` als Adresse, nicht der deiner Instanz.
- **Antwortformat.** Das Modell soll strukturiert nach einem JSON-Schema antworten; Ollama, LM Studio und vLLM können das, bei Cloud-Diensten hängt es vom Modell ab. Haben prüft Beträge, Daten und Summen der Antwort wie bei Claude.
- **Authentifizierung.** Ohne `EXTRACTION_API_KEY` schickt Haben keinen Schlüssel. Verlangt der Dienst einen (jeder Cloud-Dienst wie OpenRouter, vLLM mit `--api-key`, ein Proxy davor), setze ihn; bei den Quadlets als Secret `haben-extraction-key` (Zeile in `haben-app.container` einkommentieren). Er steht nirgends in der Oberfläche oder im Log.
- **Wartezeit.** Auf einer CPU braucht ein 7B-Vision-Modell für einen Beleg leicht ein bis mehrere Minuten; ein Cloud-Dienst antwortet meist in Sekunden. Haben wartet `EXTRACTION_TIMEOUT_SECONDS` (Standard 300) und meldet dann eine Zeitüberschreitung am Beleg.
- **Log.** Bei einem Fehler stehen nur Anbieter, Modell und die Art des Fehlers im Log, keine Beleginhalte und keine Schlüssel. Welcher Anbieter gilt, zeigt **Einstellungen › KI-Assistenten und API › Belegauslesung**.

### Den Dienst aus dem Container erreichen

Das betrifft nur selbst betriebene Dienste; ein Cloud-Dienst ist über seine öffentliche Adresse erreichbar. Im Container ist `localhost` der Container selbst, nicht der Server. Läuft Ollama direkt auf dem Server:

| Betrieb | Adresse | Was noch nötig ist |
| --- | --- | --- |
| Docker Compose unter Linux | `http://host.docker.internal:11434/v1` | `extra_hosts` in `compose.override.yml` wie unten (der [Compose-Generator](compose-generator.md) erzeugt es mit „Lokales Modell auf dem Server“); Ollama muss auf der Docker-Bridge lauschen: `OLLAMA_HOST=0.0.0.0:11434` (oder die Adresse der Bridge, meist `172.17.0.1`) |
| Docker Desktop (macOS, Windows) | `http://host.docker.internal:11434/v1` | nichts |
| Podman (Quadlets) | `http://host.containers.internal:11434/v1` | Ollama mit `OLLAMA_HOST=0.0.0.0:11434`; den Namen trägt Podman selbst im Container ein |
| Dienst auf einem anderen Rechner im Netz | `http://192.168.178.20:11434/v1` | Firewall für den Port öffnen, nur für den Server |

```yaml
services:
  app:
    extra_hosts:
      - host.docker.internal:host-gateway
```

Lauscht Ollama auf `0.0.0.0`, ist es von allen Rechnern im Netz erreichbar und hat keine Anmeldung. Beschränke den Port mit der Firewall auf den Server, oder setze einen Reverse Proxy mit Schlüssel davor und trage den Schlüssel als `EXTRACTION_API_KEY` ein.

Prüfen, ob der Container den Dienst erreicht:

```sh
docker compose exec app bun -e 'fetch(process.env.EXTRACTION_BASE_URL + "/models").then(r => r.text()).then(console.log, console.error)'
# Quadlets: podman exec haben-app bun -e '…'
```

Danach zeigt **Einstellungen › KI-Assistenten und API** „Eigener Dienst (OpenAI-kompatibel)“ mit dem Modell. Lade zum Test ein PDF mit Textschicht und ohne eingebettete E-Rechnung hoch. Der Beleg zeigt „Wartet auf Auslesung“ oder „Wird ausgelesen“ und danach die Felder oder den Fehler.

### Beispiel: Ollama als eigener Container

Wer Ollama nicht schon betreibt, kann es neben Haben starten, etwa in einer `compose.override.yml`. Haben braucht diesen Container nicht.

```yaml
services:
  ollama:
    image: ollama/ollama:latest
    restart: unless-stopped
    volumes:
      - ollama:/root/.ollama
    # Mit NVIDIA-GPU deutlich schneller; ohne GPU diese Zeilen weglassen
    # deploy:
    #   resources:
    #     reservations:
    #       devices: [{ driver: nvidia, count: all, capabilities: [gpu] }]
  app:
    environment:
      EXTRACTION_BASE_URL: http://ollama:11434/v1
      EXTRACTION_MODEL: qwen2.5vl:7b

volumes:
  ollama:
```

Das Modell lädst du einmal: `docker compose exec ollama ollama pull qwen2.5vl:7b` (rund 6 GB). Im selben Compose-Projekt erreicht Haben den Dienst unter seinem Namen `ollama`, ohne dass der Port nach außen offen ist.

Ein lokales 7B-Modell liest saubere PDFs und gut ausgeleuchtete Fotos meist richtig, verliest sich aber eher als Claude bei Kassenzetteln und schrägen Fotos; jeder Beleg bleibt „Zu prüfen“, bis du ihn bestätigst.
