import type * as Paket from "@speicherstadt/einvoice/read";
import type { BasisPoints, Cents, Millis } from "@haben/core";
import { describe, expectTypeOf, it } from "vitest";

// Geprüft im Typecheck, zur Laufzeit tut expectTypeOf nichts. @speicherstadt/einvoice kennt @haben/core nicht und baut die
// Einheiten nach (read-types.ts); hier, wo beide erreichbar sind, fällt auf, wenn sie auseinanderlaufen (#2249).
describe("Einheiten aus @speicherstadt/einvoice", () => {
  it("sind dieselben wie Einheit<E> in @haben/core", () => {
    expectTypeOf<Paket.Cents>().toEqualTypeOf<Cents>();
    expectTypeOf<Paket.BasisPoints>().toEqualTypeOf<BasisPoints>();
    expectTypeOf<Paket.Millis>().toEqualTypeOf<Millis>();
  });

  it("verwechseln Steuersatz und Betrag weiter nicht", () => {
    expectTypeOf<Paket.BasisPoints>().not.toMatchTypeOf<Cents>();
    expectTypeOf<Paket.Cents>().not.toMatchTypeOf<BasisPoints>();
    expectTypeOf<Paket.IncomingInvoice["gross"]>().toEqualTypeOf<Cents>();
    expectTypeOf<Paket.IncomingTax["rate"]>().toEqualTypeOf<BasisPoints>();
  });
});
