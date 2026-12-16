import { z } from "zod";
import { ebayTransaktionSchema, ebayBetragSchema, type EbayTransaktion, type EbayZugang } from "./schema.ts";

type Abruf = (path: string, accessToken: string, signing?: EbayZugang["signing"]) => Promise<unknown>;

export async function ebayTransaktionen(get: Abruf, zugang: EbayZugang, von: string, bis: string): Promise<EbayTransaktion[]> {
  if (!zugang.signing) throw new Error("Der eBay-Signaturschlüssel fehlt. Bitte die Verbindung erneuern.");
  const results: EbayTransaktion[] = [];
  let offset = 0;
  // Feste eigene URL je Seite: ein vom Anbieter gelieferter next-Link darf den Bearer-Token nicht umleiten.
  for (let seite = 0; seite < 10_000; seite++) {
    const query = new URLSearchParams({
      filter: `transactionDate:[${von}T00:00:00.000Z..${bis}T23:59:59.999Z]`,
      limit: "1000",
      offset: String(offset),
      sort: "transactionDate",
    });
    const raw = await get("/sell/finances/v1/transaction?" + query, zugang.accessToken, zugang.signing);
    if (raw === null) return results;
    const page = z.object({ transactions: z.array(ebayTransaktionSchema).default([]), total: z.number().int().nonnegative() }).parse(raw);
    results.push(...page.transactions);
    offset += page.transactions.length;
    if (offset >= page.total) return results;
    if (page.transactions.length === 0) throw new Error("eBay liefert eine unvollständige Seite. Der Abruf wird wiederholt.");
  }
  throw new Error("Der eBay-Abruf hat zu viele Seiten. Bitte den Zeitraum verkleinern.");
}

export async function ebayAuszahlungen(get: Abruf, zugang: EbayZugang, von: string, bis: string) {
  if (!zugang.signing) throw new Error("Der eBay-Signaturschlüssel fehlt. Bitte die Verbindung erneuern.");
  const results: { payoutId: string; payoutDate?: string; payoutStatus: string; amount: { value: string; currency: string } }[] = [];
  let offset = 0;
  for (let seite = 0; seite < 10_000; seite++) {
    const query = new URLSearchParams({ filter: `payoutDate:[${von}T00:00:00.000Z..${bis}T23:59:59.999Z]`, limit: "200", offset: String(offset) });
    const raw = await get("/sell/finances/v1/payout?" + query, zugang.accessToken, zugang.signing);
    if (raw === null) return results;
    const page = z
      .object({
        payouts: z
          .array(
            z.object({ payoutId: z.string(), payoutDate: z.iso.datetime({ offset: true }).optional(), payoutStatus: z.string(), amount: ebayBetragSchema }),
          )
          .default([]),
        total: z.number().int().nonnegative(),
      })
      .parse(raw);
    results.push(...page.payouts);
    offset += page.payouts.length;
    if (offset >= page.total) return results;
    if (page.payouts.length === 0) throw new Error("eBay liefert eine unvollständige Auszahlungsseite.");
  }
  throw new Error("Der eBay-Abruf hat zu viele Auszahlungsseiten.");
}
