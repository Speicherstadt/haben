import { describe, expect, it } from "vitest";
import { restFolgen } from "./-iab-rest.tsx";

/*
 * Rückfrage „IAB … zurücknehmen?“ (#3466): Ist für die zugeordnete Anlage nach der Frist keine Fertigstellung eingetragen, hebt
 * „Rest zurücknehmen“ die Zuordnung mit auf. Das lässt sich nicht rückgängig machen; die Rückfrage und die Meldung danach nennen es
 * (DESIGN.md, Rückfragen). Haben weiß nur, dass nichts eingetragen ist, nicht, ob die Anlage in der Frist fertig wurde.
 */
const zuordnung = (iabId: string, name: string, entfaelltMitRest: boolean) => ({ iabId, name, entfaelltMitRest });

describe("IAB-Rest zurücknehmen: Folgen", () => {
  it("nennt die Zuordnung zu einer Anlage ohne eingetragene Fertigstellung; der Satz sagt, was vorher zu tun wäre", () => {
    const folgen = restFolgen("iab-1", "2020", [zuordnung("iab-1", "Spezialanhänger", true), zuordnung("iab-2", "Kofferanhänger", true)]);
    expect(folgen.facts).toEqual([{ label: "Zuordnung fällt weg", value: "„Spezialanhänger“" }]);
    expect(folgen.satz).toBe(
      "Für die Anlage ist noch keine Fertigstellung eingetragen. Wurde sie bis zum Ende der Frist fertig, brich ab und stelle sie zuerst fertig.",
    );
    expect(folgen.meldung).toBe("IAB-Rest für 2020 korrigiert, die Zuordnung zu „Spezialanhänger“ ist aufgehoben.");
  });

  it("mehrere Anlagen im Bau: Mehrzahl, Namen ohne Komma verbunden, weil Namen selbst Kommas enthalten", () => {
    const folgen = restFolgen("iab-1", "2020", [
      zuordnung("iab-1", "Anhänger 3,5 t", true),
      zuordnung("iab-1", "Kran, Typ B", true),
      zuordnung("iab-1", "Halle", true),
    ]);
    expect(folgen.facts).toEqual([{ label: "Zuordnungen fallen weg", value: "„Anhänger 3,5 t“; „Kran, Typ B“ und „Halle“" }]);
    expect(folgen.satz).toBe(
      "Für die Anlagen ist noch keine Fertigstellung eingetragen. Wurde eine davon bis zum Ende der Frist fertig, brich ab und stelle sie zuerst fertig.",
    );
    expect(folgen.meldung).toBe("IAB-Rest für 2020 korrigiert, die Zuordnungen zu „Anhänger 3,5 t“; „Kran, Typ B“ und „Halle“ sind aufgehoben.");
  });

  it("ohne solche Zuordnung bleibt es bei Betrag und Abzugsjahr", () => {
    const folgen = restFolgen("iab-1", "2020", [zuordnung("iab-1", "Spezialanhänger", false)]);
    expect(folgen).toEqual({ facts: [], satz: null, meldung: "IAB-Rest für 2020 korrigiert." });
  });
});
