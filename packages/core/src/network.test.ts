import { describe, expect, it } from "vitest";
import { networkErrorText, withoutUrl } from "./network.ts";

const fetchFailed = (cause: unknown) => new TypeError("fetch failed", { cause });
const withCode = (code: string) => Object.assign(new Error(`getaddrinfo ${code}`), { code });

describe("networkErrorText", () => {
  it("nennt DNS-Fehler mit Code", () => {
    expect(networkErrorText(fetchFailed(withCode("EAI_AGAIN")))).toBe("Name nicht auflösbar, DNS antwortet nicht (EAI_AGAIN)");
    expect(networkErrorText(fetchFailed(withCode("ENOTFOUND")))).toBe("Name nicht auflösbar (ENOTFOUND)");
  });

  it("weist bei Verbindungsfehlern auf Firewall oder Proxy hin", () => {
    expect(networkErrorText(fetchFailed(withCode("ECONNREFUSED")))).toBe("Verbindung abgelehnt, Firewall oder Proxy prüfen (ECONNREFUSED)");
  });

  it("findet den Code in einem AggregateError", () => {
    const aggregate = new AggregateError([withCode("ETIMEDOUT"), withCode("ENETUNREACH")]);
    expect(networkErrorText(fetchFailed(aggregate))).toBe("Zeitüberschreitung, Firewall oder Proxy prüfen (ETIMEDOUT)");
  });

  it("erkennt Zertifikatsfehler", () => {
    expect(networkErrorText(fetchFailed(withCode("UNABLE_TO_VERIFY_LEAF_SIGNATURE")))).toBe(
      "Zertifikat nicht vertrauenswürdig, TLS-Proxy oder CA prüfen (UNABLE_TO_VERIFY_LEAF_SIGNATURE)",
    );
  });

  it("lässt die abgerufene Adresse weg, die Bun an manche Fehler hängt", () => {
    const mitAdresse = (name: string) =>
      Object.assign(
        new TypeError(
          `${name} fetching "https://api.example/konten/uid-1?seite=a%22b". For more information, pass \`verbose: true\` in the second argument to fetch()`,
        ),
        { code: name },
      );
    expect(networkErrorText(mitAdresse("UnexpectedRedirect"))).toBe("Unerwartete Weiterleitung, Proxy prüfen (UnexpectedRedirect)");
    expect(networkErrorText(mitAdresse("ZlibError"))).toBe("Antwort beschädigt, Proxy prüfen (ZlibError)");
    expect(networkErrorText(mitAdresse("ERR_TLS_CERT_ALTNAME_INVALID"))).toBe(
      "Zertifikat nicht vertrauenswürdig, TLS-Proxy oder CA prüfen (ERR_TLS_CERT_ALTNAME_INVALID)",
    );
    // Ohne deutschen Grund steht der Name des Fehlers nur einmal da
    expect(networkErrorText(mitAdresse("InvalidHTTPResponse"))).toBe("InvalidHTTPResponse");
    expect(networkErrorText(mitAdresse("InvalidHTTPResponse").message)).toBe("InvalidHTTPResponse");
  });

  it("behält den Text eines Anbieters, der selbst etwas mit „fetching“ nennt", () => {
    const text = 'Error while fetching "transactions": consent revoked by PSU';
    expect(withoutUrl(text)).toBe(text);
  });

  it("nimmt sonst die Meldung", () => {
    expect(networkErrorText(fetchFailed(new Error("kaputt")))).toBe("fetch failed");
    expect(networkErrorText(fetchFailed(withCode("EWEIRD")))).toBe("fetch failed (EWEIRD)");
    expect(networkErrorText("offline")).toBe("offline");
  });
});
