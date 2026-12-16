import { kilometergeldDE } from "@haben/core";
import { describe, expect, it } from "vitest";
import { land } from "./land.ts";

describe("Land der Installation (#2359)", () => {
  it("liefert in Haben das deutsche Kilometergeld", () => {
    expect(land.kilometergeld).toBe(kilometergeldDE);
  });
});
