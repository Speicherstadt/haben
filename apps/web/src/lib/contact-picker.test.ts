import { describe, expect, it } from "vitest";
import { GROUPS_FROM, contactList, byName, RECENT_COUNT, recentlyUsed } from "./contact-picker.ts";

interface Contact {
  name: string;
  nummer: string;
  ort: string;
  lastUsed?: string | null;
}

const contact = (name: string, nummer: string, ort: string, lastUsed: string | null = null): Contact => ({ name, nummer, ort, lastUsed });
const fields = (c: Contact) => [c.name, c.nummer, c.ort];
const namesOf = (list: readonly Contact[]) => list.map((c) => c.name);

const CONTACTS = [
  contact("Zimmerei Ährenfeld", "K-1080", "Regensburg"),
  contact("Übersetzungsbüro Özdemir", "K-1081", "Nürnberg", "2026-11-02T10:00:00Z"),
  contact("atelier Fuchs", "K-1070", "Bremen"),
  contact("Ärztehaus am Markt", "K-1090", "Hamburg", "2026-11-20T08:00:00Z"),
  contact("Brandner Architekten", "K-1034", "München", "2026-11-28T09:30:00Z"),
  contact("Hofbräu Events GmbH", "K-1060", "München"),
];

/** Genug Kontakte für die Gruppen: KONTAKTE und drei, die nie verwendet wurden */
const NINE = [
  ...CONTACTS,
  contact("Nordlicht Media", "K-1007", "Kiel"),
  contact("Werkstatt Ostwind", "K-1066", "Rostock"),
  contact("Elbe Verlag GmbH", "K-1073", "Dresden"),
];

describe("nachName", () => {
  it("sortiert A bis Z wie im Telefonbuch: Umlaut beim Grundbuchstaben, klein wie groß", () => {
    expect(namesOf(byName(CONTACTS))).toEqual([
      "Ärztehaus am Markt",
      "atelier Fuchs",
      "Brandner Architekten",
      "Hofbräu Events GmbH",
      "Übersetzungsbüro Özdemir",
      "Zimmerei Ährenfeld",
    ]);
  });

  it("zählt Ziffern als Zahl und lässt die Eingabe unverändert", () => {
    const list = [contact("Halle 10", "", ""), contact("Halle 2", "", "")];
    expect(namesOf(byName(list))).toEqual(["Halle 2", "Halle 10"]);
    expect(namesOf(list)).toEqual(["Halle 10", "Halle 2"]);
  });
});

describe("zuletztVerwendet", () => {
  it("nimmt nur verwendete Kontakte, den neuesten zuerst", () => {
    expect(namesOf(recentlyUsed(CONTACTS))).toEqual(["Brandner Architekten", "Ärztehaus am Markt", "Übersetzungsbüro Özdemir"]);
  });

  it(`nimmt höchstens ${RECENT_COUNT}; bei gleichem Zeitpunkt entscheidet der Name`, () => {
    const many = Array.from({ length: 8 }, (_, i) => contact(`Kunde ${8 - i}`, "", "", "2026-11-01T00:00:00Z"));
    expect(namesOf(recentlyUsed(many))).toEqual(["Kunde 1", "Kunde 2", "Kunde 3", "Kunde 4", "Kunde 5"]);
  });
});

describe("kontaktListe", () => {
  it("zeigt ohne Suche erst die zuletzt verwendeten, dann alle von A bis Z, unter zwei Überschriften", () => {
    const list = contactList(NINE, "", fields, "kunde");
    expect(list.groups).toEqual([
      { title: "Zuletzt verwendet", count: 3 },
      { title: "Alle Kunden, A bis Z", count: 9 },
    ]);
    expect(namesOf(list.hits)).toEqual(["Brandner Architekten", "Ärztehaus am Markt", "Übersetzungsbüro Özdemir", ...namesOf(byName(NINE))]);
    expect(list.total).toBe(9);
  });

  it(`zeigt die Gruppen erst ab ${GROUPS_FROM} Kontakten; mit 8 eine Liste A bis Z ohne Überschrift und ohne Doppelte`, () => {
    expect(GROUPS_FROM).toBe(9);
    const eight = NINE.slice(0, 8);
    expect(contactList(eight, "", fields, "kunde")).toEqual({ hits: byName(eight), total: 8 });
    expect(contactList(NINE, "", fields, "kunde").groups?.map((g) => g.title)).toEqual(["Zuletzt verwendet", "Alle Kunden, A bis Z"]);
  });

  it("nennt die Rolle in der Überschrift der ganzen Liste", () => {
    expect(contactList(NINE, "", fields, "lieferant").groups?.[1]?.title).toBe("Alle Lieferanten, A bis Z");
  });

  it("lässt die Überschriften weg, wenn nichts verwendet ist", () => {
    const never = NINE.map((c) => ({ ...c, lastUsed: null }));
    expect(contactList(never, "  ", fields, "kunde")).toEqual({ hits: byName(never), total: 9 });
  });

  it("zeigt nach einer Suche alle Treffer unter einer Überschrift mit ihrer Zahl, ohne die zuletzt verwendeten", () => {
    const list = contactList(CONTACTS, "mün", fields, "kunde");
    expect(namesOf(list.hits)).toEqual(["Brandner Architekten", "Hofbräu Events GmbH"]);
    expect(list.groups).toEqual([{ title: "2 Treffer", count: 2 }]);
    expect(contactList(CONTACTS, "K-1080", fields, "kunde").groups).toEqual([{ title: "1 Treffer", count: 1 }]);
  });

  it("stellt Treffer am Namensanfang vor die übrigen, die übrigen A bis Z", () => {
    const list = contactList([contact("Café Brandt", "", ""), contact("Brauerei", "", ""), contact("Alte Brauerei", "", "")], "bra", fields, "kunde");
    expect(namesOf(list.hits)).toEqual(["Brauerei", "Alte Brauerei", "Café Brandt"]);
  });

  it("begrenzt die Treffer nicht", () => {
    const many = Array.from({ length: 120 }, (_, i) => contact(`Kunde ${i}`, "", "Kiel"));
    const list = contactList(many, "kiel", fields, "kunde");
    expect(list.hits).toHaveLength(120);
    expect(list.groups).toEqual([{ title: "120 Treffer", count: 120 }]);
    const thousand = Array.from({ length: 1200 }, (_, i) => contact(`Kunde ${i}`, "", "Kiel"));
    expect(contactList(thousand, "kiel", fields, "kunde").groups?.[0]?.title).toBe("1.200 Treffer");
  });

  it("hat ohne Treffer keine Gruppe", () => {
    expect(contactList(CONTACTS, "xyz", fields, "kunde")).toEqual({ hits: [], total: 0, groups: [] });
  });
});
