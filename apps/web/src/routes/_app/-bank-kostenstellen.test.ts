import { describe, expect, it } from "vitest";
import { gelernteKostenwahl, sichtbareKostenwahl } from "./-bank-kostenstellen.tsx";

const stelle = (id: string, archivedAt: Date | null = null) => ({ id, code: id, name: id, dimension: "kost1" as const, archivedAt });
const stellen = [stelle("a"), stelle("b"), stelle("c"), stelle("alt", new Date("2026-01-01"))];

describe.each(["kost1", "kost2"] as const)("Gelernte Kostenstelle im Bankabgleich, %s (#3325, #4522)", (dimension) => {
  const andere = dimension === "kost1" ? "kost2Id" : "kost1Id";
  const vorgabe = { [`${dimension}Id`]: "b", [andere]: null };
  it.each([
    ["geht der Vorgabe des Kontos vor", ["a"], "a"],
    ["entfällt, wenn sie wechselte", ["c", "a"], "b"],
    ["entfällt, wenn seitdem auch ohne gebucht wurde", ["a", null], "b"],
    ["entfällt, wenn sie archiviert ist", ["alt"], "b"],
    ["fehlt ohne frühere Buchung", undefined, "b"],
  ])("%s", (_, ids, erwartet) => {
    expect(sichtbareKostenwahl(gelernteKostenwahl({ [dimension]: ids }, stellen), vorgabe)).toEqual({ [`${dimension}Id`]: erwartet, [andere]: null });
  });
});
