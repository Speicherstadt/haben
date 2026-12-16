import { abschluss } from "@haben/core";
import { describe, expect, it } from "vitest";
import { beschlussZahlenPruefwert } from "./beschluss-pruefwert.ts";

describe("Abschlussbezug der Beschlussvorlage", () => {
  const salden = [
    { account: "0800", saldo: -2500000 },
    { account: "1200", saldo: 2500000 },
    { account: "0730", saldo: -70000 },
    { account: "0868", saldo: 70000 },
  ];
  it("erhält den Prüfwert bei anderer Reihenfolge der Posten und Konten", () => {
    const original = abschluss("SKR03", salden);
    const anders = abschluss("SKR03", [...salden].reverse());
    anders.bilanz = Object.fromEntries(Object.entries(anders.bilanz).reverse()) as typeof anders.bilanz;
    anders.guv = Object.fromEntries(Object.entries(anders.guv).reverse()) as typeof anders.guv;
    expect(beschlussZahlenPruefwert(2025, anders, "SKR03")).toBe(beschlussZahlenPruefwert(2025, original, "SKR03"));
  });
  it("erkennt geänderte Kontensalden trotz gleicher Bilanzsummen und Jahresergebnisse", () => {
    const original = abschluss("SKR03", salden);
    const anders = abschluss(
      "SKR03",
      salden.map((s) => (s.account === "0730" ? { ...s, account: "0740" } : s)),
    );
    expect(anders.aktiva).toBe(original.aktiva);
    expect(anders.passiva).toBe(original.passiva);
    expect(anders.jahresergebnis).toBe(original.jahresergebnis);
    expect(beschlussZahlenPruefwert(2025, anders, "SKR03")).not.toBe(beschlussZahlenPruefwert(2025, original, "SKR03"));
  });
});
