import { describe, expect, it } from "vitest";
import { readServiceEntry, serviceEntryNote, serviceEntrySource } from "./zeiteintrag.ts";

describe("Hinweiszeile eines Zeiteintrags in der Liste", () => {
  it("fasst Projekt und „nicht abrechenbar“ in einer Zeile zusammen, ohne Quelle", () => {
    expect(serviceEntryNote({ project: "Relaunch Website", nonBillable: true })).toBe("Relaunch Website · nicht abrechenbar");
    expect(serviceEntryNote({ project: "Relaunch Website", nonBillable: false })).toBe("Relaunch Website");
    expect(serviceEntryNote({ project: "", nonBillable: true })).toBe("nicht abrechenbar");
    expect(serviceEntryNote({ project: "", nonBillable: false })).toBe("");
  });
});

describe("Quelle eines Zeiteintrags beim Bearbeiten", () => {
  it("nennt Quellen aus dem Umzug mit dem Namen des Programms, andere wie übergeben", () => {
    expect(serviceEntrySource("fastbill")).toBe("FastBill");
    expect(serviceEntrySource("moco")).toBe("MOCO");
    expect(serviceEntrySource("kimai")).toBe("kimai");
    expect(serviceEntrySource("toString")).toBe("toString");
  });

  it("nimmt nur Quellen, aus denen ein Umzug Zeiten übernimmt: „import“ über die API bleibt „import“ (Review #1548)", () => {
    expect(serviceEntrySource("import")).toBe("import");
    expect(serviceEntrySource("wiso")).toBe("wiso");
  });
});

describe("Eingaben des Formulars (#417, #2572)", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries({ workedOn: "2026-03-02", description: " Konzept ", project: "", rate: "", billable: "", ...values })) {
      data.set(name, value);
    }
    return data;
  };

  it("mit Dauer: ohne Uhrzeiten, auch wenn der Eintrag vorher welche hatte", () => {
    expect(readServiceEntry(form({ duration: "1:30" }))).toEqual({
      entry: {
        workedOn: "2026-03-02",
        minutes: 90,
        startMinute: null,
        endMinute: null,
        billableMinutes: null,
        hourlyRateCents: undefined,
        nonBillable: false,
        description: "Konzept",
        project: "",
      },
    });
  });

  it("mit Von und Bis: die Dauer ergibt sich, die abrechenbare bleibt eigen", () => {
    expect(readServiceEntry(form({ start: "9:00", end: "10:30", billable: "1:00" }))).toMatchObject({
      entry: { startMinute: 540, endMinute: 630, minutes: 90, billableMinutes: 60 },
    });
  });

  it.each([
    [{ duration: "abc" }, /Die Dauer ist nicht lesbar/],
    [{ duration: "1", billable: "x" }, /abrechenbare Dauer ist nicht lesbar/],
    [{ duration: "1", rate: "-5" }, /Stundensatz/],
    [{ start: "", end: "10:00" }, /Von und Bis/],
    [{ start: "9:00", end: "25:00" }, /Von und Bis/],
    [{ start: "22:00", end: "1:00" }, /zwei Einträge/],
    [{ start: "9:00", end: "9:00" }, /zwei Einträge/],
  ])("meldet %j", (values, meldung) => {
    expect(readServiceEntry(form(values))).toEqual({ error: expect.stringMatching(meldung) });
  });
});
