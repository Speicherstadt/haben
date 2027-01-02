import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anstehendes } from "./anstehend.ts";
import { ladeKonfiguration, type PortalConfig } from "./env.ts";
import { portal } from "./server.ts";
import { auswahlAus, listenAbdruck, SITZUNG_COOKIE, signieren } from "./sitzung.ts";

/*
 * Überfällige Rechnungen und nächste Frist je Firma (#4220) aus PORTAL_ANSTEHEND_FILE: ab Werk aus, nur für die Firmen der
 * eigenen Inhaber-Gruppen, höchstens einen Tag alt, und nie ein Grund, die Firmen nicht zu zeigen.
 */

const NORD = "https://nord.example.de";
const SUED = "https://sued.example.de";
const WEST = "https://west.example.de";
/** Dienstag, 5. Januar 2027, 14:20 in Deutschland */
const JETZT = Date.parse("2027-01-05T13:20:00Z");
const VORANMELDUNG = { name: "Umsatzsteuer-Voranmeldung Dezember 2026", tag: "2027-01-11" };
const angabe = (mehr: object = {}) => ({ stand: "2027-01-05T13:00:00.000Z", ueberfaelligeRechnungen: 3, naechsteFrist: VORANMELDUNG, ...mehr });

const ordner = { pfad: "" };
const datei = () => join(ordner.pfad, "firmen.json");
const schreibe = (inhalt: unknown) => writeFileSync(datei(), typeof inhalt === "string" ? inhalt : JSON.stringify(inhalt));

beforeEach(() => {
  ordner.pfad = mkdtempSync(join(tmpdir(), "haben-anstehend-"));
});
afterEach(() => rmSync(ordner.pfad, { recursive: true, force: true }));

const umgebung = (mehr: Record<string, string> = {}) => ({
  PORTAL_URL: "http://localhost:3116",
  PORTAL_SECRET: "portal-test-secret-mindestens-32-zeichen",
  PORTAL_FIRMEN: `Studio Nord|${NORD}|haben-nord-inhaber;Werkstatt Süd|${SUED}|haben-sued-inhaber;Atelier West|${WEST}|haben-west-inhaber`,
  // Auf diesem Port antwortet niemand; die Seite braucht den Anmeldedienst nur für die Abmeldung
  OIDC_ISSUER: "http://127.0.0.1:9",
  OIDC_CLIENT_ID: "haben",
  OIDC_CLIENT_SECRET: "secret",
  ...mehr,
});

function konfiguration(mehr: Record<string, string> = {}): PortalConfig {
  const geladen = ladeKonfiguration(umgebung(mehr));
  if ("fehler" in geladen) throw new Error(geladen.fehler.join("; "));
  return geladen.config;
}

/** Das Cookie wie nach der Anmeldung einer Person in den Inhaber-Gruppen der Firmen mit diesen Adressen */
function cookie(config: PortalConfig, adressen: string[], jetzt = JETZT): string {
  const auswahl = auswahlAus(config.firmen.map((f) => adressen.includes(f.url)));
  const sitzung = { sub: "i", anzeige: "i@example.de", auswahl, liste: listenAbdruck(config.firmen) };
  return `${SITZUNG_COOKIE}=${signieren(config.secret, { typ: "sitzung", sitzung }, jetzt + 60_000)}`;
}

/** Die Seite einer Person mit diesen Firmen, dazu alles, was ins Log ging */
async function seiteMit(adressen: string[], { eingeschaltet = true, jetzt = JETZT } = {}) {
  const config = konfiguration(eingeschaltet ? { PORTAL_ANSTEHEND_FILE: datei() } : {});
  const log: string[] = [];
  const angaben = anstehendes(config.anstehendDatei, (text) => log.push(text));
  await angaben.pruefen();
  const handler = portal(config, () => jetzt, undefined, angaben.stand);
  const antwort = await handler(new Request("http://localhost:3116/", { headers: { cookie: cookie(config, adressen, jetzt) } }));
  expect(antwort.status).toBe(200);
  return { html: await antwort.text(), log, angaben };
}

/** Die Zeilen unter dem Namen einer Firma */
function zeilenVon(html: string, firma: string): string[] {
  const zeile = html.split("<li>").find((teil) => teil.includes(`>${firma}</span>`)) ?? "";
  return [...zeile.matchAll(/<span class="firma-(?:angabe|warnung)">([^<]*)<\/span>/g)].map((m) => m[1]!);
}

