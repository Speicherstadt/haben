import type { VividAccount, VividClient, VividTransaction } from "@haben/import";

/* Für Tests des Kontoabrufs über Vivid (#1393): eine nachgestellte API mit Konten und Umsätzen */

/** Abrufzeitpunkt am Morgen des Tages in Deutschland */
export const zeit = (tag: string) => new Date(`${tag}T06:00:00Z`);

export const konto = (id: string, iban: string | null, name: string, currency = "EUR"): VividAccount => ({
  id,
  name,
  currency,
  state: "active",
  account_details: iban ? [{ iban, bic: null, type: "local" }] : [],
});

export const umsatz = (id: string, tag: string, amount: string, over: Partial<VividTransaction> = {}): VividTransaction => ({
  id,
  account_id: "konto-haupt",
  type: "card_payment",
  state: "completed",
  amount,
  currency: "EUR",
  show_at: `${tag}T10:00:00Z`,
  created_at: `${tag}T10:00:05Z`,
  merchant: { name: "Kaffee Beispiel", city: "Leipzig", country: "DE" },
  card: { last_4: "4242" },
  ...over,
});

/** Nachgestellte Vivid-API: Konten und Umsätze je Konto; `abgelehnt` wirft wie ein abgelaufener Schlüssel */
export function fakeVivid(accounts: VividAccount[]) {
  const state = {
    accounts,
    transactions: {} as Record<string, VividTransaction[]>,
    abgelehnt: null as Error | null,
    /** Nur der Abruf der Umsätze scheitert, wie bei einem Schlüssel ohne transactions:read */
    ohneUmsatzrecht: null as Error | null,
    /** Nur der Abruf der Umsätze dieses Kontos scheitert */
    fehlerAmKonto: {} as Record<string, Error>,
    /** Vivid nennt geschlossene Konten nur mit include_closed */
    geschlossen: [] as VividAccount[],
    keys: [] as string[],
  };
  const client = (apiKey: string): VividClient => {
    state.keys.push(apiKey);
    const pruefen = () => {
      if (state.abgelehnt) throw state.abgelehnt;
    };
    return {
      async ping() {
        pruefen();
      },
      async accounts() {
        pruefen();
        return [...state.accounts, ...state.geschlossen];
      },
      async transactions(accountId) {
        pruefen();
        const fehler = state.ohneUmsatzrecht ?? state.fehlerAmKonto[accountId];
        if (fehler) throw fehler;
        return state.transactions[accountId] ?? [];
      },
    };
  };
  return { state, client };
}
