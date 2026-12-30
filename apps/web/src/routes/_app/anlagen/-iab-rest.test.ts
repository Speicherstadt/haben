import { describe, expect, it } from "vitest";
import { restFolgen } from "./-iab-rest.tsx";

/*
 * Rückfrage „IAB … zurücknehmen?“ (#3466): Ist die zugeordnete Anlage am Ende der Frist noch im Bau, hebt „Rest zurücknehmen“ die
 * Zuordnung mit auf. Das lässt sich nicht rückgängig machen; die Rückfrage und die Meldung danach nennen es (DESIGN.md, Rückfragen).
 */
const zuordnung = (iabId: string, name: string, entfaelltMitRest: boolean) => ({ iabId, name, entfaelltMitRest });

describe("IAB-Rest zurücknehmen: Folgen", () => {
  it("nennt die Zuordnung zu einer Anlage, die am Ende der Frist noch im Bau ist; der Satz nennt nur den Grund", () => {
    const folgen = restFolgen("iab-1", "2020", [zuordnung("iab-1", "Spezialanhänger", true), zuordnung("iab-2", "Kofferanhänger", true)]);
    expect(folgen.facts).toEqual([{ label: "Zuordnung fällt weg", value: "„Spezialanhänger“" }]);
    expect(folgen.satz).toBe("Die Anlage war am Ende der Frist noch im Bau; ihr Betrag wurde nicht hinzugerechnet.");
    expect(folgen.meldung).toBe("IAB-Rest für 2020 korrigiert, die Zuordnung zu „Spezialanhänger“ ist aufgehoben.");
  });

  it("mehrere Anlagen im Bau: Mehrzahl, Namen ohne Komma verbunden, weil Namen selbst Kommas enthalten", () => {
    const folgen = restFolgen("iab-1", "2020", [
      zuordnung("iab-1", "Anhänger 3,5 t", true),
      zuordnung("iab-1", "Kran, Typ B", true),
      zuordnung("iab-1", "Halle", true),
    ]);
    expect(folgen.facts).toEqual([{ label: "Zuordnungen fallen weg", value: "„Anhänger 3,5 t“; „Kran, Typ B“ und „Halle“" }]);
    expect(folgen.satz).toBe("Die Anlagen waren am Ende der Frist noch im Bau; ihr Betrag wurde nicht hinzugerechnet.");
    expect(folgen.meldung).toBe("IAB-Rest für 2020 korrigiert, die Zuordnungen zu „Anhänger 3,5 t“; „Kran, Typ B“ und „Halle“ sind aufgehoben.");
  });

  it("ohne solche Zuordnung bleibt es bei Betrag und Abzugsjahr", () => {
    const folgen = restFolgen("iab-1", "2020", [zuordnung("iab-1", "Spezialanhänger", false)]);
    expect(folgen).toEqual({ facts: [], satz: null, meldung: "IAB-Rest für 2020 korrigiert." });
  });
});
