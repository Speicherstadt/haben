import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KursFehltError, parseStatement, transactionHash, withDedupHashes } from "./index.ts";

const text = (name: string) => readFileSync(new URL(`../test-fixtures/${name}`, import.meta.url), "utf8");

/* Amazon-Abrechnungen in GBP, PLN und SEK (#2565): Umrechnung mit dem Umsatzsteuer-Umrechnungskurs, Vortrag, Saldo ohne Auszahlung */

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../test-fixtures/${name}`, import.meta.url)));
const sum = (s: ReturnType<typeof parseStatement>) => s.transactions.reduce((total, t) => total + t.amount, 0);
const kurse = (map: Record<string, string>) => (currency: string, month: string) => map[`${currency} ${month}`] ?? null;

describe("Amazon-Abrechnung in GBP (Amazon.co.uk, negativer Saldo mit Vortrag)", () => {
  const rateFor = kurse({ "GBP 2026-11": "0.8650" });

  it("rechnet mit dem Kurs des Monats um, in dem die Mitte des Zeitraums liegt, und nennt Originalbetrag und Kurs", () => {
    const s = parseStatement(fixture("amazon-settlement-uk.txt"), "uk.txt", { rateFor });
    expect(s.currency).toBe("EUR");
    expect(s.marketplace).toBe("Amazon.co.uk");
    const verkauf = s.transactions.filter((t) => t.type === "Verkauf");
    expect(verkauf).toHaveLength(3);
    // 3,32 + 0,67 − 0,67 (einbehaltene Umsatzsteuer) = 3,32 GBP; / 0,8650 = 3,84 €
    expect(verkauf[0]).toMatchObject({ amount: 384, currency: "EUR" });
    expect(verkauf[0]!.purpose).toContain("3,32 GBP zum Kurs 0,8650 (11/2026)");
  });

  it("bucht „Payable to Amazon“ als Vortrag, nicht als Umsatz, und keine Auszahlung bei negativem Saldo", () => {
    const s = parseStatement(fixture("amazon-settlement-uk.txt"), "uk.txt", { rateFor });
    const vortrag = s.transactions.filter((t) => t.type === "Vortrag");
    expect(vortrag).toHaveLength(1);
    expect(vortrag[0]!.amount).toBeLessThan(0);
    expect(s.transactions.some((t) => t.type === "Auszahlung")).toBe(false);
    expect(s.warnings.join(" ")).toContain("Amazon trägt den Saldo von -83,78 GBP vor");
  });

  it("bricht ohne Kurs mit KursFehltError ab und importiert nichts", () => {
    expect(() => parseStatement(fixture("amazon-settlement-uk.txt"), "uk.txt", { rateFor: kurse({}) })).toThrow(KursFehltError);
    expect(() => parseStatement(fixture("amazon-settlement-uk.txt"), "uk.txt")).toThrow(/GBP fehlt der Umsatzsteuer-Umrechnungskurs 11\/2026/);
  });

  it("ergibt mit anderem Kurs denselben Dubletten-Hash", () => {
    const a = withDedupHashes(parseStatement(fixture("amazon-settlement-uk.txt"), "uk.txt", { rateFor }).transactions);
    const b = withDedupHashes(parseStatement(fixture("amazon-settlement-uk.txt"), "uk.txt", { rateFor: kurse({ "GBP 2026-11": "0.9000" }) }).transactions);
    expect(b.map((t) => t.dedupHash)).toEqual(a.map((t) => t.dedupHash));
    expect(b.map((t) => t.amount)).not.toEqual(a.map((t) => t.amount));
    expect(a[0]!.dedupHash).toBe(transactionHash(a[0]!, 0));
  });
});

describe("Amazon-Abrechnung mit positivem Saldo in PLN und SEK", () => {
  it("bucht in PLN die Auszahlung in Euro, sodass das Konto auf null geht", () => {
    const s = parseStatement(fixture("amazon-settlement-pl-vortrag.txt"), "pl.txt", { rateFor: kurse({ "PLN 2026-11": "4.2210" }) });
    const auszahlung = s.transactions.filter((t) => t.type === "Auszahlung");
    expect(auszahlung).toHaveLength(1);
    expect(auszahlung[0]!.bookingDate).toBe("2026-11-17");
    expect(auszahlung[0]!.amount).toBeLessThan(0);
    expect(sum(s)).toBe(0);
    expect(s.transactions.filter((t) => t.type === "Vortrag")).toHaveLength(1);
  });

  it("liest echte Reports aus Polen (anonymisiert): Kurs des Monats der Mitte, Auszahlung gleicht das Konto aus", () => {
    // 29.10. bis 24.12.2025: Beginn im Oktober, die Mitte (26.11.) im November
    const lang = parseStatement(fixture("amazon-settlement-pl.txt"), "pl.txt", { rateFor: kurse({ "PLN 2025-11": "4.2500" }) });
    expect(lang.marketplace).toBe("Amazon.pl");
    expect(lang.warnings).toEqual([]);
    expect(lang.transactions.map((t) => t.type)).toEqual(["Verkauf", "Gebühr", "Auszahlung"]);
    expect(lang.transactions[0]!.purpose).toContain("(11/2025)");
    expect(sum(lang)).toBe(0);
    expect(() => parseStatement(fixture("amazon-settlement-pl.txt"), "pl.txt", { rateFor: kurse({ "PLN 2025-10": "4.2500" }) })).toThrow(
      /PLN fehlt .* 11\/2025/,
    );
    const kurz = parseStatement(fixture("amazon-settlement-pl-kurz.txt"), "pl.txt", { rateFor: kurse({ "PLN 2025-09": "4.2500" }) });
    expect(kurz.transactions.filter((t) => t.type === "Verkauf")).toHaveLength(2);
    expect(sum(kurz)).toBe(0);
  });

  it("liest SEK mit einer Kartenzahlung als eigener Bezeichnung", () => {
    const s = parseStatement(fixture("amazon-settlement-se.txt"), "se.txt", { rateFor: kurse({ "SEK 2026-11": "11.0000" }) });
    expect(s.transactions.some((t) => t.type === "Kartenzahlung" && t.amount === -455)).toBe(true);
    expect(sum(s)).toBe(0);
  });
});

describe("Kursmonat: Monat der Mitte des Abrechnungszeitraums", () => {
  // 28.09. bis 12.10.: die Mitte ist der 05.10., Beginn und Ende liegen in verschiedenen Monaten
  const ueberMonatswechsel = new TextEncoder().encode(
    text("amazon-settlement-uk.txt")
      .replace("15.11.2026 21:09:32 UTC", "28.09.2026 21:09:32 UTC")
      .replace("29.11.2026 21:09:32 UTC", "12.10.2026 21:09:32 UTC"),
  );

  it("nimmt den Kurs des Oktobers, nicht den des Beginns im September", () => {
    const s = parseStatement(ueberMonatswechsel, "uk.txt", { rateFor: kurse({ "GBP 2026-10": "0.8650" }) });
    expect(s.transactions[0]!.purpose).toContain("(10/2026)");
    expect(() => parseStatement(ueberMonatswechsel, "uk.txt", { rateFor: kurse({ "GBP 2026-09": "0.8650" }) })).toThrow(/GBP fehlt .* 10\/2026/);
  });
});

describe("Sonderzeilen der Euro-Abrechnung (Cross-Account, Reserve)", () => {
  it("behält für Reserve und Kartenzahlung in Euro den Hash des alten Zwecks „Sonstiges“ (kein Dublette beim erneuten Import)", () => {
    const s = parseStatement(fixture("amazon-settlement-ausgleich-fr.txt"), "fr.txt");
    const reserve = withDedupHashes(s.transactions).find((t) => t.purpose.includes("Current Reserve Amount"))!;
    const alt = withDedupHashes([{ ...reserve, purpose: "Sonstiges · Current Reserve Amount", hashPurpose: undefined }])[0]!;
    expect(reserve.type).toBe("Reserve");
    expect(reserve.dedupHash).toBe(alt.dedupHash);
  });

  it("kennzeichnet den Ausgleich gegen den anderen Marktplatz und die Reserve, der Hash bleibt der des alten Zwecks", () => {
    const s = parseStatement(fixture("amazon-settlement-fr.txt"), "fr.txt");
    const ausgleich = s.transactions.find((t) => t.purpose.startsWith("Ausgleich gegen Amazon.de"));
    expect(ausgleich).toMatchObject({ type: "Ausgleich gegen Amazon.de", amount: -119 });
    expect(ausgleich!.hashPurpose).toMatch(/^Sonstiges/);
    expect(s.transactions.some((t) => t.type === "Reserve")).toBe(true);
  });

  it("liest die Abrechnungen DE und FR, die einander ausgleichen (echte Reports, anonymisiert): gleicher Betrag, umgekehrtes Vorzeichen", () => {
    const de = parseStatement(fixture("amazon-settlement-ausgleich-de.txt"), "de.txt");
    const fr = parseStatement(fixture("amazon-settlement-ausgleich-fr.txt"), "fr.txt");
    expect(de.marketplace).toBe("Amazon.de");
    expect(fr.marketplace).toBe("Amazon.fr");
    const gegenFr = de.transactions.find((t) => t.type === "Ausgleich gegen Amazon.fr");
    const gegenDe = fr.transactions.find((t) => t.type === "Ausgleich gegen Amazon.de");
    expect(gegenFr!.amount).toBe(2136);
    expect(gegenDe!.amount).toBe(-2136);
    // Auszahlung gleicht das Konto aus; die Reserve hebt sich in der FR-Abrechnung bis auf die Änderung auf
    expect(sum(de)).toBe(0);
    expect(sum(fr)).toBe(0);
    expect(de.warnings).toEqual([]);
    expect(fr.transactions.filter((t) => t.type === "Reserve").map((t) => t.amount)).toEqual([2530, -372]);
  });
});