describe("Angaben auf der Kachel", () => {
  it("nennt überfällige Rechnungen, die nächste Frist mit Tag und den Stand", async () => {
    schreibe({ [NORD]: angabe(), [SUED]: angabe({ ueberfaelligeRechnungen: 1, naechsteFrist: null }) });
    const { html, log } = await seiteMit([NORD, SUED]);
    expect(zeilenVon(html, "Studio Nord")).toEqual([
      "3 Rechnungen überfällig",
      "Nächste Frist am 11.01.2027: Umsatzsteuer-Voranmeldung Dezember 2026",
      "Stand 14:00",
    ]);
    expect(zeilenVon(html, "Werkstatt Süd")).toEqual(["1 Rechnung überfällig", "Stand 14:00"]);
    expect(log).toEqual([]);
  });

  it("sagt auch, wenn nichts ansteht, damit man es von fehlenden Angaben unterscheiden kann", async () => {
    schreibe({ [NORD]: angabe({ ueberfaelligeRechnungen: 0, naechsteFrist: null }) });
    const { html } = await seiteMit([NORD, SUED]);
    expect(zeilenVon(html, "Studio Nord")).toEqual(["Nichts überfällig, keine Frist offen", "Stand 14:00"]);
    expect(zeilenVon(html, "Werkstatt Süd")).toEqual([]);
  });

  it("nennt eine Frist ab dem Tag danach überfällig, nach deutscher Zeit", async () => {
    const naechsteFrist = { name: "Einspruch gegen einen Bescheid", tag: "2027-01-11" };
    schreibe({ [NORD]: angabe({ stand: "2027-01-11T22:00:00Z", ueberfaelligeRechnungen: 0, naechsteFrist }) });
    const am = async (zeit: string) => zeilenVon((await seiteMit([NORD, SUED], { jetzt: Date.parse(zeit) })).html, "Studio Nord")[0];
    expect(await am("2027-01-11T22:30:00Z")).toBe("Nächste Frist am 11.01.2027: Einspruch gegen einen Bescheid");
    expect(await am("2027-01-11T23:30:00Z")).toBe("Frist vom 11.01.2027 überfällig: Einspruch gegen einen Bescheid");
  });

  it("nennt beim Stand von gestern den Tag und blendet Angaben aus, die älter als 24 Stunden sind", async () => {
    schreibe({
      [NORD]: angabe({ stand: "2027-01-04T13:20:00Z" }),
      [SUED]: angabe({ stand: "2027-01-04T13:19:59Z" }),
      [WEST]: angabe({ stand: "2027-01-07T13:20:00Z" }),
    });
    const { html } = await seiteMit([NORD, SUED, WEST]);
    expect(zeilenVon(html, "Studio Nord").at(-1)).toBe("Stand 04.01.2027, 14:20");
    expect(zeilenVon(html, "Werkstatt Süd")).toEqual([]);
    // Ein Stand aus der Zukunft, etwa durch eine falsch gehende Uhr, gälte sonst für immer
    expect(zeilenVon(html, "Atelier West")).toEqual([]);
  });

  it("der Link liest erst den Namen der Firma, dann durch Leerzeichen getrennt die Angaben", async () => {
    schreibe({ [NORD]: angabe({ naechsteFrist: null }) });
    const { html } = await seiteMit([NORD, SUED]);
    const link = /<a class="firma" href="https:\/\/nord\.example\.de\/login\?anmelden=sso">(.*?)<\/a>/.exec(html)?.[1] ?? "";
    const text = link.replace(/<span class="firma-zeichen[^>]*>.*?<\/span>/, "").replace(/<[^>]+>/g, "");
    expect(text).toBe("Studio Nord 3 Rechnungen überfällig Stand 14:00");
  });

  it("escapt den Namen der Frist", async () => {
    schreibe({ [NORD]: angabe({ naechsteFrist: { name: '<img src=x onerror="alert(1)">', tag: "2027-01-11" } }) });
    const { html } = await seiteMit([NORD, SUED]);
    expect(html).toContain("Nächste Frist am 11.01.2027: &lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain("<img src=x");
  });
});

describe("Wer die Angaben sieht", () => {
  it("nur Inhaber der Firma: Angaben und Namen der übrigen Firmen stehen nicht im HTML", async () => {
    schreibe({
      [NORD]: angabe({ ueberfaelligeRechnungen: 3 }),
      [SUED]: angabe({ ueberfaelligeRechnungen: 41, naechsteFrist: { name: "Gewerbesteuererklärung 2025", tag: "2027-02-28" } }),
      [WEST]: angabe({ ueberfaelligeRechnungen: 1, naechsteFrist: null }),
    });
    const { html } = await seiteMit([NORD, WEST]);
    expect(html).toContain("3 Rechnungen überfällig");
    expect(html).toContain("1 Rechnung überfällig");
    for (const fremd of ["Werkstatt", "sued.example.de", "41", "Gewerbesteuer", "28.02.2027"]) expect(html).not.toContain(fremd);
  });

  it("ohne gültige Sitzung niemand", async () => {
    schreibe({ [NORD]: angabe() });
    const config = konfiguration({ PORTAL_ANSTEHEND_FILE: datei() });
    const angaben = anstehendes(config.anstehendDatei, () => {});
    await angaben.pruefen();
    const handler = portal(config, () => JETZT, undefined, angaben.stand);
    const antwort = await handler(new Request("http://localhost:3116/"));
    expect(antwort.status).toBe(303);
    expect(await antwort.text()).toBe("");
  });
});

describe("Ab Werk aus und bei Fehlern wie bisher", () => {
  it("ohne PORTAL_ANSTEHEND_FILE zeigt die Seite dasselbe wie ohne Angaben, auch wenn die Datei da ist", async () => {
    schreibe({ [NORD]: angabe() });
    const aus = await seiteMit([NORD, SUED], { eingeschaltet: false });
    schreibe({});
    const leer = await seiteMit([NORD, SUED]);
    expect(aus.html).toBe(leer.html);
    expect(aus.html).toContain('<a class="firma" href="https://nord.example.de/login?anmelden=sso"><span class="firma-zeichen"');
    expect([...aus.log, ...leer.log]).toEqual([]);
  });

  it.each([
    ["fehlt", () => rmSync(datei(), { force: true }), "nicht lesbar (ENOENT)"],
    ["leer", () => schreibe(""), "kein gültiges JSON"],
    ["mitten im Schreiben", () => schreibe(`{"${NORD}":{"stand":"2027-01-05T13`), "kein gültiges JSON"],
    ["eine Liste", () => schreibe([angabe()]), "kein Objekt mit einer Angabe je Adresse"],
    ["ohne Adresse", () => schreibe({ "Rheinpixel GmbH": angabe() }), "ein Eintrag nennt keine gültige Adresse"],
    ["ohne Stand", () => schreibe({ [NORD]: { ueberfaelligeRechnungen: 3, naechsteFrist: null } }), `${NORD}: stand`],
    ["Stand ohne Zeitzone", () => schreibe({ [NORD]: angabe({ stand: "2027-01-05T14:00:00" }) }), `${NORD}: stand`],
    ["Anzahl als Text", () => schreibe({ [NORD]: angabe({ ueberfaelligeRechnungen: "Rheinpixel GmbH" }) }), `${NORD}: ueberfaelligeRechnungen`],
    ["negative Anzahl", () => schreibe({ [NORD]: angabe({ ueberfaelligeRechnungen: -1 }) }), `${NORD}: ueberfaelligeRechnungen`],
    ["Tag, den es nicht gibt", () => schreibe({ [NORD]: angabe({ naechsteFrist: { name: "Frist", tag: "2027-02-30" } }) }), `${NORD}: naechsteFrist.tag`],
    [
      "Name mit Zeilenumbruch",
      () => schreibe({ [NORD]: angabe({ naechsteFrist: { name: "Rheinpixel\nGmbH", tag: "2027-01-11" } }) }),
      `${NORD}: naechsteFrist.name`,
    ],
    ["langer Name", () => schreibe({ [NORD]: angabe({ naechsteFrist: { name: "x".repeat(121), tag: "2027-01-11" } }) }), `${NORD}: naechsteFrist.name`],
    ["zu groß", () => schreibe(JSON.stringify({ [NORD]: angabe() }).padEnd(5_000_001)), "größer als 5 MB"],
  ])("Datei %s: die Firmen stehen ohne Angaben da, der Fehler einmal im Log und ohne Inhalt der Datei", async (_fall, stoeren, fehler) => {
    schreibe({ [NORD]: angabe(), [SUED]: angabe() });
    stoeren();
    const { html, log, angaben } = await seiteMit([NORD, SUED]);
    await angaben.pruefen();
    expect(html).toContain("Studio Nord");
    expect(html).toContain("Werkstatt Süd");
    expect(html).not.toContain("Stand ");
    expect(log).toEqual([expect.stringContaining(`${datei()}: ${fehler}`)]);
    expect(log[0]).not.toContain("Rheinpixel");
  });

  it("nimmt null für eine Firma ohne Angaben an, wie haben status sie vor der Einrichtung ausgibt", async () => {
    schreibe({ [NORD]: null, [SUED]: angabe() });
    const { html, log } = await seiteMit([NORD, SUED]);
    expect(zeilenVon(html, "Studio Nord")).toEqual([]);
    expect(zeilenVon(html, "Werkstatt Süd")).toHaveLength(3);
    expect(log).toEqual([]);
  });

  it("lässt nur den fehlerhaften Eintrag weg, die übrigen Firmen behalten ihre Angaben", async () => {
    schreibe({
      [NORD]: angabe({ ueberfaelligeRechnungen: "Rheinpixel GmbH" }),
      [SUED]: angabe(),
      "Rheinpixel GmbH": angabe(),
      [WEST]: angabe({ stand: "gestern" }),
    });
    const { html, log } = await seiteMit([NORD, SUED, WEST]);
    expect(zeilenVon(html, "Studio Nord")).toEqual([]);
    expect(zeilenVon(html, "Werkstatt Süd")).toHaveLength(3);
    expect(log).toEqual([
      `Firmenportal: ${datei()}: ${NORD}: ueberfaelligeRechnungen fehlt oder ist ungültig; ein Eintrag nennt keine gültige Adresse; ${WEST}: stand fehlt oder ist ungültig. Betroffene Firmen stehen ohne Rechnungen und Fristen da.`,
    ]);
  });

  it("behält nur die bekannten Felder: Was sonst in der Datei steht, erreicht die Seite nicht", async () => {
    schreibe({ [NORD]: angabe({ summe: 119_00, kunde: "Rheinpixel GmbH" }) });
    const { html, angaben } = await seiteMit([NORD, SUED]);
    expect(html).not.toContain("Rheinpixel");
    expect(Object.keys(angaben.stand().get(NORD)!).sort()).toEqual(["naechsteFrist", "stand", "ueberfaelligeRechnungen"]);
  });

  it("übernimmt eine berichtigte Datei wieder und blendet bei einem späteren Fehler alles aus", async () => {
    const log: string[] = [];
    const angaben = anstehendes(datei(), (text) => log.push(text));
    await angaben.pruefen();
    schreibe({ [NORD]: angabe() });
    await angaben.pruefen();
    expect(angaben.stand().size).toBe(1);
    schreibe("{");
    await angaben.pruefen();
    expect(angaben.stand().size).toBe(0);
    expect(log).toHaveLength(3);
    expect(log[1]).toContain("wieder gelesen");
  });
});

describe("im gestarteten Firmenportal (main.ts)", () => {
  /** Ein Port, der gerade frei ist: main.ts nennt bei PORT=0 nicht, welchen es bekam */
  const freierPort = () =>
    new Promise<number>((fertig) => {
      const server = createServer().listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        server.close(() => fertig(port));
      });
    });

  it("startet ohne die Datei und zeigt die Angaben, sobald sie da ist", { timeout: 30_000 }, async () => {
    const log = { text: "" };
    const port = await freierPort();
    const env = umgebung({ PORTAL_ANSTEHEND_FILE: datei() });
    const prozess = spawn(process.execPath, [join(import.meta.dirname, "main.ts")], { env: { ...process.env, ...env, PORT: String(port) } });
    for (const strom of [prozess.stdout, prozess.stderr]) strom.on("data", (teil) => Object.assign(log, { text: log.text + teil }));
    try {
      await vi.waitFor(() => expect(log.text).toContain("nicht lesbar (ENOENT)"), { timeout: 15_000 });
      schreibe({ [NORD]: angabe({ stand: new Date().toISOString() }) });
      const config = konfiguration();
      const lade = async () =>
        (await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie: cookie(config, [NORD, SUED], Date.now()) }, redirect: "manual" })).text();
      await vi.waitFor(async () => expect(await lade()).toContain("3 Rechnungen überfällig"), { timeout: 12_000, interval: 300 });
    } finally {
      prozess.kill();
    }
  });
});
