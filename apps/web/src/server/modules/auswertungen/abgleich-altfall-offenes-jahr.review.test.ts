import { describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { bausteine } from "./test-altfall-verrechnung.ts";
import { firma, umgebung } from "./test-korrektur-ausbuchung.ts";

const alt = vi.hoisted(() => ({ an: false }));
vi.mock("../rechnungen/verrechnung-steuermix.ts", async (original) => {
  const modul = await original<typeof import("../rechnungen/verrechnung-steuermix.ts")>();
  return {
    ...modul,
    mixNachVerrechnungen: (...args: Parameters<typeof modul.mixNachVerrechnungen>) =>
      alt.an && new Error().stack!.includes("advance-payments.ts") ? Promise.resolve(new Map()) : modul.mixNachVerrechnungen(...args),
  };
});
vi.mock("../rechnungen/advance-vat-gebucht.ts", async (original) => {
  const modul = await original<typeof import("../rechnungen/advance-vat-gebucht.ts")>();
  return { ...modul, hatVerrechnung: (...args: Parameters<typeof modul.hatVerrechnung>) => (alt.an ? Promise.resolve(false) : modul.hatVerrechnung(...args)) };
});

/*
 * Ist, offenes Jahr: 500,00 € am 05.03. mit dem alten Rechenweg vereinnahmt, am 20.04. damit wieder aufgehoben. In Summe stimmt
 * die Steuer, beide Monate sind falsch: 500,00 € nur zu 19 % sind 79,83 € (§ 13 Abs. 1 Nr. 1 Buchst. b UStG), gebucht 73,24 € und
 * 2,70 € zu 7 %. Das Jahr ist offen, also nennt der Abgleich beide Monate, und die nächste Änderung berichtigt beide.
 */
describe.skipIf(!testDatabaseUrl)("Altfall #3820: Altfall und seine Aufhebung im offenen Jahr (Postgres)", () => {
  const u = umgebung();
  const b = bausteine(u);
  it("der Abgleich nennt beide Monate, die nächste Zahlung berichtigt beide", { timeout: 60_000 }, async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await b.rechnung(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ],
      { datum: "2026-01-10" },
    );
    await b.verrechnen(id, await b.korrigieren(id, 700, 10_000, "2026-02-10"), 10_700, "2026-02-11");
    alt.an = true;
    await b.zahlungAufheben(await b.zahlen(id, 50_000, "2026-03-05"), "2026-04-20");
    alt.an = false;
    const { verrechneteSteuerumbuchungen } = await import("./abgleich-steuerumbuchung.ts");
    const { db } = await import("../../db/index.ts");
    const befunde = async () =>
      (await verrechneteSteuerumbuchungen(2026, db))
        .filter((z) => z.journal !== z.vorgang)
        .map((z) => `${z.zeitraum} ${z.journal} ${z.vorgang}`)
        .sort();
    expect(await befunde()).toEqual(["2026-03 270 0", "2026-03 7324 7983", "2026-04 -270 0", "2026-04 -7324 -7983"]);
    await b.zahlen(id, 11_900, "2026-06-05");
    expect(await b.salden("2026-03-01", "2026-03-31")).toMatchObject({ ust19: 7_983, ust7: 0 });
    expect(await b.salden("2026-04-01", "2026-04-30")).toMatchObject({ ust19: -7_983, ust7: 0 });
    expect(await b.salden("2026-06-01", "2026-06-30")).toMatchObject({ ust19: 1_900, ust7: 0 });
    expect(await befunde()).toEqual([]);
  });
});
