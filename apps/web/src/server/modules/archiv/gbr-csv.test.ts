import { describe, expect, it } from "vitest";
import { gbrReportCsv } from "./gbr-csv.ts";

describe("Feststellungs-CSV", () => {
  it("bewahrt genaue Verhältniszahlen und maskiert Formeln in Namen", () => {
    const csv = new TextDecoder().decode(
      gbrReportCsv({
        year: 2025,
        gewinn: -101,
        gewichtSumme: 3,
        rows: [
          { number: 1, name: '=HYPERLINK("Test")', gewicht: 1, gewinnanteil: -34, einlagen: 20, entnahmen: 0 },
          { number: 2, name: "Testperson B", gewicht: 2, gewinnanteil: -67, einlagen: 0, entnahmen: 0 },
        ],
        ohneZuordnung: { einlagen: 0, entnahmen: 10 },
      }),
    );
    expect(csv).toContain(`2025;1;"'=HYPERLINK(""Test"")";1;3;-0,34;0,20;0,00\r\n`);
    expect(csv).toContain("2025;2;Testperson B;2;3;-0,67;0,00;0,00\r\n");
    expect(csv).toContain("2025;;Ohne Zuordnung;;;;0,00;0,10\r\n");
  });
});
