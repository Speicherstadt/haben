import { z } from "zod";

export const ebayBetragSchema = z.object({ value: z.string(), currency: z.string() });
/** Nur benötigte Finanzfelder übernehmen. Käuferdaten und Freitexte werden bereits beim Lesen verworfen. */
export const ebayTransaktionSchema = z.object({
  transactionId: z.string().min(1),
  transactionType: z.string().min(1),
  transactionDate: z.iso.datetime({ offset: true }),
  transactionStatus: z.string().optional(),
  bookingEntry: z.enum(["CREDIT", "DEBIT"]),
  amount: ebayBetragSchema,
  totalFeeAmount: ebayBetragSchema.optional(),
  orderId: z.string().optional(),
  payoutId: z.string().optional(),
});
export type EbayTransaktion = z.infer<typeof ebayTransaktionSchema>;
export const ebayZugangSchema = z.object({
  art: z.literal("oauth"),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  ruName: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number().int().positive(),
  gueltigBis: z.number().int().positive(),
  signing: z.object({ privateKey: z.string(), jwe: z.string(), expiresAt: z.number() }).optional(),
});
export type EbayZugang = z.infer<typeof ebayZugangSchema>;
