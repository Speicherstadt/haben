import { describe, expect, it } from "vitest";
import { OSS_SAETZE, ossSaetze } from "../../packages/core/src/oss-saetze.ts";
import { antwort, nachgestellt, netzwerkfehler } from "./nachgestellt.ts";
import { anfrage, pruefeOssSaetze, saetzeAusAntwort, TEDB_URL } from "./oss-saetze.ts";

const HEUTE = new Date("2026-12-30T08:00:00Z");
const LAENDER = Object.keys(OSS_SAETZE);

/** Ein Eintrag der Antwort, gekürzt auf die ausgewerteten Felder (Abruf vom 30.12.2026) */
const eintrag = (land: string, art: "STANDARD" | "REDUCED", satz: number, zusatz = "") =>
  `<vatRateResults><memberState>${land}</memberState><type>${art}</type><rate><type>DEFAULT</type><value>${satz}</value></rate><situationOn>2027-01-29+01:00</situationOn>${zusatz}</vatRateResults>`;
const huelle = (...eintraege: string[]) => `<env:Envelope><env:Body>${eintraege.join("")}</env:Body></env:Envelope>`;

/** Antwort mit den Sätzen aus dem Repo, je Land änderbar */
const wieHinterlegt = (aendern: Record<string, readonly number[]> = {}) =>
  huelle(
    ...LAENDER.flatMap((land) =>
      (aendern[land] ?? ossSaetze(land, "2027-01-29")).map((satz, i) => eintrag(land === "GR" ? "EL" : land, i === 0 ? "STANDARD" : "REDUCED", satz / 100)),
    ),
  );

describe("Steuersätze der EU-Länder", () => {
  it("liest den Normalsatz zuerst, ohne 0 %, regionale Sätze und die Kanaren", () => {
    const saetze = saetzeAusAntwort(
      huelle(
        eintrag("ES", "REDUCED", 4),
        eintrag("ES", "REDUCED", 10),
        eintrag("ES", "REDUCED", 10),
        eintrag("ES", "STANDARD", 7, "<comment>VAT - Canary Islands - </comment>"),
        eintrag("ES", "STANDARD", 21),
        eintrag("EL", "STANDARD", 24),
        eintrag("EL", "REDUCED", 0),
        eintrag("EL", "REDUCED", 17, "<category><identifier>REGION</identifier></category>"),
      ),
    );
    expect(Object.fromEntries(saetze)).toEqual({ ES: [2100, 1000, 400], GR: [2400] });
  });

  it("fragt alle Länder für den Stand in 30 Tagen, Griechenland als EL", async () => {
    const holen = nachgestellt({ [TEDB_URL]: antwort(200, wieHinterlegt()) });
    expect(await pruefeOssSaetze(LAENDER, HEUTE, holen)).toEqual({ befunde: [], warnungen: [] });
    expect(holen.aufrufe[0]?.init).toMatchObject({ method: "POST", body: anfrage(LAENDER, "2027-01-29") });
    expect(anfrage(["GR"], "2027-01-29")).toContain("<t:isoCode>EL</t:isoCode>");
  });

  it("meldet einen geänderten Satz mit Land, neuem und hinterlegtem Stand", async () => {
    const e = await pruefeOssSaetze(LAENDER, HEUTE, nachgestellt({ [TEDB_URL]: antwort(200, wieHinterlegt({ DK: [2600], FI: [2550, 1350] })) }));
    expect(e.warnungen).toEqual([]);
    expect(e.befunde.map((b) => [b.schluessel, b.titel])).toEqual([["oss-saetze", "Umsatzsteuersätze der EU-Länder: 2 Länder geändert"]]);
    expect(e.befunde[0]!.text).toContain("- DK: 26 % (Haben: 25 %)\n- FI: 25,5 %, 13,5 % (Haben: 25,5 %, 13,5 %, 10 %)");
  });

  it("warnt nur, wenn der Dienst nicht antwortet oder ein Land fehlt", async () => {
    const weg = await pruefeOssSaetze(LAENDER, HEUTE, nachgestellt({ [TEDB_URL]: netzwerkfehler }));
    expect(weg).toEqual({ befunde: [], warnungen: [`Steuersätze der EU-Länder: ${TEDB_URL} nicht erreichbar (Connection reset by peer)`] });
    const leer = await pruefeOssSaetze(["AT", "SE"], HEUTE, nachgestellt({ [TEDB_URL]: antwort(200, huelle(eintrag("AT", "STANDARD", 20))) }));
    expect(leer).toEqual({ befunde: [], warnungen: [`Steuersätze der EU-Länder: Antwort von ${TEDB_URL} ohne Normalsatz für SE`] });
  });
});
