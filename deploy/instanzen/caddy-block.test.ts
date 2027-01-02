/**
 * Der Caddy-Block einer Instanz steht dreimal: in deploy/compose.yml (eingebauter Caddy einer einzelnen Instanz), in
 * deploy/Caddyfile (Vorlage für einen eigenen Caddy) und in caddyBlock (gemeinsamer Caddy des Werkzeugs). Ändert sich
 * ein Header oder die Uploadgrenze nur an einer Stelle, liefen Einzel- und Mehrfachbetrieb ohne Meldung auseinander
 * (Hinweis im Issue #1013 aus dem Review von #548). compose.yml trägt den Block inline, weil man die Datei auch allein
 * in eine Oberfläche wie Coolify oder Portainer einfügt; deshalb ein Vergleich statt einer gemeinsamen Datei.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { caddyBlock } from "./proxy.ts";
import { umgebung } from "./test-docker.ts";

const deploy = join(import.meta.dirname, "..");

/**
 * Die Zeilen einer Caddy-Konfiguration ohne Einrückung (Tabs im Caddyfile, Leerzeichen im YAML) und ohne leere Zeilen,
 * geteilt in die globalen Optionen (der Block `{ … }` vor allem anderen, Kommentare davor zählen nicht) und den Rest.
 */
function teile(text: string): { global: string[]; rest: string[] } {
  const zeilen = text
    .split("\n")
    .map((z) => z.trim())
    .filter((z) => z !== "");
  const start = zeilen.findIndex((z) => !z.startsWith("#"));
  if (zeilen[start] !== "{") return { global: [], rest: zeilen };
  let ende = start;
  for (let tiefe = 0; ende < zeilen.length; ende++) {
    const zeile = zeilen[ende] ?? "";
    tiefe += zeile.endsWith("{") ? 1 : zeile === "}" ? -1 : 0;
    if (tiefe === 0) break;
  }
  return { global: zeilen.slice(start, ende + 1), rest: [...zeilen.slice(0, start), ...zeilen.slice(ende + 1)] };
}

/** Der Block der Instanz in deploy/Caddyfile; davor steht dort der Kopf mit den Ports von systemd */
const vorlage = () => readFileSync(join(deploy, "Caddyfile"), "utf8");
const ausVorlage = () => vorlage().slice(vorlage().indexOf("\nhaben.example.de {"));

