---
title: "Kontoabruf, Zahlungsdienstleister und eBay"
description: >-
  Kontoabruf über Enable Banking, Zahlungsdienstleister und eingehende eBay-Webhooks als Betreiber für Haben
  einrichten.
---

# Kontoabruf und Zahlungsdienste

FinTS und Vivid: [FinTS und Vivid](installation-fints.md).

## Kontoabruf (Enable Banking)

Optional. Haben holt die Umsätze einmal täglich selbst über [Enable Banking](https://enablebanking.com), einen PSD2-Dienst mit Zugang zu fast allen deutschen Banken (DKB, Sparkassen, Volksbanken, N26 und viele mehr). Ohne Einrichtung bleibt der Import per CSV oder CAMT; beides geht auch nebeneinander.

1. Bei Enable Banking ein Konto anlegen und im Kontrollzentrum unter **API applications** eine Anwendung registrieren.
2. Als **Redirect URL** die Adresse `https://<deine Domain>/api/bank/callback` eintragen. Haben zeigt sie beim Verbinden auch an.
3. Den Schlüssel im Browser erzeugen lassen. Enable Banking lädt dann `<Application ID>.pem` herunter; die Application ID steht auch in der Übersicht.
4. Die Anwendung aktivieren, indem du im Kontrollzentrum deine eigenen Konten verknüpfst; sie darf dann nur diese abrufen. Für den produktiven Abruf verlangt Enable Banking eine bezahlte Vereinbarung je Firma ([Bedingungen bei Enable Banking](https://enablebanking.com)); ohne sie bleiben [FinTS](installation-fints.md#kontoabruf-über-fints) oder der Datei-Import.
5. Als **Privacy Policy URL** und **Terms of Service URL** trägst du Datenschutzerklärung und Impressum deiner eigenen Website ein: Die Instanz betreibst du selbst, Haben bringt keine eigenen Seiten dafür mit.

Schlüssel und ID an Haben übergeben, am einfachsten in der Oberfläche:

1. Unter **Einstellungen › Bank** die heruntergeladene `.pem`-Datei wählen; die Application ID übernimmt Haben aus dem Dateinamen.
2. **Prüfen und speichern** klicken. Haben fragt bei Enable Banking die Bankliste ab und speichert Schlüssel und ID nur, wenn das klappt.

Der Schlüssel liegt danach verschlüsselt in der Datenbank wie das SMTP-Passwort; im Audit-Log steht nur die Application ID.

Alternativ über die Umgebung, etwa wenn du die Einrichtung automatisierst. Was in den Einstellungen gespeichert ist, geht vor:

```sh
# Compose: Datei neben compose.yml legen, in compose.override.yml einhängen (wie in compose.override.example.yml), ID in .env
cp ~/Downloads/<Application ID>.pem ./enablebanking.pem && chown 1000:1000 enablebanking.pem && chmod 400 enablebanking.pem
echo 'ENABLE_BANKING_APP_ID=<Application ID>' >> .env
docker compose up -d

# Quadlets: Schlüssel als Secret, Zeile "Secret=haben-enablebanking-key,…" in haben-app.container einkommentieren
podman secret create haben-enablebanking-key ~/Downloads/<Application ID>.pem
# in haben.env: ENABLE_BANKING_APP_ID=<Application ID>
systemctl --user daemon-reload && systemctl --user restart haben-app
```

Danach bietet **Konten hinzufügen › Bank hinzufügen** unter **Einstellungen › Bank** den Weg **Online-Banking über Enable Banking (PSD2)** an. Ablauf und Zustimmung stehen unter [Bank verbinden](bank-verbinden.md), Dubletten unter [Dubletten](bank-dubletten.md#dubletten).

Was an Enable Banking geht: beim Verbinden die gewählte Bank und die Rückleitungsadresse, danach nur Abrufe von Umsätzen und Kontoständen der freigegebenen Konten. Die Anmeldung bei der Bank geschieht auf deren Seite; Haben sieht weder Zugangsdaten noch TAN. Zahlungen auslösen kann Haben nicht.

## Zahlungsdienstleister

<a id="ebay-abruf"></a><a id="paypal-abruf"></a><a id="amazon-abruf"></a><a id="stripe-abruf"></a>Der Abruf von eBay, PayPal, Amazon und Stripe braucht auf dem Server keine Umgebungsvariable und kein Secret, außer für [Testschlüssel von Stripe](bank-stripe.md#stripe-testschlüssel) in Entwicklungsumgebungen.

Die Zugangsdaten trägst du in Haben ein ([Zahlungsdienstleister](bank-zahlungsdienstleister.md)); sie liegen mit dem Schlüssel der Installation verschlüsselt in der Datenbank, wechselst du ihn, trägst du sie neu ein. Der Server muss diese Hosts auf Port 443 erreichen:

| Dienst | Hosts |
| --- | --- |
| eBay | `apiz.ebay.com`, `api.ebay.com`, im Browser `auth.ebay.com`; Sandbox: `apiz.sandbox.ebay.com`, `api.sandbox.ebay.com`, `auth.sandbox.ebay.com` |
| PayPal | `api-m.paypal.com`, Sandbox: `api-m.sandbox.paypal.com` |
| Amazon | `api.amazon.com`, `sellingpartnerapi-eu.amazon.com`, `*.s3.eu-west-1.amazonaws.com`, `*.s3-eu-west-1.amazonaws.com` |
| Stripe | `api.stripe.com` |

<a id="ebay-kontolöschungen-empfangen"></a>Für [eBay-Kontolöschungen](bank-ebay-kontoloeschungen.md) braucht es zusätzlich einen öffentlichen Empfang, siehe [Eingehende eBay-Webhooks](#eingehende-ebay-webhooks).

## Eingehende eBay-Webhooks

Haben bleibt privat. Ein eigener öffentlicher Hostname leitet ausschließlich `/api/eingang/` zum Haben-Dienst; dort ist nur ein vollständig konfigurierter Empfänger aktiv. URL, Prüf-Token und Verarbeitung: [eBay-Kontolöschungen](bank-ebay-kontoloeschungen.md).

Caddy (Dienstname `app` im gemeinsamen Docker-Netz):

```caddy
eingang.example.org {
    @eingang path /api/eingang/*
    handle @eingang {
        reverse_proxy app:3000 {
            header_up X-Forwarded-For {remote_host}
        }
    }
    handle {
        respond 404
    }
}
```

nginx (Zertifikat und Schlüssel durch eigene Pfade ersetzen):

```nginx
server {
    listen 443 ssl;
    server_name eingang.example.org;
    ssl_certificate /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/privkey.pem;

    location ^~ /api/eingang/ {
        client_max_body_size 32k;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_pass http://app:3000;
    }
    location / {
        return 404;
    }
}
```

Die Beispiele setzen einen direkt öffentlich erreichten Proxy voraus und überschreiben `X-Forwarded-For` mit der Client-Adresse. Haben berücksichtigt den Header nur von vertrauten Proxys; bei einem Proxy außerhalb der Standardnetze oder mehreren Proxys `HABEN_TRUSTED_PROXIES` passend setzen ([X-Forwarded-For](installation-reverse-proxy.md#x-forwarded-for)).

Den Haben-Port nicht zusätzlich direkt öffentlich veröffentlichen. Nach dem Einrichten müssen `/`, `/login` und `/api/v1/` auf dem Webhook-Host 404 liefern; Challenge und signierte Testmeldung gehen ausschließlich an `/api/eingang/ebay-kontoloeschung`.
