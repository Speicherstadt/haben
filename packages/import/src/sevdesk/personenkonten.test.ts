import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapSevPersonenkonten } from "./personenkonten.ts";
import type { SevAccountingContact } from "./personenkonten.ts";

const eintraege = (
  JSON.parse(readFileSync(new URL("../../test-fixtures/sevdesk/buchhaltung-1.0/accounting-contact.json", import.meta.url), "utf8")) as {
    objects: SevAccountingContact[];
  }
).objects;

describe("Personenkonten aus GET /AccountingContact (Version 1.0)", () => {
  const { konten, ohneKontakt } = mapSevPersonenkonten(eintraege);

  it("nimmt je Kontakt Debitor oder Kreditor als Zahl", () => {
    expect(konten).toEqual([
      { sevdeskId: "301", debitor: 10001, kreditor: null },
      { sevdeskId: "302", debitor: 10002, kreditor: null },
      { sevdeskId: "303", debitor: null, kreditor: 70001 },
      { sevdeskId: "304", debitor: null, kreditor: 70002 },
    ]);
  });

  it("nennt Einträge gelöschter Kontakte mit Name und Nummer", () => {
    expect(ohneKontakt).toEqual([
      { name: "<anon>", debitor: null, kreditor: 70003 },
      { name: "<anon>", debitor: null, kreditor: 70004 },
    ]);
  });

  it("führt mehrere Einträge eines Kontakts zusammen und ignoriert leere und unlesbare Nummern", () => {
    const e = (debitorNumber: string | null, creditorNumber: string | null) =>
      ({ id: "1", contact: { id: "9", objectName: "Contact" }, debitorNumber, creditorNumber }) as SevAccountingContact;
    expect(mapSevPersonenkonten([e("10005", null), e(null, "70005"), e("10006", null), e("x", ""), e(null, null)]).konten).toEqual([
      { sevdeskId: "9", debitor: 10005, kreditor: 70005 },
    ]);
  });
});
