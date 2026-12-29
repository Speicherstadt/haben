import { rateLimitKey } from "@speicherstadt/auth-security/ip";
import { clientIp } from "../../client-ip.ts";

/*
 * Rate-Limit für Registrierung und Token, die ohne Anmeldung erreichbar sind: gleitendes Fenster im Speicher (ein
 * Prozess) je Client-Adresse (client-ip.ts), IPv6 je /64 wie bei Better Auth.
 */

/** So viele Adressen merkt sich Haben höchstens; sonst wüchse der Speicher mit jeder neuen Adresse */
const MAX_KEYS = 10_000;

/** Gleitende Fenster für höchstens `maxKeys` Schlüssel; der am längsten ungenutzte fällt zuerst heraus */
export function slidingWindow(maxKeys: number) {
  // Eine Map behält die Reihenfolge des Einfügens: Vorn steht, wer sich am längsten nicht gemeldet hat
  const hits = new Map<string, number[]>();
  return {
    limited(key: string, max: number, windowMs: number, now = Date.now()): boolean {
      // Mehr als max + 1 Zeiten braucht die Entscheidung nicht
      const recent = [...(hits.get(key) ?? []).filter((at) => at > now - windowMs), now].slice(-(max + 1));
      hits.delete(key);
      hits.set(key, recent);
      if (hits.size > maxKeys) hits.delete(hits.keys().next().value!);
      return recent.length > max;
    },
    size: () => hits.size,
    clear: () => hits.clear(),
  };
}

const windows = slidingWindow(MAX_KEYS);

export function limited(request: Request, endpoint: string, max: number, windowMs: number): boolean {
  return windows.limited(`${endpoint}:${rateLimitKey(clientIp(request) ?? "") ?? "unbekannt"}`, max, windowMs);
}

export const resetOAuthRateLimit = () => windows.clear();
