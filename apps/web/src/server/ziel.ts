import { lookup } from "node:dns/promises";
import { inNetwork, parseIp, parseNetwork } from "@speicherstadt/auth-security/ip";
import { ueberProxy } from "./ausgehender-proxy.ts";
import { UserError } from "./errors.ts";

/*
 * Ziele, die in Haben eingetragen werden (Webhooks #3186, Archiv, eigene Seiten, Mailserver, FinTS): Link-Local, die
 * Metadaten der Cloud und unbestimmte Adressen (0.0.0.0 erreicht oft den eigenen Rechner) sind gesperrt, auch als
 * IPv4-mapped IPv6 und hinter einem Namen. Das eigene Netz und Loopback bleiben erlaubt: Paperless, n8n oder der Mailserver
 * laufen oft im selben Docker-Netz oder auf demselben Rechner.
 */

const GESPERRT = [
  ...["0.0.0.0/8", "169.254.0.0/16", "::/128", "fe80::/10"],
  // Metadaten außerhalb von Link-Local: AWS und Google Cloud über IPv6, Alibaba Cloud
  ...["fd00:ec2::254/128", "fd20:ce::254/128", "100.100.100.200/32"],
].map(parseNetwork);

/**
 * Aus Link-Local erlaubt: Unter dieser Adresse erreicht ein Container ab Podman 5.3 den eigenen Rechner, sie steht dort hinter
 * `host.containers.internal` (Podman 5.3.0, RELEASE_NOTES.md, `--map-guest-addr`; `mapGuestAddrIpv4` in
 * containers/common, libnetwork/pasta/pasta_linux.go). docs/installation-anbindungen.md empfiehlt diesen Namen.
 */
const PODMAN_HOST = parseNetwork("169.254.1.2/32");

const gesperrt = (adresse: string) => {
  const ip = parseIp(adresse);
  return ip !== null && !inNetwork(ip, PODMAN_HOST) && GESPERRT.some((netz) => inNetwork(ip, netz));
};

/** Hostname der URL ohne Klammern einer IPv6-Adresse */
export const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, "");

/**
 * Löst den Host auf und prüft jede Adresse; gesendet wird nur an die zurückgegebenen, damit ein Name zwischen Prüfung und
 * Senden nicht auf eine andere zeigen kann (DNS-Rebinding). Wirft, wenn der Name nicht auflöst.
 */
export async function zielAufloesen(host: string): Promise<{ adressen: string[] } | { gesperrt: string }> {
  const adressen = parseIp(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  const verboten = adressen.find(gesperrt);
  return verboten ? { gesperrt: verboten } : { adressen };
}

/** `adresse` steht nur im Protokoll und beim Inhaber */
export class GesperrtesZiel extends UserError {
  readonly adresse: string;

  constructor(adresse: string) {
    super(`Gesperrte Adresse: ${adresse} ist Link-Local, unbestimmt oder gehört zu den Metadaten der Cloud.`);
    this.adresse = adresse;
  }
}

/**
 * Für Verbindungen, die eine Bibliothek selbst aufbaut (SMTP, IMAP, FinTS): wirft bei einem gesperrten Ziel. Löst der Name
 * nicht auf, meldet das die Bibliothek mit ihrer eigenen Meldung.
 */
export async function zielPruefen(host: string): Promise<void> {
  const ziel = await zielAufloesen(host).catch(() => null);
  if (ziel && "gesperrt" in ziel) throw new GesperrtesZiel(ziel.gesperrt);
}

/**
 * fetch an die geprüfte Adresse des Hosts, mit dem Namen im Host-Header und bei HTTPS für das Zertifikat. Folgt keiner
 * Weiterleitung. Geht die Anfrage über den ausgehenden Proxy, bekommt er den Namen und löst ihn auf; Haben prüft dann nur ein
 * Ziel, das selbst eine IP-Adresse ist, denn hinter dem Proxy kennt es die Adresse nicht. `signal` ist eine Frist für Auflösung
 * und alle Adressen zusammen. Wirft wie fetch, dazu GesperrtesZiel.
 */
export async function fetchAnZiel(url: string, init: Omit<RequestInit, "headers" | "redirect"> & { signal: AbortSignal; headers: Record<string, string> }) {
  const ziel = new URL(url);
  const host = hostOf(ziel);
  const { signal } = init;
  if (ueberProxy(ziel)) {
    if (gesperrt(host)) throw new GesperrtesZiel(host);
    return fetch(url, { ...init, redirect: "manual" });
  }
  const abgelaufen = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  const aufgeloest = await Promise.race([zielAufloesen(host), abgelaufen]);
  if ("gesperrt" in aufgeloest) throw new GesperrtesZiel(aufgeloest.gesperrt);
  // let: Adressen der Reihe nach wie die Auflösung, etwa ::1 vor 127.0.0.1; die nächste nur, wenn keine Verbindung zustande kam
  let fehler: unknown = new Error("Der Name löst auf keine Adresse auf");
  for (const adresse of aufgeloest.adressen) {
    const an = new URL(url);
    an.hostname = adresse.includes(":") ? `[${adresse}]` : adresse;
    try {
      return await fetch(an, {
        ...init,
        redirect: "manual",
        headers: { ...init.headers, host: ziel.host },
        // Optionen von Bun: Der Name steht in NO_PROXY, die IP womöglich nicht, sie ginge sonst doch an den Proxy
        proxy: false,
        // Das Zertifikat gilt für den Namen, nicht für die Adresse
        ...(host === adresse ? {} : { tls: { serverName: host } }),
      } as RequestInit);
    } catch (error) {
      fehler = error;
      if (signal.aborted) break;
    }
  }
  throw fehler;
}
