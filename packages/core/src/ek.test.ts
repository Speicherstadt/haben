import { describe, expect, it } from "vitest";
import { legalInfo, legalInfoGaps, nameShowsLegalForm, type LegalInfoSource } from "./geschaeftsbrief.ts";
import { isKapitalgesellschaft, ownerLabels, privatZulaessig, RECHTSFORMEN, type Rechtsform } from "./rechtsform.ts";
import { ownerAccount } from "./inhaberkonto.ts";
import { directBookingsFor } from "./direktbuchung.ts";
import { legalFooterIssues, legalInFooter } from "./footer-legal.ts";

const ek = "ek" as Rechtsform;
const firma: LegalInfoSource = {
  name: "Mustermann Werkzeug e.K.",
  rechtsform: ek,
  sitz: "Bremen",
  ort: "Hamburg",
  registergericht: "Amtsgericht Bremen",
  registernummer: "HRA 12345",
  geschaeftsfuehrer: "Alter Geschäftsführer",
  aufsichtsratVorsitz: "Alter Vorsitzender",
};

describe("Eingetragene Kaufleute (§ 19, § 37a HGB)", () => {
  it("sind eine eigene Auswahl mit unveränderten Privatkonten und Privatanteilen", () => {
    expect(RECHTSFORMEN).toHaveProperty("ek");
    expect(isKapitalgesellschaft(ek)).toBe(false);
    expect(privatZulaessig(ek)).toBe(true);
    expect(ownerLabels(ek)).toEqual(ownerLabels("einzelunternehmen"));
    expect(directBookingsFor(ek)).toContain("spende");
    for (const rahmen of ["SKR03", "SKR04"] as const) {
      for (const richtung of ["einlage", "entnahme"] as const) {
        expect(ownerAccount(rahmen, ek, richtung)).toBe(ownerAccount(rahmen, "einzelunternehmen", richtung));
      }
    }
  });
  it.each(["e.K.", "e.Kfm.", "e.Kfr.", "eingetragener Kaufmann", "eingetragene Kauffrau"])(
    "übernimmt die registrierte Firma mit %s ohne doppelten Zusatz",
    (zusatz) => {
      const source = { ...firma, name: `Mustermann Werkzeug ${zusatz}` };
      expect(nameShowsLegalForm(source.name, ek)).toBe(true);
      expect(legalInfo(source)).toMatchObject({ seat: "Bremen", registerCourt: "Amtsgericht Bremen", registerNumber: "HRA 12345", managingDirectors: [] });
      expect(legalInfo(source)?.legalForm).toBeUndefined();
      expect(legalInfo(source)?.supervisoryBoardChair).toBeUndefined();
      expect(legalInfoGaps(source)).toEqual([]);
    },
  );
  it("meldet fehlende Registerangaben und den Rechtsformzusatz, verlangt aber keine Geschäftsführung", () => {
    expect(nameShowsLegalForm("Mustermann Werkzeug", ek)).toBe(false);
    const gaps = legalInfoGaps({ ...firma, name: "Mustermann Werkzeug", sitz: "", ort: "", registergericht: "", registernummer: "" });
    expect(gaps.join(" ")).toMatch(/Rechtsformzusatz/);
    expect(gaps.join(" ")).toMatch(/Handelsniederlassung/);
    expect(gaps.join(" ")).toMatch(/Registergericht/);
    expect(gaps.join(" ")).toMatch(/Registernummer/);
    expect(gaps.join(" ")).not.toMatch(/Geschäftsführer/);
  });
  it.each(["eingetragene Kaufmann", "eingetragener Kauffrau"])("erkennt den vertippten Zusatz %s nicht als Registerbezeichnung", (zusatz) => {
    expect(nameShowsLegalForm(`Mustermann ${zusatz}`, ek)).toBe(false);
  });
  it("erkennt vollständige eigene Fußzeilen ohne Geschäftsführung und schützt vor fehlenden Angaben oder fünf Spalten", () => {
    const komplett = ["{firma}", "{rechtsform}\n{sitz}\n{registergericht}\n{registernummer}"];
    expect(legalInFooter(komplett, legalInfo(firma))).toBe(true);
    expect(legalFooterIssues(komplett, { kapitalgesellschaft: false, soleTrader: true, legalAsColumn: true })).toEqual([]);
    expect(legalFooterIssues(["{registergericht}"], { kapitalgesellschaft: false, soleTrader: true, legalAsColumn: true }).join()).toMatch(/§ 37a HGB/);
    expect(legalFooterIssues(["a", "b", "c", "d"], { kapitalgesellschaft: false, soleTrader: true, legalAsColumn: true }).join()).toMatch(/Spalten/);
  });
});
