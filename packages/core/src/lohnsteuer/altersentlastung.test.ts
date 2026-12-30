import { expect, it } from "vitest";
import { mre4alte } from "./altersentlastung.ts";
import { alsText, ganzzahl } from "./dezimal.ts";

// Die Fälle mit Betrag stehen in pap.test.ts, die Zahlen der Tabelle in pap-xml.test.ts
it("nimmt ab 2058 die letzte Zeile der Tabelle, also keinen Altersentlastungsbetrag (PAP Seite 17: K = 54)", () => {
  expect([2057, 2058, 2060].map((AJAHR) => alsText(mre4alte({ ALTER1: 1, AJAHR }, ganzzahl(72_000))))).toEqual(["19", "0", "0"]);
});