/** Der Block einer Instanz ohne das, was je Ort abweichen darf: die Domain in der ersten Zeile und das Ziel von reverse_proxy */
function inhalt(text: string): string[] {
  return teile(text).rest.map((z, i) => (i === 0 ? z.replace(/^\S+ \{$/, "<domain> {") : z.replace(/^reverse_proxy \S+$/, "reverse_proxy <ziel>")));
}

/** Der Inhalt von configs.caddyfile.content: die Zeilen nach `content: |`, solange sie tiefer eingerückt sind */
const ausCompose = () => {
  const text = readFileSync(join(deploy, "compose.yml"), "utf8");
  const anfang = "\n  caddyfile:\n    content: |\n";
  expect(text).toContain(anfang);
  const zeilen = text.slice(text.indexOf(anfang) + anfang.length).split("\n");
  const ende = zeilen.findIndex((z) => z !== "" && !z.startsWith("      "));
  return zeilen.slice(0, ende).join("\n");
};

describe("Caddy-Block einer Instanz", () => {
  it("ist in caddyBlock derselbe wie in deploy/compose.yml", () => {
    expect(inhalt(caddyBlock("firma1.example.de", "firma1"))).toEqual(inhalt(ausCompose()));
  });

  it("ist in deploy/Caddyfile derselbe wie in deploy/compose.yml", () => {
    expect(inhalt(ausVorlage())).toEqual(inhalt(ausCompose()));
  });

  it("vergleicht wirklich etwas: Header, Uploadgrenze und Ziel stehen im Block", () => {
    const zeilen = inhalt(ausCompose());
    expect(zeilen[0]).toBe("<domain> {");
    expect(zeilen).toContain("X-Frame-Options SAMEORIGIN");
    expect(zeilen).toContain("max_size 50MB");
    expect(zeilen).toContain("reverse_proxy <ziel>");
  });

  it("setzt Domain und Ziel der Instanz ein", () => {
    const block = caddyBlock("firma1.example.de", "firma1");
    expect(block.startsWith("firma1.example.de {\n")).toBe(true);
    expect(block).toContain("\treverse_proxy haben-firma1:3000\n");
  });
});

/**
 * Caddy bietet HTTP/3 von selbst an und meldet es per Alt-Svc; ohne 443 über UDP bleibt der Browser bei HTTP/2 (#1302).
 * Jede Vorlage mit eigenem Caddy veröffentlicht deshalb 443 über TCP und UDP.
 */
describe("Ports des Caddy", () => {
  const PORTS = ["80:80", "443:443", "443:443/udp"];
  const ports = (yaml: string) => (Bun.YAML.parse(yaml) as { services: { caddy: { ports: string[] } } }).services.caddy.ports;

  it("in deploy/compose.yml", () => {
    expect(ports(readFileSync(join(deploy, "compose.yml"), "utf8"))).toEqual(PORTS);
  });

  // Mit PublishPort sähe Caddy ohne root jeden Besucher unter derselben Adresse (deploy/quadlet/haben-caddy.socket)
  it("beim Quadlet haben-caddy über systemd", () => {
    const quadlet = (datei: string) => readFileSync(join(deploy, "quadlet", datei), "utf8");
    expect(quadlet("haben-caddy.container")).not.toMatch(/^PublishPort=/m);
    expect(quadlet("haben-caddy.container")).toMatch(/^Requires=haben-caddy\.socket$/m);
    const listen = [...quadlet("haben-caddy.socket").matchAll(/^Listen(Stream|Datagram)=(\d+)$/gm)];
    expect(listen.map(([, art, port]) => `${port}:${port}${art === "Datagram" ? "/udp" : ""}`)).toEqual(PORTS);
  });

  it("im gemeinsamen Caddy, den haben-instanzen neu anlegt", async () => {
    const t = umgebung();
    try {
      expect((await t.lauf("neu", "firma1", "firma1.example.de")).status).toBe(0);
      expect(ports(readFileSync(join(t.basis, "proxy", "compose.yml"), "utf8"))).toEqual(PORTS);
    } finally {
      t.aufraeumen();
    }
  });
});

/**
 * HTTP/3 bringt 0-RTT mit: Caddy nimmt Early Data über QUIC an, wenn nichts anderes eingestellt ist, und ein Angreifer
 * auf dem Weg kann sie wiederholen. Haben ändert mit einer Anfrage Buchungen oder übermittelt an ELSTER; deshalb setzt
 * jeder mitgelieferte Caddy die globale Option `servers { 0rtt off }` (Caddy ab 2.11.0,
 * https://caddyserver.com/docs/caddyfile/options#0rtt).
 */
describe("0-RTT des Caddy", () => {
  /** Abgeschaltet, und die globalen Optionen samt Kommentar gleich wie in deploy/compose.yml */
  const pruefe = (text: string) => {
    expect(teile(text).global.filter((z) => !z.startsWith("#"))).toEqual(["{", "servers {", "0rtt off", "}", "}"]);
    expect(teile(text).global).toEqual(teile(ausCompose()).global);
  };

  it("ist in deploy/compose.yml abgeschaltet", () => {
    pruefe(ausCompose());
  });

  it("ist in deploy/Caddyfile (Quadlet) abgeschaltet", () => {
    const { global } = teile(vorlage());
    // Alles aus compose.yml bis auf die schließende Klammer, danach die Ports
    expect(global.slice(0, teile(ausCompose()).global.length - 1)).toEqual(teile(ausCompose()).global.slice(0, -1));
  });

  it("ist im gemeinsamen Caddy abgeschaltet, den haben-instanzen neu anlegt", async () => {
    const t = umgebung();
    try {
      expect((await t.lauf("neu", "firma1", "firma1.example.de")).status).toBe(0);
      const caddyfile = readFileSync(join(t.basis, "proxy", "Caddyfile"), "utf8");
      pruefe(caddyfile);
      expect(teile(caddyfile).rest).toContain("import sites/*.caddy");
    } finally {
      t.aufraeumen();
    }
  });
});
