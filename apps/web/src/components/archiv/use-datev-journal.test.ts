import { expect, it } from "vitest";
import { offeneDesAnbieters } from "./use-datev-journal.ts";

it("nimmt alle offenen Rechnungen desselben Anbieters, andere und gebuchte nicht", () => {
  const rechnung = (id: number, gegenpartei: string, { text = "", gebucht = false } = {}) => ({ id, gegenpartei, text, gebucht });
  const rc = [
    rechnung(1, "Wolkenwerk Ltd."),
    rechnung(2, " wolkenwerk LTD. "),
    rechnung(3, "", { text: "Wolkenwerk Ltd." }),
    rechnung(4, "Wolkenwerk Ltd.", { gebucht: true }),
    rechnung(5, "Wolkenwerk"),
    rechnung(6, ""),
    rechnung(7, ""),
  ];
  expect(offeneDesAnbieters(rc, rc[0]!).map((b) => b.id)).toEqual([1, 2, 3]);
  expect(offeneDesAnbieters(rc, rc[5]!)).toEqual([]);
});
