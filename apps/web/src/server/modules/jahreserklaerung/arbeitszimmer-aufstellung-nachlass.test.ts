import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, belegangaben, bucheBeleg, firma, umgebung, umsatz } from "../auswertungen/test-aufladung.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Jahresaufstellung Arbeitszimmer mit einem Nachlass eines Dritten (#1895): Der Beleg zählt wie ganz bezahlt, der Nachlass
 * steht als eigene Zeile, die den Aufwand mindert. So ergibt das Blatt die Anlage EÜR. Beträge erfunden:
 * 319,00 € mit 50,93 € Vorsteuer, gezahlt 294,00 €, Gutschein 25,00 €.
 */
describe.skipIf(!testDatabaseUrl)("Arbeitszimmer-Aufstellung: Nachlass eines Dritten (Postgres)", { timeout: 60_000 }, () => {
  const u = umgebung();
  const beleg = () => bucheBeleg(u, mitKontierung({ ...belegangaben("2025-12-05", 268_07, 50_93), category: "arbeitszimmer" }));
  const zahleMitRest = async (documentId: string, tag: string, betrag: number) => {
    const transactionId = await umsatz(u, tag, -betrag, "Kauf im Marktplatz");
    await u.bank.allocateWithRest(actor, { transactionId, target: { kind: "document", documentId }, rest: "nachlassDritter" });
    return transactionId;
  };
  /** Zeilen des Jahres als Datum, Bezeichnung und Aufwand; ihre Summe ist die Anlage EÜR, ohne Hinweis auf eine Differenz */
  async function blatt(jahr: number) {
    const { arbeitszimmerAufstellungJahr } = await import("./arbeitszimmer-aufstellung.ts");
    const { euerYear } = await import("./annual.ts");
    const b = (await arbeitszimmerAufstellungJahr(jahr))!;
    const zeilen = b.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen));
    const summe = zeilen.reduce((s, z) => s + z.betrieblich, 0);
    expect({ summe, hinweise: b.hinweise.filter((h) => h.startsWith("Abgleich")) }).toEqual({
      summe: (await euerYear(jahr)).figures.arbeitszimmer ?? 0,
      hinweise: [],
    });
    return { summe, nachlass: zeilen.filter((z) => z.bezeichnung.startsWith("Nachlass")).map((z) => [z.datum, z.netto, z.steuer, z.brutto, z.betrieblich]) };
  }

  it.each(["SKR03", "SKR04"] as const)("%s: eigene Zeile über den Gutschein, zusammen die Anlage EÜR", async (kr) => {
    await firma(u, kr);
    await zahleMitRest(await beleg(), "2026-01-06", 294_00);
    expect(await blatt(2026)).toEqual({ summe: 243_07, nachlass: [["2026-01-06", -25_00, 0, -25_00, -25_00]] });
  });

  it("Rate im Vorjahr, Rest mit Nachlass im nächsten: jedes Blatt ergibt sein Jahr", async () => {
    await firma(u);
    const id = await beleg();
    await u.bank.allocate(actor, { kind: "document", transactionId: await umsatz(u, "2025-12-10", -100_00, "Rate"), documentId: id, amount: -100_00 });
    await zahleMitRest(id, "2026-01-06", 194_00);
    const [erstes, zweites] = [await blatt(2025), await blatt(2026)];
    expect([erstes.nachlass, zweites.nachlass.length, erstes.summe + zweites.summe]).toEqual([[], 1, 243_07]);
  });

  it("Zuordnung aufgehoben: Nachlass und Gegenzeile heben sich auf", async () => {
    await firma(u);
    const transactionId = await zahleMitRest(await beleg(), "2026-01-06", 294_00);
    const [zuordnung] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await u.bank.reverseAllocation(actor, zuordnung!.id);
    const { summe, nachlass } = await blatt(2026);
    expect([summe, nachlass.reduce((s, z) => s + Number(z[4]), 0)]).toEqual([0, 0]);
  });
});
