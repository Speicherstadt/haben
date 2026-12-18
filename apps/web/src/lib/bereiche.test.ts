import { describe, expect, it } from "vitest";
import {
  AUSBLENDBAR,
  antwortNachAusblendung,
  ausblendungLesen,
  ausblendungNachAntworten,
  BEREICH_GRUPPEN,
  BEREICH_SCHRITTE,
  BEREICHE,
  MENUEPUNKT_WIRKUNG,
  NUR_IN_EINSTELLUNGEN,
} from "./bereiche.ts";
import { NAV_GROUPS } from "./navigation.ts";

describe("ausblendungLesen", () => {
  it("übersetzt die Fragen alter Stände in ihre Menüpunkte", () => {
    expect(ausblendungLesen(["personal", "angebote", "anlagen", "zeiteintraege", "mahnwesen"])).toEqual([
      "/angebote",
      "/anlagen",
      "/auftragsbestaetigungen",
      "/darlehen",
      "/leistungen",
      "/lieferscheine",
      "/lohn",
      "/sv-meldeportal",
      "mahnwesen",
    ]);
  });

  it("nimmt Menüpunkte und Funktionen, wie sie sind, ohne Doppelte, und lässt Unbekanntes und Festes weg", () => {
    expect(ausblendungLesen(["/kasse", "kasse", "/rechnungen", "/gibt-es-nicht", 42, "rechnungserstellung"])).toEqual(["/kasse", "rechnungserstellung"]);
  });

  it("lässt jeden ausblendbaren Wert stehen", () => {
    expect(ausblendungLesen(AUSBLENDBAR)).toEqual([...AUSBLENDBAR].sort());
  });
});

describe("antwortNachAusblendung", () => {
  it("„nein“ nur, wenn alle Menüpunkte der Frage ausgeblendet sind, offen bei einem Teil", () => {
    expect(antwortNachAusblendung("anlagen", ["/anlagen", "/darlehen"])).toBe(false);
    expect(antwortNachAusblendung("anlagen", ["/darlehen"])).toBeUndefined();
    expect(antwortNachAusblendung("anlagen", ["/kasse"])).toBe(true);
  });
});

describe("ausblendungNachAntworten", () => {
  it("„nein“ blendet alle Menüpunkte der Frage aus, „ja“ zeigt sie, ohne Antwort bleibt die Auswahl einzelner Punkte", () => {
    const vorher = ["/darlehen", "/kasse", "/ueberweisungen"];
    expect(ausblendungNachAntworten(vorher, { personal: false, kasse: true })).toEqual(["/darlehen", "/lohn", "/sv-meldeportal", "/ueberweisungen"]);
  });

  it("übersetzt dabei alte Stände", () => {
    expect(ausblendungNachAntworten(["angebote"], { kasse: false })).toEqual(["/angebote", "/auftragsbestaetigungen", "/kasse", "/lieferscheine"]);
  });
});

describe("Fragen der Einrichtung und Einstellungen › Bereiche", () => {
  const gefragt: string[] = BEREICHE.flatMap((b) => [...b.ausblenden]);

  it("jeder ausblendbare Menüpunkt hat eine Frage oder steht bewusst nur in den Einstellungen", () => {
    const offen = AUSBLENDBAR.filter((s) => !gefragt.includes(s) && !(NUR_IN_EINSTELLUNGEN as readonly string[]).includes(s));
    expect(offen).toEqual([]);
  });

  it("fragt keinen Menüpunkt doppelt und nennt in den Ausnahmen nur ausblendbare, die keine Frage haben", () => {
    expect(new Set(gefragt).size).toBe(gefragt.length);
    for (const s of NUR_IN_EINSTELLUNGEN) {
      expect(AUSBLENDBAR).toContain(s);
      expect(gefragt).not.toContain(s);
    }
  });

  it("eine Frage nur für Einzelunternehmen blendet nur Menüpunkte aus, die es nur dort gibt", () => {
    const links = new Map(NAV_GROUPS.flatMap((g) => g.links.map((l) => [l.to, l] as const)));
    for (const b of BEREICHE.filter((b) => "nurEinzelunternehmen" in b)) {
      for (const s of b.ausblenden) expect(links.get(s)?.nurEinzelunternehmen).toBe(true);
    }
  });

  it("jeder Abschnitt steht in genau einem Schritt, in der Reihenfolge der Abschnitte", () => {
    expect(BEREICH_SCHRITTE.flatMap((schritt) => schritt.gruppen)).toEqual([...BEREICH_GRUPPEN]);
  });

  it("die Wirkung steht nur an ausblendbaren Menüpunkten", () => {
    for (const s of Object.keys(MENUEPUNKT_WIRKUNG)) expect(AUSBLENDBAR).toContain(s);
  });
});
