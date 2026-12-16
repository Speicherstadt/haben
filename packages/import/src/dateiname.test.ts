import { describe, expect, it } from "vitest";
import { parseContentDispositionFilename } from "./dateiname.ts";

describe("parseContentDispositionFilename", () => {
  it("unterstützt die üblichen Formen", () => {
    expect(parseContentDispositionFilename('attachment; filename="a b.pdf"')).toBe("a b.pdf");
    expect(parseContentDispositionFilename("attachment; filename=plain.pdf")).toBe("plain.pdf");
    expect(parseContentDispositionFilename("attachment; filename*=iso-8859-1'de'M%FCller.pdf")).toBe("Müller.pdf");
    expect(parseContentDispositionFilename("attachment; filename*=UTF-8''%ZZ; filename=fallback.pdf")).toBe("fallback.pdf");
    expect(parseContentDispositionFilename('attachment; filename="../../etc/passwd"')).toBe("passwd");
    expect(parseContentDispositionFilename("inline")).toBeNull();
  });
});
