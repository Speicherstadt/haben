import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SevContactCustomField, SevContactCustomFieldSetting, SevFeed, SevTag, SevTagRelation } from "./types-zusatzdaten.ts";
import { mapSevFeed, sevContactFieldValues, sevFeedTypeLabel, sevObjectKeyOfVoucher, sevTagNamesByObject } from "./zusatzdaten.ts";

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../test-fixtures/sevdesk/buchhaltung-1.0/${name}`, import.meta.url), "utf8")) as T;

describe("Tags aus sevDesk", () => {
  const tags = fixture<{ objects: SevTag[] }>("tag.json").objects;
  const relations = fixture<{ objects: SevTagRelation[] }>("tag-relation.json").objects;

  it("ordnet die Namen über TagRelation den Objekten zu, auch einem Kontakt", () => {
    const named = tags.map((t, i) => ({ ...t, name: `Tag ${i + 1}` }));
    const byObject = sevTagNamesByObject(named, relations);
    expect(byObject.get("Voucher/9111")).toEqual(["Tag 2"]);
    expect(byObject.get("Contact/9115")).toEqual(["Tag 4"]);
    expect(byObject.size).toBe(5);
  });

  it("nennt jeden Tag einmal und sortiert; Zuordnungen zu unbekannten Tags fallen weg", () => {
    const byObject = sevTagNamesByObject(
      [
        { id: "1", objectName: "Tag", name: "Zweck" },
        { id: "2", objectName: "Tag", name: "Ärger" },
      ],
      [
        { id: "a", objectName: "TagRelation", tag: { id: "1", objectName: "Tag" }, object: { id: 5, objectName: "Invoice" } },
        { id: "b", objectName: "TagRelation", tag: { id: "1", objectName: "Tag" }, object: { id: 5, objectName: "Invoice" } },
        { id: "c", objectName: "TagRelation", tag: { id: "2", objectName: "Tag" }, object: { id: 5, objectName: "Invoice" } },
        { id: "d", objectName: "TagRelation", tag: { id: "9", objectName: "Tag" }, object: { id: 6, objectName: "Invoice" } },
      ],
    );
    expect([...byObject]).toEqual([["Invoice/5", ["Ärger", "Zweck"]]]);
  });

  it("findet das Objekt eines archivierten Belegs über seine Kennung", () => {
    expect(sevObjectKeyOfVoucher("invoice/101")).toBe("Invoice/101");
    expect(sevObjectKeyOfVoucher("creditnote/7")).toBe("CreditNote/7");
    expect(sevObjectKeyOfVoucher("voucher/9111")).toBe("Voucher/9111");
    expect(sevObjectKeyOfVoucher("0a1b2c3d-0000-4000-8000-000000000000")).toBeNull();
    expect(sevObjectKeyOfVoucher("invoice/")).toBeNull();
  });
});

describe("Eigene Kontaktfelder aus sevDesk (nur nach der OpenAPI, Testkonto ohne Felder)", () => {
  const data = fixture<{ ContactCustomField: { objects: SevContactCustomField[] }; ContactCustomFieldSetting: { objects: SevContactCustomFieldSetting[] } }>(
    "contact-custom-field.json",
  );

  it("nennt Wert und Feldnamen je Kontakt, ohne leere Werte", () => {
    expect(sevContactFieldValues(data.ContactCustomField.objects, data.ContactCustomFieldSetting.objects)).toEqual([
      { contactId: "8001", name: "<anon>", value: "<anon>" },
      // Die Einstellung 459 fehlt in der Antwort
      { contactId: "8002", name: "Feld 459", value: "<anon>" },
    ]);
  });

  it("bleibt leer, wenn das Konto keine eigenen Felder hat", () => {
    const leer = fixture<{ ContactCustomField: { objects: SevContactCustomField[] }; ContactCustomFieldSetting: { objects: SevContactCustomFieldSetting[] } }>(
      "contact-custom-field-leer.json",
    );
    expect(sevContactFieldValues(leer.ContactCustomField.objects, leer.ContactCustomFieldSetting.objects)).toEqual([]);
  });
});

describe("Verlauf aus sevDesk (GET /Feed)", () => {
  const feed = fixture<{ objects: SevFeed[] }>("feed.json").objects;

  it("liest Notiz, Objekt, Typ, Tag und Stand; die bearbeitete Notiz trägt den späteren Stand", () => {
    expect(mapSevFeed(feed[0]!)).toEqual({
      externalId: "301",
      sourceUpdated: "2026-12-01T22:20:08+01:00",
      objectName: "Contact",
      objectId: "8001",
      typeId: "1",
      date: "2026-12-01",
      text: "<anon>",
      userId: "11",
    });
  });

  it('macht aus dem Text "null" eines Systemeintrags kein Wort', () => {
    expect(mapSevFeed(feed[1]!)).toMatchObject({ typeId: "2", text: null, date: "2023-07-05" });
  });

  it("nimmt den Kalendertag aus create ohne Umrechnung, auch kurz vor Mitternacht", () => {
    expect(mapSevFeed(feed[5]!)).toMatchObject({ objectName: "Invoice", date: "2024-12-31", text: "" });
  });

  it("lässt Einträge ohne Objekt oder Typ weg", () => {
    expect(mapSevFeed({ ...feed[0]!, object: null })).toBeNull();
    expect(mapSevFeed({ ...feed[0]!, type: null })).toBeNull();
  });

  it("nennt Notizen, angelegte Kontakte und Systemeinträge", () => {
    expect(feed.map((f) => sevFeedTypeLabel(String(f.type!.id)))).toEqual([
      "Notiz",
      "Kontakt angelegt",
      "Systemeintrag",
      "Systemeintrag",
      "Systemeintrag",
      "Systemeintrag",
      "Systemeintrag",
    ]);
  });
});
