import { addDays, germanDay } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatDate } from "../lib/format.ts";
import { VertragsTabelle } from "./VertragsTabelle.tsx";

type Zeile = Parameters<typeof VertragsTabelle>[0]["zeilen"][number];

const inTagen = (n: number) => addDays(germanDay(new Date()), n);
const zeile = (felder: Partial<Zeile> = {}): Zeile => ({
  id: "a",
  name: "Software",
  unterName: "Cloudwerk GmbH",
  recurrence: "P1Y",
  betrag: 588_00,
  monat: 49_00,
  nextDate: "2027-05-01",
  endDate: null,
  endetBald: false,
  kuendigung: null,
  ...felder,
});
/** Die letzte Zelle der Zeile: Ende oder Kündigung */
const ende = (felder: Partial<Zeile>) =>
  /<td class="(vertrag-ende[^"]*)"[^>]*>(.*?)<\/td>/s.exec(
    renderToStaticMarkup(createElement(VertragsTabelle, { name: "Ausgaben", zeilen: [zeile(felder)], link: (z) => z.name })),
  )!;

describe("Spalte „Ende“ mit Kündigungstermin (#4050)", () => {
  const kuendigung = { kuendigenBis: inTagen(31), vertragsende: "2099-04-30", erledigt: false };

  it("ohne Laufzeit bleibt sie, wie sie war", () => {
    expect(ende({})[1]).toBe("vertrag-ende vertrag-ohne-ende");
    expect(ende({})[2]).not.toContain("status");
    expect(ende({ endDate: "2099-01-31" })[2]).toContain("31.01.2099");
  });

  it("nennt Kündigungstag und Vertragsende, auch neben einem späteren Ende", () => {
    for (const endDate of [null, "2099-12-31"]) {
      const [, klasse, html] = ende({ endDate, kuendigung });
      expect(klasse).toBe("vertrag-ende vertrag-kuendigung");
      expect(html).toContain(`Kündigen bis ${formatDate(kuendigung.kuendigenBis)}`);
      expect(html).toContain("Vertragsende 30.04.2099");
      expect(html).toContain("status-neutral");
    }
  });

  it("in den letzten 30 Tagen fällt sie auf, abgehakt nicht mehr", () => {
    expect(ende({ kuendigung: { ...kuendigung, kuendigenBis: inTagen(30) } })[2]).toContain("status-warn");
    const abgehakt = ende({ kuendigung: { ...kuendigung, kuendigenBis: inTagen(30), erledigt: true } })[2];
    expect(abgehakt).toContain("Kündigung abgehakt");
    expect(abgehakt).not.toContain("status-warn");
  });
});
