import { StripeApiError, type StripeClient, VividApiError, type VividClient } from "@haben/import";
import { today } from "../../today.ts";

/* Nachgebaute Banken und Dienstleister für bankabruf.test.ts; FinTS kommt aus @haben/import/fints-testbank */

export const IBAN_EB = "DE12500105170648489890";
const IBAN_VIVID = "DE89370400440532013000";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Enable Banking mit einem Konto; `status` lässt den Umsatzabruf scheitern */
export function fakeEnableBanking() {
  const zustand = { status: 200, abrufe: 0, state: "" };
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/aspsps")
      return json({ aspsps: [{ name: "Beispielbank", country: "DE", maximum_consent_validity: 90 * 86400, psu_types: ["business"] }] });
    if (pathname === "/auth") {
      zustand.state = (JSON.parse(String(init?.body)) as { state: string }).state;
      return json({ url: "https://bank.example/login", authorization_id: "a1" });
    }
    if (pathname === "/sessions")
      return json({
        session_id: "sess-1",
        access: { valid_until: new Date(Date.now() + 80 * 86_400_000).toISOString() },
        accounts: [{ uid: "uid-1", account_id: { iban: IBAN_EB }, identification_hash: "hash-1", name: "Geschäftskonto", currency: "EUR" }],
      });
    if (pathname.endsWith("/balances"))
      return json({ balances: [{ balance_amount: { currency: "EUR", amount: "250.00" }, balance_type: "CLBD", reference_date: today() }] });
    if (pathname.endsWith("/transactions")) {
      zustand.abrufe++;
      if (zustand.status !== 200) return json({ message: "abgelehnt" }, zustand.status);
      const umsatz = {
        entry_reference: "e1",
        transaction_amount: { currency: "EUR", amount: "250.00" },
        credit_debit_indicator: "CRDT",
        status: "BOOK",
        booking_date: today(),
        value_date: today(),
        debtor: { name: "Nordwerk Software GmbH" },
        remittance_information: ["Rechnung RE-2026-0007"],
      };
      return json({ transactions: [umsatz], continuation_key: null });
    }
    return json({ message: "unbekannt" }, 404);
  }) as typeof fetch;
  return { fetchFn, zustand };
}

/** Vivid mit einem Konto; `abgelehnt` wirft wie ein widerrufener Schlüssel */
export function fakeVivid() {
  const zustand = { abgelehnt: false, abrufe: 0 };
  const client: VividClient = {
    ping: async () => {},
    accounts: async () => {
      zustand.abrufe++;
      if (zustand.abgelehnt) throw new VividApiError("HTTP 401 (unauthorized)", 401, "unauthorized", "/api/v1/accounts/current/list");
      return [{ id: "v1", name: "Hauptkonto", currency: "EUR", state: "active", account_details: [{ iban: IBAN_VIVID, bic: null, type: "local" }] }];
    },
    transactions: async () => [
      {
        id: "vt1",
        account_id: "v1",
        type: "card_payment",
        state: "completed",
        amount: "-12.50",
        currency: "EUR",
        show_at: `${today()}T00:00:00Z`,
        created_at: `${today()}T00:00:05Z`,
        merchant: { name: "Kaffee Beispiel", city: "Leipzig", country: "DE" },
        card: { last_4: "4242" },
      },
    ],
  };
  return { client, zustand };
}

/** Stripe mit einer Zahlung samt Gebühr; `abgelehnt` wirft wie ein widerrufener Schlüssel */
export function fakeStripe() {
  const zustand = { abgelehnt: false };
  const zeit = Math.floor(Date.now() / 1000) - 3600;
  const zahlung = {
    id: "txn_1",
    type: "charge",
    reporting_category: "charge",
    amount: 5000,
    fee: 150,
    net: 4850,
    currency: "eur",
    source: "ch_1",
    created: zeit,
    available_on: zeit,
    description: "Rechnung RE-2026-0042",
    status: "available",
  };
  const client = {
    accountId: async () => "acct_beispiel",
    balanceTransactions: async () => {
      if (zustand.abgelehnt) throw new StripeApiError("HTTP 401", 401, "/v1/balance_transactions");
      return [zahlung];
    },
  } as unknown as StripeClient;
  return { client, zustand };
}
