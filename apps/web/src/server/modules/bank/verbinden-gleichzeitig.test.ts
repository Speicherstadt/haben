import { generateKeyPairSync } from "node:crypto";
import { EnableBankingClient } from "@haben/import";
import { type FintsTestbank, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sperrtest } from "../../testdaten/test-banksperren.ts";
import { today } from "../../today.ts";
import { fakeVivid, konto, umsatz } from "./test-vivid.ts";

const PRODUKT = "HABENTESTPRODUKT01";
const IBAN = "DE89370400440532013000";

/** Hält einen Ablauf an einer Stelle an, bis ein anderer sie öffnet */
function tor() {
  const griff = { oeffnen: () => {} };
  const offen = new Promise<void>((resolve) => Object.assign(griff, { oeffnen: resolve }));
  return { offen, oeffnen: () => griff.oeffnen() };
}

/*
 * Zwei Personen oder zwei Tabs verbinden denselben Zugang zum ersten Mal zur selben Zeit. Solange es keine Verbindung gibt,
 * ist auch keine Zeile da, an der `verbindungenSperren` den zweiten Vorgang aufhalten könnte.
 */
describe.skipIf(!testDatabaseUrl)("Zwei erste Verbindungen zur selben Zeit (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  let fintsBank: FintsTestbank;
  const vivid = fakeVivid([konto("konto-haupt", IBAN, "Hauptkonto")]);

  beforeAll(async () => {
    sql = await setupTestDb();
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: privateKey.replace(/\n/g, "\\n"), FINTS_PRODUKT_ID: PRODUKT });
    bank = await import("./index.ts");
    bank.setVividClientFactory((o) => vivid.client(o.apiKey));
    fintsBank = await startFintsTestbank({ produktId: PRODUKT, bankname: "Testbank", konten: [{ iban: IBAN, nummer: "0532013000", name: "Girokonto" }] });
  });

  afterAll(async () => {
    await fintsBank?.schliessen();
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate vivid_connections, fints_connections, bank_connections, bank_transactions, bank_imports, bank_accounts cascade`;
    vivid.state.transactions["konto-haupt"] = [umsatz("u-1", today(), "-12.50")];
  });

  const mitVivid = (actor: string) => async () => {
    expect(await bank.vividVerbinden(actor, { apiKey: "vivid_sk_v1_testschluessel" })).toMatchObject({ ok: true });
  };
  const mitFints = (actor: string) => async () => {
    const wahl = await bank.fintsVerbinden(actor, { blz: "12030000", url: fintsBank.url, benutzer: "max", pin: "12345" });
    if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
    expect(await bank.fintsFortsetzen(actor, wahl.vorgang, { verfahren: 921 })).toMatchObject({ art: "fertig", ok: true });
  };

  it.each([
    { weg: "Vivid", stand: "ein neues Konto", verbinden: mitVivid, vorhanden: false },
    { weg: "Vivid", stand: "ein vorhandenes Konto", verbinden: mitVivid, vorhanden: true },
    { weg: "FinTS", stand: "ein neues Konto", verbinden: mitFints, vorhanden: false },
    { weg: "FinTS", stand: "ein vorhandenes Konto", verbinden: mitFints, vorhanden: true },
  ])("$weg, $stand: Beide gelingen, und es bleibt eine Verbindung", async ({ verbinden, vorhanden }) => {
    if (vorhanden) await sql`insert into bank_accounts (name, iban) values ('Hauptkonto', ${IBAN})`;
    const { gleichzeitig, protokoll } = sperrtest(sql);
    expect(await gleichzeitig(protokoll, verbinden("person-1"), verbinden("person-2"))).toEqual([]);
    expect(await sql`select iban from bank_accounts`).toEqual([{ iban: IBAN }]);
    const verbindungen = await sql`select jsonb_array_length(accounts)::int as konten from vivid_connections
      union all select jsonb_array_length(accounts)::int from fints_connections`;
    expect(verbindungen).toEqual([{ konten: 1 }]);
    const umsaetze = await sql`select amount::int as betrag from bank_transactions`;
    expect(umsaetze).toEqual(verbinden === mitVivid ? [{ betrag: -1250 }] : []);
  });

  it("Der zweite Vorgang sperrt auch die Verbindung, die der erste gerade erst angelegt hat", async () => {
    // Sonst verklemmte er sich mit dem ersten Abruf dieser Verbindung, der sie beim Abschließen sperrt und dann die Hash-Kette nimmt
    const { withActor } = await import("../../db/actor.ts");
    const { schema } = await import("../../db/index.ts");
    const { verbindungenSperren } = await import("./konto-uebernahme.ts");
    const angelegt = tor();
    const weiter = tor();
    const erster = withActor("person-1", async (tx) => {
      await verbindungenSperren(tx);
      await tx.insert(schema.vividConnections).values({ ciphertext: Buffer.from("x") });
      angelegt.oeffnen();
      await weiter.offen;
    });
    await angelegt.offen;
    const zweiter = withActor("person-2", async (tx) => {
      await verbindungenSperren(tx);
      return [...(await sql`select id from vivid_connections for update skip locked`)];
    });
    const wartet = () => sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
    await vi.waitFor(async () => expect(await wartet()).toHaveLength(1), { timeout: 4_000 }).finally(weiter.oeffnen);
    await erster;
    expect(await zweiter).toEqual([]);
    expect(await sql`select id from vivid_connections`).toHaveLength(1);
  });

  it("Vivid: Löst eine zweite Person die Verbindung vor dem ersten Abruf ab, sagt die Meldung das", async () => {
    const { encrypt } = await import("../../crypto.ts");
    // Das Konto kommt von Enable Banking: Zwischen Speichern und erstem Abruf beendet Haben dort die Zustimmung
    const gefragt = tor();
    const antworten = tor();
    const fetch = (async () => {
      gefragt.oeffnen();
      await antworten.offen;
      return Response.json({ message: "OK" });
    }) as unknown as typeof globalThis.fetch;
    bank.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, fetch }));
    await sql`insert into bank_accounts (name, iban) values ('Hauptkonto', ${IBAN})`;
    await sql`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, ciphertext, accounts)
      select 'Beispielbank', 'DE', 'business', 'aktiv', ${encrypt(Buffer.from("sitzung-1"))},
        jsonb_build_array(jsonb_build_object('uid', 'eb-1', 'iban', iban, 'name', name, 'bankAccountId', id, 'syncedTo', null)) from bank_accounts`;

    const erste = bank.vividVerbinden("person-1", { apiKey: "vivid_sk_v1_testschluessel" }).catch((error: Error) => error.message);
    await gefragt.offen;
    await mitVivid("person-2")();
    antworten.oeffnen();
    expect(await erste).toBe("Diese Verbindung wurde inzwischen getrennt oder durch einen neueren Versuch ersetzt.");
    expect(await sql`select status from vivid_connections`).toEqual([{ status: "aktiv" }]);
  });

  describe("Vivid: Der erste Abruf scheitert", () => {
    const ERSTE = "vivid_sk_v1_erste_person";
    afterEach(() => bank.setVividClientFactory((o) => vivid.client(o.apiKey)));

    /** Meldung an die erste Person; `stoeren` läuft zu Beginn ihres ersten Abrufs, nicht schon beim Prüfen des Schlüssels */
    async function meldungBei(stoeren: () => Promise<never>): Promise<string> {
      const clients: string[] = [];
      bank.setVividClientFactory(({ apiKey }) => {
        clients.push(apiKey);
        const imAbruf = apiKey === ERSTE && clients.filter((k) => k === ERSTE).length === 2;
        return { ...vivid.client(apiKey), ...(imAbruf && { accounts: stoeren }) };
      });
      return bank.vividVerbinden("person-1", { apiKey: ERSTE }).then(
        (r) => r.meldung,
        (error: Error) => error.message,
      );
    }

    it("Eine zweite Person hat die Verbindung währenddessen abgelöst: Die Meldung nennt das statt der Störung", async () => {
      const meldung = await meldungBei(async () => {
        await mitVivid("person-2")();
        throw new Error("Vivid antwortet nicht.");
      });
      expect(meldung).toBe("Diese Verbindung wurde inzwischen getrennt oder durch einen neueren Versuch ersetzt.");
    });

    it("Die Verbindung ist noch da: Ein unerwarteter Fehler kommt selbst an", async () => {
      // Das Speichern des Ergebnisses scheitert, dann wirft der Abruf, statt eine Meldung zurückzugeben
      await sql`alter table vivid_connections add constraint nicht_speicherbar check (last_error is null)`;
      try {
        expect(await meldungBei(() => Promise.reject(new Error("Vivid antwortet nicht.")))).toContain("Failed query");
      } finally {
        await sql`alter table vivid_connections drop constraint nicht_speicherbar`;
      }
      expect(await sql`select id from vivid_connections`).toHaveLength(1);
    });
  });
});
