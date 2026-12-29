import { inNetwork, type Ip, type Network, parseIp, parseNetwork } from "@speicherstadt/auth-security/ip";

/** Netze, deren Adressen in den letzten 32 Bit eine IPv4-Adresse tragen, die ein Gateway oder der Kernel daraus macht */
const IPV4_AM_ENDE = [
  "64:ff9b::/96", // NAT64 (RFC 6052)
  "64:ff9b:1::/48", // NAT64 im eigenen Netz (RFC 8215), üblich mit einem Präfix von 96 Bit
  "::ffff:0:0:0/96", // SIIT (RFC 2765)
  "::/96", // IPv4-kompatibel, veraltet (RFC 4291, Abschnitt 2.5.5.1)
].map(parseNetwork);

/** 6to4 (RFC 3056): Die IPv4-Adresse steht gleich hinter dem Präfix von 16 Bit */
const SECHS_ZU_VIER = parseNetwork("2002::/16");

/** `::` und `::1` liegen in `::/96`, tragen aber keine IPv4-Adresse */
const LETZTE_OHNE_IPV4 = 1n;

function eingebetteteIpv4(ip: Ip): Ip | null {
  if (inNetwork(ip, SECHS_ZU_VIER)) return { family: 4, value: (ip.value >> 80n) & 0xffffffffn };
  if (ip.family === 4 || ip.value <= LETZTE_OHNE_IPV4 || !IPV4_AM_ENDE.some((netz) => inNetwork(ip, netz))) return null;
  return { family: 4, value: ip.value & 0xffffffffn };
}

/**
 * Liegt die Adresse in einem der Netze, sie selbst oder die IPv4-Adresse, die in ihr steckt? Eine öffentliche IPv4-Adresse
 * in IPv6 bleibt erlaubt: In reinen IPv6-Netzen liefert DNS64 jeden Dienst ohne IPv6 so. Keine Adresse: false.
 */
export function inGesperrtemNetz(adresse: string, netze: Network[]): boolean {
  const ip = parseIp(adresse);
  if (!ip) return false;
  const ipv4 = eingebetteteIpv4(ip);
  return netze.some((netz) => inNetwork(ip, netz) || (ipv4 !== null && inNetwork(ipv4, netz)));
}
