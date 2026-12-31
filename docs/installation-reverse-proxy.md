---
title: "Eigener Reverse Proxy vor Haben"
description: >-
  Haben hinter dem eigenen Reverse Proxy betreiben: X-Forwarded-For, Compose und Quadlets, Beispiele für
  gängige Proxys und Cloudflare.
---

# Eigener Reverse Proxy

Lies zuerst [Voraussetzungen](installation.md#voraussetzungen), [Image](installation.md#image) und [Öffentlich betreiben](installation.md#öffentlich-betreiben).

Läuft auf dem Server schon ein Reverse Proxy, etwa Apache, nginx, Nginx Proxy Manager, Traefik, HAProxy oder Caddy, braucht Haben keinen eigenen. Dein Proxy leitet die Domain an die App auf Port 3000 weiter. Er muss:

- HTTPS für die Domain bereitstellen. Die Domain ist dieselbe wie `DOMAIN` in `.env` bzw. `BETTER_AUTH_URL`; sonst funktionieren Passkeys nicht.
- die ganze Domain oder Subdomain an Haben geben. Unter einem Unterpfad wie `example.de/haben` läuft Haben nicht: Die Seite lädt ihre Skripte von `/assets/…` und leitet auf `/login` um, jeweils ab der Wurzel der Domain.
- an `haben-app:3000` weiterleiten (Proxy im selben Container-Netz) oder an `127.0.0.1:3000` (Proxy direkt auf dem Host).
- Anfragen bis 50 MB annehmen, auch auf einer langsamen Leitung. Haben sendet Dateien einzeln und große Dateien in Teilen bis 32 MiB (rund 34 MB), auch aus dem Teilen-Menü der installierten App. Deshalb reicht diese Grenze auch für Archivdateien bis 100 MB und hinter Cloudflare.
- `X-Forwarded-For` setzen, siehe [unten](#x-forwarded-for). Apache, Caddy, Nginx Proxy Manager und Traefik setzen den Header von selbst, bei nginx und HAProxy trägst du ihn ein.
- die Sicherheits-Header setzen wie in den Beispielen: HSTS, `X-Content-Type-Options`, `Referrer-Policy` und `X-Frame-Options: SAMEORIGIN` (nicht `DENY`, sonst bleiben die eingebetteten Vorschauen leer).
- nichts cachen und den `Cache-Control` von Haben nicht überschreiben, also kein „Cache Everything“ bei Cloudflare und kein `proxy_cache` in nginx.
- den `X-Robots-Tag: noindex, nofollow` von Haben durchlassen. Die App setzt ihn auf jeder Antwort selbst, der mitgelieferte Caddy auch; ein eigener Proxy braucht ihn nicht, darf ihn aber nicht entfernen.

Port 3000 der App gehört nicht ins Internet: Dort gäbe es kein HTTPS, und wer aus einem privaten Netz kommt, könnte `X-Forwarded-For` fälschen.

## X-Forwarded-For

Haben begrenzt Anmeldeversuche je Client-Adresse; ohne den Header zählen alle Anfragen als eine Adresse.

- Ohne `HABEN_TRUSTED_PROXIES` glaubt Haben den Header nur einem Proxy aus Loopback oder einem privaten Netz (`127.0.0.0/8`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`) und nimmt den letzten Eintrag, den er angehängt hat. Was ein Client davor mitschickt, zählt nicht.
- Ist Port 3000 im Netz erreichbar, wie bei [TrueNAS](truenas.md) und [Unraid](unraid.md), trag die Adresse deines Proxys in `HABEN_TRUSTED_PROXIES` ein. Sonst gilt jedes Gerät im privaten Netz als Proxy und kann die Adresse vorgeben, nach der Haben Anmeldeversuche zählt.
- Läuft dein Proxy auf einem anderen Rechner mit öffentlicher Adresse, oder stehen zwei Proxys hintereinander (etwa ein CDN vor nginx; für Cloudflare gilt stattdessen [dieser Abschnitt](#cloudflare)), trag alle Proxys, auch den inneren (im Container-Netz etwa `172.16.0.0/12`), in [`HABEN_TRUSTED_PROXIES`](installation-konfiguration.md#umgebungsvariablen) ein; Haben überspringt sie alle. Die Variable ersetzt die Vorgabe. Sonst teilen sich alle Nutzer einen Zähler.

## Compose

Lade die [Beispiel-Override-Datei](installation-docker.md#beispiel-override-datei) und übernimm die Proxy-Einträge in `compose.override.yml`. Ersetze `DEIN_PROXY_NETZ` durch das Netz deines Proxy-Containers. Das zeigt:

```sh
docker inspect DEIN_PROXY_CONTAINER -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```

Die Datei startet den mitgelieferten Caddy nicht mehr und hängt die App zusätzlich in dieses Netz, dort heißt sie `haben-app`. `docker compose up -d` startet dann alles außer Caddy.

Läuft dein Proxy direkt auf dem Host statt in einem Container, nimmst du die Variante, die am Ende der Datei auskommentiert steht: Sie veröffentlicht die App nur auf `127.0.0.1:3000`, dorthin leitest du weiter.

## Quadlets

`haben-caddy.container`, `haben-caddy.socket`, `haben-caddy.volume` und das `Caddyfile` nicht ablegen und nur `haben-db` und `haben-app` starten. Die App hängt im Netz `haben`:

- Proxy als Podman-Container: ihn zusätzlich in das Netz `haben` hängen. In seiner Quadlet-Datei eine weitere Zeile `Network=haben.network`, sonst `podman network connect haben DEIN_PROXY_CONTAINER`. Weiterleiten an `haben-app:3000`.
- Proxy auf dem Host: in `haben-app.container` die Zeile `PublishPort=127.0.0.1:3000:3000` ergänzen und an `127.0.0.1:3000` weiterleiten.

## Beispiele

Die Beispiele gelten für Apache 2.4, nginx 1.30, Nginx Proxy Manager 2.16, Traefik 3.7, HAProxy 3.4 und Caddy 2.11.

**Apache:** Braucht die Module `proxy`, `proxy_http`, `headers` und `ssl` (Debian und Ubuntu: `a2enmod proxy proxy_http headers ssl`). Das Beispiel gilt für Apache direkt auf dem Host, die App ist dafür auf `127.0.0.1:3000` veröffentlicht, siehe [Compose](#compose):

```apache
<VirtualHost *:80>
    ServerName haben.example.de
    Redirect permanent / https://haben.example.de/
</VirtualHost>

<VirtualHost *:443>
    ServerName haben.example.de
    SSLEngine on
    SSLCertificateFile    /etc/letsencrypt/live/haben.example.de/fullchain.pem
    SSLCertificateKeyFile /etc/letsencrypt/live/haben.example.de/privkey.pem

    Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"
    Header always set X-Content-Type-Options nosniff
    Header always set Referrer-Policy same-origin
    Header always set X-Frame-Options SAMEORIGIN

    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "https"
    # Apache hängt die Client-Adresse an; ein mitgeschickter Wert soll nicht davorstehen
    RequestHeader unset X-Forwarded-For
    ProxyPass / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
</VirtualHost>
```

**Caddy:** Den Block der Domain (ab `haben.example.de {`) aus `deploy/Caddyfile` des verwendeten Releases in dein Caddyfile übernehmen, mit deiner Domain (bei Caddy direkt auf dem Host `reverse_proxy 127.0.0.1:3000`), und `caddy reload` ausführen.

Von den globalen Optionen am Anfang der Datei gehört nur `servers { 0rtt off }` in den globalen Block deines Caddyfile. Fehlt er, leg ihn ganz oben an. Die Option braucht Caddy 2.11; ein älterer startet mit ihr nicht. Sie wirkt erst nach einem Neustart von Caddy, `caddy reload` behält den laufenden HTTP/3-Listener samt 0-RTT.

**nginx:** Zertifikat wie für deine anderen Seiten (etwa certbot). Wichtig sind `client_max_body_size` (Standard ist 1 MB) und die `proxy_set_header`-Zeilen:

```nginx
server {
    listen 443 ssl;
    server_name haben.example.de;
    ssl_certificate     /etc/letsencrypt/live/haben.example.de/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/haben.example.de/privkey.pem;

    client_max_body_size 50M;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;
    add_header X-Frame-Options SAMEORIGIN always;

    location / {
        proxy_pass http://haben-app:3000;
        proxy_set_header Host $host;
        # Nur die echte Client-Adresse: $proxy_add_x_forwarded_for hängt an, was der Client mitschickt
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Läuft nginx selbst als Container, ersetzt du die Zeile `proxy_pass` durch diese, sonst antwortet nginx nach einem Update der App mit 502:

```nginx
resolver 127.0.0.11 valid=10s;
set $haben http://haben-app:3000;
proxy_pass $haben;
```

**Nginx Proxy Manager:** Neuer Proxy Host mit deiner Domain, Scheme `http`, Forward Hostname `haben-app`, Forward Port `3000`. Unter SSL ein Let's-Encrypt-Zertifikat anfordern und „Force SSL“ und „HSTS“ einschalten, unter Advanced diese Zeilen eintragen:

```nginx
more_set_headers "X-Content-Type-Options: nosniff";
more_set_headers "Referrer-Policy: same-origin";
more_set_headers "X-Frame-Options: SAMEORIGIN";
```

`add_header` wirkt hier nicht, deshalb `more_set_headers`.

**Traefik:** Router für die Domain mit TLS auf den Service `haben-app:3000`. Traefik begrenzt die Größe von Anfragen nur mit der Middleware `buffering` (`maxRequestBodyBytes`); nutzt du sie, dann mit mindestens 50 MB. Wichtig ist das Zeitlimit des Entrypoints in der statischen Konfiguration: Standard sind 60 Sekunden für die ganze Anfrage, ein längerer Upload bricht mit 502 ab.

```yaml
# traefik.yml
entryPoints:
  websecure:
    address: ":443"
    transport:
      respondingTimeouts:
        readTimeout: 600s
```

Die Sicherheits-Header setzt eine Middleware in der dynamischen Konfiguration, die du am Router einträgst:

```yaml
http:
  middlewares:
    haben-sicherheit:
      headers:
        stsSeconds: 31536000
        stsIncludeSubdomains: true
        contentTypeNosniff: true
        referrerPolicy: same-origin
        customFrameOptionsValue: SAMEORIGIN
```

**HAProxy:** `crt` zeigt auf eine Datei mit Zertifikat und Schlüssel. Das Beispiel setzt `X-Forwarded-For` selbst, weil `option forwardfor` nur anhängt. `resolvers` und `init-addr none` braucht es nur, wenn HAProxy im Container läuft; auf dem Host steht in der Zeile `server` nur `127.0.0.1:3000`.

```
resolvers docker
    nameserver dns 127.0.0.11:53

defaults
    mode http
    timeout connect 5s
    timeout client 60s
    timeout server 60s

frontend haben
    bind :443 ssl crt /etc/haproxy/certs/haben.pem alpn h2,http/1.1
    http-request set-header X-Forwarded-For %[src]
    http-request set-header X-Forwarded-Proto https
    http-response set-header Strict-Transport-Security "max-age=31536000; includeSubDomains"
    http-response set-header X-Content-Type-Options nosniff
    http-response set-header Referrer-Policy same-origin
    http-response set-header X-Frame-Options SAMEORIGIN
    default_backend haben-app

backend haben-app
    server app haben-app:3000 resolvers docker init-addr none
```

## Cloudflare

Haben läuft hinter dem Proxy von Cloudflare (orangene Wolke) und hinter einem Cloudflare Tunnel. Cloudflare entschlüsselt dabei den gesamten Verkehr, also auch Passwörter, Belege und Bankdaten. Willst du das nicht, nutz Cloudflare nur für DNS (Eintrag auf „DNS only“, ohne Tunnel).

**Einstellungen bei Cloudflare**, für Proxy und Tunnel:

- [„Email Address Obfuscation“](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/) und [„Rocket Loader“](https://developers.cloudflare.com/speed/optimization/content/rocket-loader/) für die Domain ausschalten. Beide schreiben das HTML um, danach passt die Seite nicht mehr zu den Skripten von Haben. „Email Address Obfuscation“ ist bei Cloudflare von Anfang an eingeschaltet. Soll sie für andere Subdomains anbleiben, schaltest du sie mit einer Configuration Rule nur für Haben aus.
- Keine Cache Rule für die Domain von Haben anlegen, die HTML oder `/_serverFn` cacht oder den `Cache-Control` von Haben ignoriert. Sonst kann Cloudflare Daten eines Nutzers an andere ausliefern.
- Das Managed Transform „Remove visitor IP headers“ ausgeschaltet lassen. Haben braucht die Client-Adresse, um Anmeldeversuche zu begrenzen.

**Grenzen:**

- [100 MB je Anfrage](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/#upload-limits) in Free und Pro. Haben bleibt darunter, weil es große Dateien in Teilen sendet.
- [125 Sekunden](https://developers.cloudflare.com/fundamentals/reference/connection-limits/) bis zum Beginn einer Antwort. Braucht Haben länger, zeigt Cloudflare den Fehler 524. Ändern lässt sich das nur mit Enterprise; ruf Haben für so eine Aktion ohne Cloudflare auf, etwa mit einem DNS-Eintrag im eigenen Netz, der die Domain direkt auf deinen Proxy zeigt. Eine andere Adresse als `BETTER_AUTH_URL` nimmt Haben nicht an; mit einem Tunnel ohne eigenen Proxy geht dieser Weg nicht.

**Proxy vor Caddy:** Ohne weitere Einstellung sieht Caddy nur die Adressen von Cloudflare, und viele Nutzer teilen sich die Begrenzung der Anmeldeversuche. Ergänze im globalen Block des Caddyfile die beiden Zeilen unter `0rtt off` und ersetze am Ende die Zeile `reverse_proxy`. Für den Platzhalter trägst du alle Netze von [cloudflare.com/ips](https://www.cloudflare.com/ips/) ein, mit Leerzeichen getrennt:

```caddy
{
	servers {
		0rtt off
		trusted_proxies static <NETZE_VON_CLOUDFLARE>
		client_ip_headers CF-Connecting-IP
	}
	# … übrige Optionen unverändert
}

haben.example.de {
	# … übrige Zeilen unverändert
	reverse_proxy haben-app:3000 {
		header_up X-Forwarded-For {client_ip}
	}
}
```

Haben sieht dann die Adresse des Nutzers; `HABEN_TRUSTED_PROXIES` brauchst du dafür nicht.

**Proxy vor nginx:** Mit dem [Beispiel für nginx](#beispiele) reichen im `server`-Block diese Zeilen, `set_real_ip_from` einmal je Netz von Cloudflare. `$remote_addr` ist danach die Adresse des Nutzers:

```nginx
set_real_ip_from <NETZ_VON_CLOUDFLARE>;
real_ip_header CF-Connecting-IP;
```

Bei einem anderen Proxy gilt dasselbe: Er übernimmt `CF-Connecting-IP`, aber nur von den Netzen von Cloudflare, und gibt genau diese Adresse als `X-Forwarded-For` weiter.

**Verbindung zum Server**, bei jedem Proxy:

- Unter SSL/TLS „Full (strict)“ einstellen. Mit „Flexible“ leitet Caddy endlos auf HTTPS um.
- Port 80 und 443 (TCP und UDP) nur für die Netze von Cloudflare öffnen, sonst ist Haben an Cloudflare vorbei erreichbar. Nimm dafür die Firewall des Anbieters: Ports, die Docker veröffentlicht, laufen an ufw vorbei.
- Diese Netze teilen sich alle Kunden von Cloudflare. Ob eine Anfrage wirklich über deine Domain kam, belegen erst [Authenticated Origin Pulls](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/) mit eigenem Zertifikat, und nur, wenn dein Proxy dieses Client-Zertifikat auch verlangt. Bei Cloudflare allein eingeschaltet, prüfen sie nichts. Ohne sie kann, wer über einen eigenen Zugang bei Cloudflare zu deinem Server verbindet, in `CF-Connecting-IP` eine beliebige Adresse nennen und so die Grenze der Anmeldeversuche umgehen. Mit einem Tunnel brauchst du weder sie noch offene Ports.

**Tunnel:** `cloudflared` ersetzt den Reverse Proxy, Caddy brauchst du nicht. Häng den Container von `cloudflared` wie unter [Compose](#compose) oder [Quadlets](#quadlets) in ein Netz mit der App und trag im Tunnel als Dienst `http://haben-app:3000` ein.

- Die Client-Adresse stimmt ohne weitere Einstellung: Cloudflare [hängt sie an `X-Forwarded-For` an](https://developers.cloudflare.com/fundamentals/reference/http-headers/#x-forwarded-for), und Haben nimmt den letzten Eintrag.
- Auf HTTPS leitet sonst Caddy um. Schalte dafür bei Cloudflare unter SSL/TLS [„Always Use HTTPS“](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) ein, sonst gehen Passwörter über `http://` unverschlüsselt bis zu Cloudflare. Auch das gilt für die ganze Domain.
- Die Sicherheits-Header setzt sonst Caddy. Schalte dafür bei Cloudflare das Managed Transform „Add security headers“ und unter SSL/TLS „HTTP Strict Transport Security (HSTS)“ ein. Beides gilt für die ganze Domain, nicht nur für Haben.
