import { describe, expect, it } from "vitest";
import { isKapitalgesellschaft, ownerLabels, privatZulaessig, RECHTSFORM_KEYS } from "./rechtsform.ts";

describe("Rechtsform", () => {
  it("kennt einen Privatanteil im Einzelunternehmen einschließlich e.K. und in der GbR (#1975, #639, #677)", () => {
    expect(RECHTSFORM_KEYS.filter(privatZulaessig)).toEqual(["einzelunternehmen", "ek", "gbr"]);
  });

  it("GmbH und UG sind Kapitalgesellschaften, Einzelunternehmen und GbR nicht", () => {
    expect(RECHTSFORM_KEYS.filter(isKapitalgesellschaft)).toEqual(["gmbh", "ug"]);
  });

  it("nennt Geld vom und an den Inhaber je nach Rechtsform", () => {
    expect(ownerLabels("einzelunternehmen").bank).toBe("Privat (Entnahme oder Einlage)");
    expect(ownerLabels("gmbh").bank).toBe("Gesellschafter (Verrechnungskonto)");
    expect(ownerLabels("ug").cashOut).toBe("An den Gesellschafter");
  });
});
