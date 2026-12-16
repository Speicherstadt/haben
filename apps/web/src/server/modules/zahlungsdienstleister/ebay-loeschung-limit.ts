/** Prozesslokal und begrenzt; mehrere Instanzen benötigen zusätzlich ein Limit im Reverse Proxy. */
export function ebaySchluesselIpLimit() {
  const ips = new Map<string, { seit: number; anzahl: number }>();
  return (ip: string) => {
    const now = Date.now();
    for (const [adresse, fenster] of ips) if (now - fenster.seit >= 60_000) ips.delete(adresse);
    const alt = ips.get(ip);
    if (alt) {
      if (++alt.anzahl > 5) throw new Error("eBay-Schlüsselabruf je IP begrenzt.");
      return;
    }
    if (ips.size >= 1024) throw new Error("eBay-Schlüsselabruf vorübergehend begrenzt.");
    ips.set(ip, { seit: now, anzahl: 1 });
  };
}
