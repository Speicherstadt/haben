/**
 * portal schreibt überfällige Rechnungen und nächste Frist je Instanz für das Firmenportal (#4220): nur eingeschaltet, nur die
 * bekannten Felder, und eine nicht erreichbare Instanz hält weder die übrigen auf noch verliert sie ihre Angaben.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anstehendPruefen } from "../../apps/firmenportal/src/anstehend.ts";
import { anstehendAus } from "./portal-anstehend.ts";
import { umgebung } from "./test-docker.ts";

const NORD = "https://nord.example.de";
const SUED = "https://sued.example.de";
const ANGABE = {
  stand: "2027-01-05T13:00:00.000Z",
  ueberfaelligeRechnungen: 3,
  naechsteFrist: { name: "Umsatzsteuer-Voranmeldung Dezember 2026", tag: "2027-01-11" },
};
const SSO = ["--oidc-issuer", "https://auth.example.de", "--oidc-client-id"];

describe("portal: überfällige Rechnungen und nächste Frist", () => {
  let t: ReturnType<typeof umgebung>;
  const portalDir = () => join(t.basis, "firmenportal");
  const datei = () => join(portalDir(), "anstehend", "firmen.json");
  const inhalt = () => JSON.parse(readFileSync(datei(), "utf8")) as Record<string, unknown>;
  const einschalten = (pfad = "/anstehend/firmen.json") => appendFileSync(join(portalDir(), ".env"), `\nPORTAL_ANSTEHEND_FILE=${pfad}\n`);

  beforeEach(async () => {
    t = umgebung();
    t.eingabe("geheim\n");
    for (const n of ["nord", "sued"])
      expect((await t.lauf("neu", n, `${n}.example.de`, "--nicht-starten", "--sso", ...SSO, n, "--oidc-client-secret-stdin")).status).toBe(0);
    t.docker.z.anstehend.set("nord", ANGABE);
    t.docker.z.anstehend.set("sued", { ...ANGABE, ueberfaelligeRechnungen: 0, naechsteFrist: null });
    expect((await t.lauf("portal", "portal.example.de", ...SSO, "p", "--oidc-client-secret-stdin")).status).toBe(0);
  });
  afterEach(() => t.aufraeumen());

  it("ab Werk schreibt es nichts davon und erwähnt es nicht", async () => {
    const r = await t.lauf("portal");
    expect(existsSync(join(portalDir(), "anstehend"))).toBe(false);
    expect(r.stdout).not.toMatch(/Rechnungen|Fristen/);
  });

  it("eingeschaltet stehen die Angaben je Adresse in der Datei, für den Container lesbar, ohne Neustart", async () => {
    einschalten();
    t.docker.aufrufe.length = 0;
    const r = await t.lauf("portal");
    expect(r.stderr).toBe("");
    expect(inhalt()).toEqual({ [NORD]: ANGABE, [SUED]: { ...ANGABE, ueberfaelligeRechnungen: 0, naechsteFrist: null } });
    expect(statSync(datei()).mode & 0o777).toBe(0o644);
    expect(statSync(join(portalDir(), "anstehend")).mode & 0o777).toBe(0o755);
    expect(existsSync(`${datei()}.portal-neu`)).toBe(false);
    expect(t.docker.aufrufe.filter((a) => / compose (up|restart)\b/.test(a))).toEqual([]);
    expect(r.stdout).toContain("Rechnungen und Fristen geschrieben: nord sued");
    const portal = anstehendPruefen({ text: readFileSync(datei(), "utf8") });
    expect([[...portal.angaben.keys()], portal.fehler]).toEqual([[NORD, SUED], undefined]);
  });

  it("übernimmt nur die bekannten Felder: Beträge und Namen kommen weder in die Datei noch in die Ausgabe", async () => {
    einschalten();
    t.docker.z.anstehend.set("nord", {
      ...ANGABE,
      summe: 119_00,
      kunde: "Rheinpixel GmbH",
      naechsteFrist: { ...ANGABE.naechsteFrist, detail: "Rheinpixel GmbH" },
    });
    t.docker.z.anstehend.set("sued", { ...ANGABE, ueberfaelligeRechnungen: "Rheinpixel GmbH" });
    const r = await t.lauf("portal");
    expect(inhalt()).toEqual({ [NORD]: ANGABE });
    expect(r.stdout + r.stderr).not.toContain("Rheinpixel");
    expect(r.stdout).toContain("Rechnungen und Fristen geschrieben: nord");
    expect(r.stdout).toContain(
      "Ohne Angaben zu Rechnungen und Fristen (nicht erreicht, älteres Haben, noch keine Firma oder ein Fehler, den haben status --json dort nennt): sued",
    );
  });

  it("behält die Angaben einer nicht erreichten oder gestoppten Instanz mit altem Stand und aktualisiert die übrigen", async () => {
    einschalten();
    await t.lauf("portal");
    const neu = { ...ANGABE, stand: "2027-01-05T14:00:00.000Z", ueberfaelligeRechnungen: 4 };
    t.docker.z.statusFehler.set("nord", { code: -1 });
    t.docker.z.anstehend.set("sued", neu);
    const r = await t.lauf("portal");
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("Warnung: nord nicht erreicht (haben status: Zeitüberschreitung)");
    expect(inhalt()).toEqual({ [NORD]: ANGABE, [SUED]: neu });
    t.docker.z.gestoppt.add("sued");
    await t.lauf("portal");
    expect(inhalt()).toEqual({ [NORD]: ANGABE, [SUED]: neu });
  });

  it("übernimmt den neuen Stand auch, wenn danach nur das Logo nicht zu holen ist", async () => {
    einschalten();
    t.docker.z.zeichen.set("nord", { farbe: null, logo: { format: "png", sha256: "0".repeat(64) } });
    t.docker.z.kennzeichenFehler.set("nord", 1);
    const r = await t.lauf("portal");
    expect(r.stderr).toContain("Warnung: nord nicht erreicht");
    expect(inhalt()[NORD]).toEqual(ANGABE);
  });

  it("nennt eine nie erreichte Instanz als eine ohne Angaben", async () => {
    einschalten();
    t.docker.z.statusFehler.set("nord", { code: 1 });
    const r = await t.lauf("portal");
    expect(Object.keys(inhalt())).toEqual([SUED]);
    expect(r.stdout).toContain(
      "Ohne Angaben zu Rechnungen und Fristen (nicht erreicht, älteres Haben, noch keine Firma oder ein Fehler, den haben status --json dort nennt): nord",
    );
  });

  it("lässt Angaben weg, die eine Instanz nicht mehr meldet, und die einer Firma, die nicht mehr im Firmenportal steht", async () => {
    einschalten();
    await t.lauf("portal");
    t.docker.z.anstehend.set("nord", null);
    await t.lauf("portal");
    expect(Object.keys(inhalt())).toEqual([SUED]);
    writeFileSync(datei(), JSON.stringify({ [SUED]: ANGABE, "https://alt.example.de": ANGABE }));
    t.docker.z.gestoppt.add("sued");
    await t.lauf("portal");
    expect(inhalt()).toEqual({ [SUED]: ANGABE });
  });

  it("gibt einer Instanz, die gerade nicht antwortet, nie die Angaben der Firma, die vorher ihre Adresse hatte", async () => {
    einschalten();
    await t.lauf("portal");
    const domain = (name: string, wert: string) => {
      const env = join(t.basis, name, ".env");
      writeFileSync(env, readFileSync(env, "utf8").replace(/^DOMAIN=.*$/m, `DOMAIN=${wert}`));
    };
    domain("nord", "nord-neu.example.de");
    domain("sued", "nord.example.de");
    t.docker.z.gestoppt.add("sued");
    const r = await t.lauf("portal");
    expect(r.status).toBe(0);
    expect(inhalt()).toEqual({ "https://nord-neu.example.de": ANGABE });
  });

  describe("ist die Datei nicht zu lesen oder zu schreiben, läuft der Abgleich von Farben und Logos trotzdem", () => {
    const mitNeuerFarbe = async () => {
      t.docker.z.zeichen.set("nord", { farbe: "#0F766E", logo: null });
      const r = await t.lauf("portal");
      expect(r.status).toBe(0);
      expect(readFileSync(join(portalDir(), ".env"), "utf8")).toContain("haben-nord-inhaber|#0F766E");
      return r;
    };

    it("aus: ein Verzeichnis, wo die Datei sein sollte, bleibt unbemerkt", async () => {
      mkdirSync(datei(), { recursive: true });
      expect((await mitNeuerFarbe()).stderr).toBe("");
    });

    it("an: eine nicht lesbare Datei wird ersetzt", async () => {
      einschalten();
      await t.lauf("portal");
      chmodSync(datei(), 0o000);
      expect((await mitNeuerFarbe()).stderr).toBe("");
      expect(Object.keys(inhalt())).toEqual([NORD, SUED]);
    });

    it("an: ein Verzeichnis ohne Schreibrecht gibt eine Warnung mit dem Ausweg, und nichts bleibt liegen", async () => {
      einschalten();
      // Wie das von Docker als root angelegte Verzeichnis: Das Anlegen der Datei darin scheitert
      mkdirSync(datei(), { recursive: true });
      const r = await mitNeuerFarbe();
      expect(r.stderr).toContain(`Warnung: ${datei()} nicht geschrieben (`);
      expect(r.stderr).toContain("lösche das Verzeichnis anstehend/ und rufe portal noch einmal auf");
      expect(r.stdout).not.toContain("Rechnungen und Fristen geschrieben");
      expect(existsSync(`${datei()}.portal-neu`)).toBe(false);
      rmSync(datei(), { recursive: true });
      expect((await t.lauf("portal")).stdout).toContain("Rechnungen und Fristen geschrieben: nord sued");
    });
  });

  it("ist auch bei strenger umask für den Container lesbar", async () => {
    einschalten();
    const vorher = process.umask(0o077);
    try {
      expect((await t.lauf("portal")).status).toBe(0);
    } finally {
      process.umask(vorher);
    }
    expect([statSync(join(portalDir(), "anstehend")).mode & 0o777, statSync(datei()).mode & 0o777]).toEqual([0o755, 0o644]);
  });

  it("ersetzt eine kaputte Datei, statt daran abzubrechen", async () => {
    einschalten();
    await t.lauf("portal");
    writeFileSync(datei(), "{");
    t.docker.z.gestoppt.add("nord");
    const r = await t.lauf("portal");
    expect(r.status).toBe(0);
    expect(Object.keys(inhalt())).toEqual([SUED]);
  });

  it("schreibt nichts, wenn das Firmenportal eine andere Datei liest, etwa aus einem eigenen Skript, und sagt es", async () => {
    einschalten("/firmen/anstehend.json");
    const r = await t.lauf("portal");
    expect(existsSync(datei())).toBe(false);
    expect(r.stdout).toContain("Rechnungen und Fristen nicht geschrieben: PORTAL_ANSTEHEND_FILE nennt nicht /anstehend/firmen.json");
  });
});

describe("Regeln wie im Firmenportal", () => {
  // Das Werkzeug prüft selbst, weil es ohne bun install läuft; was es schreibt, nimmt das Firmenportal an
  const mit = (mehr: object) => ({ ...ANGABE, ...mehr });
  const frist = (mehr: object) => mit({ naechsteFrist: { ...ANGABE.naechsteFrist, ...mehr } });
  it.each<[string, unknown, boolean]>([
    ["vollständig", ANGABE, true],
    ["ohne Frist", mit({ naechsteFrist: null }), true],
    ["Stand mit Abstand zu UTC", mit({ stand: "2027-01-05T14:00:00+01:00" }), true],
    ["Name mit 120 Zeichen", frist({ name: "x".repeat(120) }), true],
    ["Name mit 121 Zeichen", frist({ name: "x".repeat(121) }), false],
    ["leerer Name", frist({ name: "" }), false],
    ["Name mit Zeilenumbruch", frist({ name: "a\nb" }), false],
    ["Name mit umgekehrter Schreibrichtung", frist({ name: "a\u202Eb" }), false],
    ["Tag, den es nicht gibt", frist({ tag: "2027-02-30" }), false],
    ["Schalttag", frist({ tag: "2028-02-29" }), true],
    ["Tag mit Uhrzeit", frist({ tag: "2027-01-11T00:00:00Z" }), false],
    ["Stand ohne Zeitzone", mit({ stand: "2027-01-05T14:00:00" }), false],
    ["Stand um 24 Uhr", mit({ stand: "2027-01-05T24:00:00Z" }), false],
    ["Stand mit neun Nachkommastellen", mit({ stand: "2027-01-05T13:00:00.123456789+01:00" }), true],
    ["Stand mit endlosen Nachkommastellen", mit({ stand: `2027-01-05T13:00:00.${"0".repeat(5000)}Z` }), false],
    ["Name aus 120 Emojis, je zwei Codeeinheiten", frist({ name: "😀".repeat(120) }), true],
    ["Stand als Zahl", mit({ stand: 1_799_000_000 }), false],
    ["Stand am 30. Februar", mit({ stand: "2027-02-30T14:00:00Z" }), false],
    ["Anzahl mit Nachkommastellen", mit({ ueberfaelligeRechnungen: 1.5 }), false],
    ["negative Anzahl", mit({ ueberfaelligeRechnungen: -1 }), false],
    ["Anzahl als Text", mit({ ueberfaelligeRechnungen: "3" }), false],
    ["Frist fehlt", { stand: ANGABE.stand, ueberfaelligeRechnungen: 0 }, false],
    ["Liste", [ANGABE], false],
    ["Text", "3", false],
  ])("%s", (_fall, angabe, gueltig) => {
    const werkzeug = anstehendAus(JSON.stringify({ anstehend: angabe }));
    expect(werkzeug !== null).toBe(gueltig);
    const portal = anstehendPruefen({ text: JSON.stringify({ [NORD]: angabe }) });
    expect(portal.angaben.has(NORD)).toBe(gueltig);
    expect(portal.fehler === undefined).toBe(gueltig);
  });

  it.each(["", "{", "null", "[]", "{}", '{"anstehend":null}'])("gibt %j keine Angaben", (stdout) => {
    expect(anstehendAus(stdout)).toBeNull();
  });
});
