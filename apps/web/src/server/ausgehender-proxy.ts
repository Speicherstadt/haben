import { inNetwork, parseIp, parseNetwork } from "@speicherstadt/auth-security/ip";

/*
 * Schickt Bun eine Anfrage über den ausgehenden Proxy? Bun nimmt HTTPS_PROXY oder HTTP_PROXY nach dem Schema des Ziels, sonst
 * ALL_PROXY, je zuerst klein geschrieben, und wertet NO_PROXY selbst aus (https://bun.sh/docs/runtime/http/fetch, „Proxying
 * requests“; Einzelheiten an Bun 1.5.0 nachgemessen, ausgehender-proxy.test.ts vergleicht mit fetch). Haben braucht die Antwort vorher:
 * Hinter dem Proxy löst er den Namen auf, sonst Haben (ziel.ts).
 */

const variable = (name: string) => process.env[name.toLowerCase()] || process.env[name] || "";

const netz = (eintrag: string) => {
  try {
    return parseNetwork(eintrag);
  } catch {
    return null;
  }
};

/** Eintrag aus NO_PROXY: `*`, Name (gilt samt Subdomains, auch als `.name` und `*.name`), IP oder Netz, außer beim Netz mit Port möglich */
function trifftZu(eintrag: string, host: string, port: string): boolean {
  if (eintrag === "*") return true;
  const [, name = eintrag, nurPort] = /^(\[[^\]]*\]|[^:]*)(?::(\d+))?$/.exec(eintrag) ?? [];
  if (nurPort && (nurPort !== port || name.includes("/"))) return false;
  const ziel = parseIp(host);
  if (ziel) {
    const bereich = netz(name.replace(/^\[|\]$/g, ""));
    return bereich !== null && inNetwork(ziel, bereich);
  }
  const domain = name.replace(/^\*?\./, "").replace(/\.$/, "");
  return domain !== "" && (host === domain || host.endsWith(`.${domain}`));
}

export function ueberProxy(url: URL): boolean {
  const https = url.protocol === "https:";
  if (!variable(https ? "HTTPS_PROXY" : "HTTP_PROXY") && !variable("ALL_PROXY")) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const port = url.port || (https ? "443" : "80");
  const ausnahmen = variable("NO_PROXY")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  return !ausnahmen.some((eintrag) => trifftZu(eintrag, host, port));
}
