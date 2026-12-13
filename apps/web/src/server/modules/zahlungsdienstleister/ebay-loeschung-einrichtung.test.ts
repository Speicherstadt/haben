import { generateKeyPairSync, sign } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

let sql: postgres.Sql;
let modul: typeof import("./ebay-loeschung-einrichtung.ts");
let e: ReturnType<typeof import("../../env.ts").env>;
const ids = ["abcdef01-2345-4678-9abc-def012345678", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];

beforeAll(async () => {
  if (!testDatabaseUrl) return;
  sql = await setupTestDb();
  modul = await import("./ebay-loeschung-einrichtung.ts");
  e = (await import("../../env.ts")).env();
  e.EBAY_DELETION_CONNECTION_ID = undefined;
  e.EBAY_DELETION_SETUP = false;
  e.EBAY_DELETION_URL = "https://meldungen.example/api/eingang/ebay-kontoloeschung";
  e.EBAY_DELETION_TOKEN = "t".repeat(32);
}, 60_000);
afterAll(async () => {
  await sql?.end();
});

it.skipIf(!testDatabaseUrl)("ordnet eindeutig zu, verlangt bei mehreren die Auswahl und protokolliert sie ohne Zugangsdaten", async () => {
  expect((await modul.ebayEmpfangEinrichtung()).eingerichtet).toBe(false);
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'test:eBay-Einrichtung', true)`;
    await tx`insert into psp_connections (id, provider, name, account_id, ciphertext, fetch_from, abruf_start)
      values (${ids[0]!}, 'ebay', 'Shop DE', 'muster', decode('00', 'hex'), '2026-01-01', '2026-01-01')`;
  });
  expect(await modul.ebayEmpfangEinrichtung()).toMatchObject({ eingerichtet: true, automatisch: true, verbindungName: "Shop DE" });
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'test:eBay-Einrichtung', true)`;
    await tx`insert into psp_connections (id, provider, name, account_id, ciphertext, fetch_from, abruf_start)
      values (${ids[1]!}, 'ebay', 'Shop AT', 'muster-at', decode('00', 'hex'), '2026-01-01', '2026-01-01'),
             (${ids[2]!}, 'paypal', 'PayPal', 'muster-pp', decode('00', 'hex'), '2026-01-01', '2026-01-01')`;
  });
  expect((await modul.ebayEmpfangEinrichtung()).eingerichtet).toBe(false);
  await expect(modul.waehleEbayEmpfangsverbindung("test:inhaber", ids[2]!)).rejects.toThrow("eBay-Verbindung");
  const { runReadOnly } = await import("../../db/actor.ts");
  await expect(runReadOnly(() => modul.waehleEbayEmpfangsverbindung("test:steuerberatung", ids[0]!))).rejects.toThrow("Lesezugriff");
  expect(await sql`select * from ebay_deletion_settings`).toHaveLength(0);
  await modul.waehleEbayEmpfangsverbindung("test:inhaber", ids[1]!);
  const stand = await modul.ebayEmpfangEinrichtung();
  expect(stand).toMatchObject({ eingerichtet: true, automatisch: false, verbindungName: "Shop AT" });
  expect(stand.verbindungen).toHaveLength(2);
  expect(JSON.stringify(stand)).not.toMatch(/ciphertext|accountId|clientSecret|muster-at/);
  expect(await sql`select actor from audit_log where table_name = 'ebay_deletion_settings'`).toEqual([{ actor: "test:inhaber" }]);
  e.EBAY_DELETION_CONNECTION_ID = ids[0];
  expect(await modul.ebayEmpfangEinrichtung()).toMatchObject({ serverVorgabe: true, verbindungName: "Shop DE" });
  e.EBAY_DELETION_CONNECTION_ID = ids[0]!.toUpperCase();
  expect(await modul.ebayEmpfangEinrichtung()).toMatchObject({ serverVorgabe: true, verbindungName: "Shop DE" });
  await expect(modul.waehleEbayEmpfangsverbindung("test:inhaber", ids[1]!)).rejects.toThrow("Serverkonfiguration");
  e.EBAY_DELETION_CONNECTION_ID = ids[2];
  expect((await modul.ebayEmpfangEinrichtung()).eingerichtet).toBe(false);
  e.EBAY_DELETION_CONNECTION_ID = undefined;
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'test:trennen', true)`;
    await tx`delete from psp_connections where id = ${ids[1]!}`;
  });
  expect(await modul.ebayEmpfangEinrichtung()).toMatchObject({ eingerichtet: false, automatisch: false, verbindungId: null });
  await modul.waehleEbayEmpfangsverbindung("test:inhaber", ids[0]!);
  e.EBAY_DELETION_SETUP = true;
  expect((await modul.ebayEmpfangEinrichtung()).eingerichtet).toBe(false);
  e.EBAY_DELETION_SETUP = false;
  e.EBAY_DELETION_TOKEN = undefined;
  expect(await modul.ebayEmpfangEinrichtung()).toMatchObject({ eingerichtet: false, adresseFehlt: true });
  await expect(sql`truncate ebay_deletion_settings`).rejects.toThrow();
});

it.skipIf(!testDatabaseUrl)("wechselt mit der Verbindung auch App-Zugang, Umgebung und Schlüsselcache", async () => {
  e.EBAY_DELETION_TOKEN = "t".repeat(32);
  const { encrypt } = await import("../../crypto.ts");
  const { empfangeEbayLoeschung } = await import("./ebay-loeschung.ts");
  const zugang = (clientId: string) =>
    encrypt(
      Buffer.from(
        JSON.stringify({
          art: "oauth",
          clientId,
          clientSecret: "nur-test",
          ruName: "test",
          accessToken: "test",
          refreshToken: "test",
          expiresAt: 9999999999,
          gueltigBis: 9999999999,
        }),
      ),
    );
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'test:eBay-Appwechsel', true)`;
    await tx`update psp_connections set ciphertext = ${zugang("app-live")} where id = ${ids[0]!}`;
    await tx`insert into psp_connections (id, provider, name, account_id, config, ciphertext, fetch_from, abruf_start)
      values (${ids[1]!}, 'ebay', 'Sandbox', 'sandbox', '{"sandbox":true}', ${zugang("app-sandbox")}, '2026-01-01', '2026-01-01')`;
  });
  const paare = [generateKeyPairSync("ec", { namedCurve: "prime256v1" }), generateKeyPairSync("ec", { namedCurve: "prime256v1" })];
  const zugriffe: string[] = [];
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    const sandbox = String(url).includes("sandbox");
    zugriffe.push(String(url));
    if (String(url).endsWith("/token")) {
      expect(new Headers(options?.headers).get("authorization")).toBe(
        "Basic " + Buffer.from((sandbox ? "app-sandbox" : "app-live") + ":nur-test").toString("base64"),
      );
      return Response.json({ access_token: "test-token" });
    }
    return Response.json({ key: paare[sandbox ? 1 : 0]!.publicKey.export({ type: "spki", format: "pem" }).toString() });
  });
  try {
    for (const [i, id] of [ids[0]!, ids[1]!].entries()) {
      await modul.waehleEbayEmpfangsverbindung("test:inhaber", id);
      const body = JSON.stringify({
        metadata: { topic: "MARKETPLACE_ACCOUNT_DELETION", schemaVersion: "1.0" },
        notification: { notificationId: `appwechsel-${i}`, eventDate: "2026-12-04T10:00:00Z", data: { userId: "nicht-speichern" } },
      });
      const signature = Buffer.from(
        JSON.stringify({ kid: "gleiche-kennung", signature: sign("sha1", Buffer.from(body), paare[i]!.privateKey).toString("base64") }),
      ).toString("base64");
      expect(
        (
          await empfangeEbayLoeschung(
            new Request("https://meldungen.example/api/eingang/ebay-kontoloeschung", {
              method: "POST",
              headers: { "content-type": "application/json", "x-ebay-signature": signature },
              body,
            }),
          )
        ).status,
      ).toBe(204);
    }
    expect(zugriffe).toHaveLength(4);
    expect(zugriffe[0]).toContain("https://api.ebay.com/");
    expect(zugriffe[2]).toContain("https://api.sandbox.ebay.com/");
  } finally {
    request.mockRestore();
  }
});
