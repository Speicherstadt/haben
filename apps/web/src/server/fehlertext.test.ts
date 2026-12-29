import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { fehlertext, ohneSqlParameter } from "./fehlertext.ts";
import { bereinigeMeldung } from "./modules/abrufprotokoll/bewerten.ts";

const ABFRAGE = 'insert into "bank_transactions" ("purpose", "amount") values ($1, $2)';
const gescheitert = (...werte: unknown[]) => new DrizzleQueryError(ABFRAGE, werte, new Error("lock_not_available"));

describe("Fehlertext ohne die Werte einer gescheiterten Abfrage", () => {
  it("behält die Abfrage und lässt die Werte weg", () => {
    expect(fehlertext(gescheitert("Miete Geheim", 4711))).toBe(`Failed query: ${ABFRAGE}`);
  });

  it("lässt auch Werte weg, die einen Zeilenumbruch enthalten", () => {
    expect(fehlertext(gescheitert("Miete\nGeheimstraße 1\n\nparams: Geheim", 4711))).toBe(`Failed query: ${ABFRAGE}`);
  });

  it("lässt andere Meldungen stehen, auch mit „params: “ mitten in der Zeile", () => {
    expect(fehlertext(new Error("Bank antwortet nicht.\nBitte später erneut."))).toBe("Bank antwortet nicht.\nBitte später erneut.");
    expect(fehlertext(new Error("Unbekannte params: x"))).toBe("Unbekannte params: x");
    expect(fehlertext("nur Text")).toBe("nur Text");
  });

  it("schneidet einen schon bereinigten Text mit angehängtem Hinweis nicht weiter", () => {
    const text = `Abruf fehlgeschlagen: ${fehlertext(gescheitert("Geheim"))} Zweites Konto: nicht erreichbar.`;
    expect(ohneSqlParameter(text)).toBe(text);
  });

  it("gilt für jede Meldung im Abrufprotokoll, auch wenn der Aufrufer sie nicht bereinigt", () => {
    expect(bereinigeMeldung(gescheitert("Miete\nGeheimstraße 1", 4711).message)).toBe(`Failed query: ${ABFRAGE}`);
  });
});

describe("Fehlertext ohne die abgerufene Adresse", () => {
  it("nennt bei einem Fehler von fetch nur den Grund", async () => {
    const server = createServer((_, antwort) => void antwort.writeHead(302, { location: "/anderswo" }).end());
    await new Promise<void>((bereit) => server.listen(0, "127.0.0.1", bereit));
    const adresse = `http://127.0.0.1:${(server.address() as AddressInfo).port}/umsaetze?seite=geheim`;
    const fehler = await fetch(adresse, { redirect: "error" }).catch((error: unknown) => error);
    server.close();
    expect(fehlertext(fehler)).toBe("Unerwartete Weiterleitung, Proxy prüfen (UnexpectedRedirect)");
    // Ein Client, der die Meldung selbst in seine einbaut
    expect(fehlertext(new Error(`Netzwerkfehler: ${(fehler as Error).message}`))).toBe("Netzwerkfehler: UnexpectedRedirect");
  });
});
