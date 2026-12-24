import { describe, expect, it } from "vitest";
import { kostenNachWechsel, kostenstellenDesProfils } from "./marken-kostenstellen.ts";

const vorgabe = (defaultKost1Id: string | null, defaultKost2Id: string | null = null) => ({ defaultKost1Id, defaultKost2Id });
const KEINE = vorgabe(null);
const FIRMA = { id: "firma", isDefault: true, ...KEINE };
const STUDIO = { id: "studio", isDefault: false, ...vorgabe("kost-studio", "team-studio") };
const profile = [FIRMA, STUDIO];

describe("Kostenstellen des Markenprofils (#245)", () => {
  it("kommen vom gewählten Profil, ohne Wahl vom Standardprofil, und fehlen ohne Profile", () => {
    expect(kostenstellenDesProfils(profile, "studio")).toEqual(vorgabe("kost-studio", "team-studio"));
    expect(kostenstellenDesProfils(profile, null)).toEqual(KEINE);
    expect(kostenstellenDesProfils(profile, "")).toEqual(KEINE);
    expect(kostenstellenDesProfils([{ ...FIRMA, defaultKost2Id: "team-firma" }, STUDIO], "")).toEqual(vorgabe(null, "team-firma"));
    expect(kostenstellenDesProfils([], "studio")).toEqual(KEINE);
  });

  it("gelten nicht für eine Anzahlung, wohl aber für Teilleistung und Schlussrechnung", () => {
    expect(kostenstellenDesProfils(profile, "studio", { variant: "abschlag", advanceType: "anzahlung" })).toEqual(KEINE);
    // Ohne Angabe ist ein Abschlag eine Anzahlung (draftValues)
    expect(kostenstellenDesProfils(profile, "studio", { variant: "abschlag" })).toEqual(KEINE);
    for (const art of [{ variant: "abschlag", advanceType: "teilleistung" } as const, { variant: "schluss", advanceType: "anzahlung" } as const]) {
      expect(kostenstellenDesProfils(profile, "studio", art)).toEqual(vorgabe("kost-studio", "team-studio"));
    }
  });

  it("wechseln mit dem Profil samt den Positionen, die ihm folgten, hin und zurück", () => {
    const ohne = { ...KEINE, lines: [{ kost1Id: null, kost2Id: null }, {}, { kost1Id: "projekt", kost2Id: null }] };
    const studio = {
      ...vorgabe("kost-studio", "team-studio"),
      lines: [{ kost1Id: "kost-studio", kost2Id: "team-studio" }, {}, { kost1Id: "projekt", kost2Id: "team-studio" }],
    };
    expect(kostenNachWechsel(ohne, KEINE, STUDIO)).toEqual(studio);
    expect(kostenNachWechsel(studio, STUDIO, KEINE)).toEqual(ohne);
  });

  it("lassen eine selbst gewählte Vorgabe und eine bewusst leere Position stehen", () => {
    const verlag = vorgabe("kost-verlag");
    const eigen = { ...vorgabe("projekt"), lines: [{ kost1Id: "projekt" }, { kost1Id: null }] };
    expect(kostenNachWechsel(eigen, vorgabe("kost-studio"), verlag)).toEqual(eigen);
    expect(kostenNachWechsel(eigen, KEINE, verlag)).toEqual(eigen);
    const bewusstOhne = { ...vorgabe("kost-studio"), lines: [{ kost1Id: null }] };
    expect(kostenNachWechsel(bewusstOhne, vorgabe("kost-studio"), verlag)).toEqual({ ...verlag, lines: [{ kost1Id: null }] });
  });

  it("wechseln an einer Position der bisherigen Marke auch, wenn die Vorgabe für neue Positionen eine eigene ist", () => {
    const rechnung = { ...vorgabe("projekt"), lines: [{ kost1Id: "kost-studio" }, { kost1Id: "projekt" }] };
    expect(kostenNachWechsel(rechnung, vorgabe("kost-studio"), vorgabe("kost-verlag"))).toEqual({
      ...vorgabe("projekt"),
      lines: [{ kost1Id: "kost-verlag" }, { kost1Id: "projekt" }],
    });
  });

  it("wechseln je Feld für sich: Eine eigene KOST1, etwa ein Fahrzeug, hält die KOST2 der Marke nicht auf", () => {
    const rechnung = { ...vorgabe("fahrzeug", "team-studio"), lines: [{ kost1Id: "fahrzeug", kost2Id: "team-studio" }] };
    expect(kostenNachWechsel(rechnung, vorgabe(null, "team-studio"), vorgabe(null, "team-verlag"))).toEqual({
      ...vorgabe("fahrzeug", "team-verlag"),
      lines: [{ kost1Id: "fahrzeug", kost2Id: "team-verlag" }],
    });
  });
});
