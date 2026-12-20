import { describe, expect, it } from "vitest";
import { SevdeskClient } from "../client.ts";
import { aufzeichnenderFetch, speicherImArbeitsspeicher } from "./aufzeichnung.ts";
import { pruefeSevdeskAnfrage, SevdeskAnfrageAbgelehnt } from "./pruefung.ts";

/* #3629: Das Sicherungsskript liest nur; einziger POST ist der DATEV-Auftrag mit enshrineDocuments=false. */

const ORIGIN = "https://my.sevdesk.de";
const BASE = `${ORIGIN}/api/v1`;
const url = (pfad: string) => new URL(pfad, ORIGIN);

describe("pruefeSevdeskAnfrage", () => {
  it("lässt GET unter /api/v1 mit Anmeldung durch", () => {
    expect(pruefeSevdeskAnfrage("GET", url("/api/v1/Invoice?limit=100"), ORIGIN)).toEqual({ mitAnmeldung: true });
  });

  it("lässt den DATEV-Auftrag nur mit enshrineDocuments=false durch", () => {
    expect(pruefeSevdeskAnfrage("POST", url("/api/v1/Export/createDatevCsvZipExportJob?enshrineDocuments=false&scope=EXTCD"), ORIGIN).mitAnmeldung).toBe(true);
    for (const query of ["", "?enshrineDocuments=true", "?enshrineDocuments=1", "?enshrineDocuments=false&enshrineDocuments=true"])
      expect(() => pruefeSevdeskAnfrage("POST", url(`/api/v1/Export/createDatevCsvZipExportJob${query}`), ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
  });

  it.each([
    ["POST", "/api/v1/Voucher/Factory/saveVoucher"],
    ["PUT", "/api/v1/Invoice/1/sendBy"],
    ["DELETE", "/api/v1/Contact/7"],
    ["PATCH", "/api/v1/Invoice/1"],
    ["GET", "/api/v1/BookingJob/Factory/bookAllFailedBookingJobs"],
    ["GET", "/admin/steuerberater"],
  ])("lehnt %s %s ab", (method, pfad) => {
    expect(() => pruefeSevdeskAnfrage(method, url(pfad), ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
  });

  it("lehnt fremde Hosts ab, außer GET ohne Anmeldung an den Dateispeicher des DATEV-Exports", () => {
    expect(() => pruefeSevdeskAnfrage("GET", new URL("https://haben.example/api/v1/Invoice"), ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
    const s3 = new URL("https://bucket.s3.eu-central-1.amazonaws.com/export.zip?X-Amz-Signature=1");
    expect(pruefeSevdeskAnfrage("GET", s3, ORIGIN)).toEqual({ mitAnmeldung: false });
    expect(() => pruefeSevdeskAnfrage("PUT", s3, ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
  });
});

describe("DATEV-Auftrag aus dem Skript", () => {
  it("sendet POST /Export/createDatevCsvZipExportJob mit enshrineDocuments=false, ohne Authorization, mit Cookie", async () => {
    const gesendet: { url: string; init: RequestInit }[] = [];
    const { fetch } = aufzeichnenderFetch({
      fetch: (async (u: string | URL, init: RequestInit) => {
        gesendet.push({ url: String(u), init });
        return new Response(JSON.stringify({ objects: "job-1" }), { status: 201, headers: { "content-type": "application/json" } });
      }) as typeof globalThis.fetch,
      speicher: speicherImArbeitsspeicher(),
      origin: ORIGIN,
      baseUrl: BASE,
    });
    const client = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASE, fetch, minIntervalMs: 0 });
    expect(await client.createDatevExportJob("2025-01-01", "2025-12-31")).toBe("job-1");
    expect(gesendet).toHaveLength(1);
    const [{ url: u, init }] = gesendet as [{ url: string; init: RequestInit }];
    expect(init.method).toBe("POST");
    expect(new URL(u).pathname).toBe("/api/v1/Export/createDatevCsvZipExportJob");
    expect(new URL(u).searchParams.getAll("enshrineDocuments")).toEqual(["false"]);
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).has("authorization")).toBe(false);
  });
});
