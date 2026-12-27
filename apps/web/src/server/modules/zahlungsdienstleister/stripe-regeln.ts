import { minusDays, utcDay } from "./regeln.ts";

/* Regeln des Stripe-Abrufs ohne Datenbank (stripe.ts wendet sie an). */

/**
 * Überlappung in Tagen: Der nächste Abruf beginnt so viele Tage vor dem Tag des letzten erfolgreichen. Eine Balance Transaction
 * trägt ihren Zeitpunkt (`created`) und ändert ihn nicht, kann aber kurz nach dem Abruf sichtbar werden; Haben erkennt schon
 * übernommene an ihrer Kennung und legt sie nicht noch einmal an.
 */
export const STRIPE_OVERLAP_DAYS = 3;

/** Erster Tag des nächsten Abrufs: drei Tage vor heute (UTC), aber nie vor dem bisherigen Start (`fetchFrom`) */
export function stripeNaechsterStart(fetchFrom: string, now: Date): string {
  return [minusDays(utcDay(now), STRIPE_OVERLAP_DAYS), fetchFrom].sort().at(-1)!;
}

/** Schlüssel des Testmodus, auch aus einer Sandbox (https://docs.stripe.com/keys) */
export const istStripeTestschluessel = (apiKey: string) => /^(rk|sk)_test_/.test(apiKey);

const TESTKONTO = ":test";

/**
 * Kennung der Quellenbindung (#4175): Eine Sandbox hat eine eigene `acct_…`, der ältere Testmodus gehört zum selben Konto wie
 * der Livemodus und kann dieselbe melden. Mit dem Zusatz sind es für Haben immer zwei Konten, und die Kennzeichnung bleibt an der
 * Quelle, auch wenn die Verbindung entfernt ist.
 */
export const stripeKontokennung = (accountId: string, apiKey: string) => (istStripeTestschluessel(apiKey) ? `${accountId}${TESTKONTO}` : accountId);

export const istStripeTestkonto = (kennung: string) => kennung.endsWith(TESTKONTO);

/** Ein Schlüssel der Metadaten hat bei Stripe höchstens 40 Zeichen (https://docs.stripe.com/api/metadata) */
export const STRIPE_MAX_SCHLUESSEL_LAENGE = 40;
/** Mehr Schlüssel passen kaum in einen Verwendungszweck */
export const STRIPE_MAX_SCHLUESSEL = 10;

/** „invoice_number, customer_number“ → die Schlüssel in dieser Reihenfolge, ohne leere und doppelte */
export function stripeMetadatenSchluessel(text: string): string[] {
  const keys = text
    .split(/[,\n]/)
    .map((key) => key.trim())
    .filter(Boolean);
  return [...new Set(keys)];
}
