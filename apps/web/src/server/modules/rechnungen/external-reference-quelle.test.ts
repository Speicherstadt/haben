import { describe, expect, it } from "vitest";
import { externalReferenceSchema } from "./external-reference.ts";

describe("Quelle externer Rechnungen", () => {
  it.each(["fremdsystem", "appstore", "googleplay", " appstore "])("%j vergibt Haben selbst und nimmt sie von außen nicht an", (externalSource) => {
    expect(externalReferenceSchema.safeParse({ externalSource, externalId: "1" }).success).toBe(false);
  });

  it.each(["etsy", "appstore-shop", "googleplay2"])("%j bleibt möglich", (externalSource) => {
    expect(externalReferenceSchema.safeParse({ externalSource, externalId: "1" }).success).toBe(true);
  });
});
