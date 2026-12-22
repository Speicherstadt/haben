import { describe, expect, it } from "vitest";
import { belegtextSchema, belegtexteSchema } from "./belegtexte.ts";

describe("Belegtext-Schema", () => {
  it("lehnt leere und nur aus Leerraum bestehende Texte ab", () => {
    for (const text of ["", "   "]) {
      expect(belegtextSchema.safeParse({ slug: "rechnung.storno", sprache: "de", text }).success).toBe(false);
      expect(belegtexteSchema.safeParse({ "rechnung.storno": { de: text } }).success).toBe(false);
    }
  });
});
