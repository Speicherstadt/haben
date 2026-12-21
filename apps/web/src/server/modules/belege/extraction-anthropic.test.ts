import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractWithAnthropic } from "./extraction-anthropic.ts";
import { limitGate, type SentRequest } from "./extraction-limits.ts";
import { extractionSchema } from "./extraction-schema.ts";
import { startTestService, type Reply, type TestService } from "./test-ki-dienst.ts";

/*
 * Anthropic gegen einen Testdienst: Jede Anfrage geht durch das Tor der Grenzen, und das SDK fragt nicht noch einmal
 * nach, sonst zählten die Grenzen pro Minute die Wiederholungen nicht mit (#1735). Das gesendete Schema bleibt in den
 * Grenzen der API (#3687).
 */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 1, 2, 3]);
const CONFIG = { provider: "anthropic", model: "claude-test", apiKey: "test" } as const;

const AUSGELASTET: Reply = () => ({ status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "Rate limit" } } });

let service: TestService;

beforeAll(async () => {
  service = await startTestService(AUSGELASTET);
  // Das SDK liest die Adresse beim Anlegen des Clients aus der Umgebung
  process.env.ANTHROPIC_BASE_URL = service.baseUrl.replace(/\/v1$/, "");
});

afterAll(async () => {
  delete process.env.ANTHROPIC_BASE_URL;
  await service?.close();
});

describe("Anthropic: „ausgelastet“ (HTTP 429)", () => {
  it("schickt genau eine Anfrage, die das Tor gezählt hat, und fragt nicht von selbst erneut", async () => {
    service.reply(AUSGELASTET);
    const vorher = service.requests.length;
    const sent: SentRequest[] = [];
    const gate = limitGate({
      limits: { maxTokensPerRequest: null, requestsPerMinute: 1, tokensPerMinute: null },
      sent,
      now: Date.now,
      sleep: async () => {},
      paused: async () => false,
    });
    const error = await extractWithAnthropic(CONFIG, JPEG, "jpeg", gate).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(sent).toHaveLength(1);
    expect(service.requests).toHaveLength(vorher + 1);
  }, 20_000);
});

/** Antwort der Messages-API mit `extraction` als strukturierter Ausgabe */
const antwort =
  (extraction: unknown): Reply =>
  () => ({
    body: {
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-test",
      content: [{ type: "text", text: JSON.stringify(extraction) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  });

/** Telefonrechnung ohne die Angaben, die sie nicht nennt: Fehlende Texte kommen leer, alles andere als null */
const TELEFONRECHNUNG = {
  lieferant: "Muster Telekom GmbH",
  lieferantUstId: "DE123456789",
  lieferantIban: "",
  lieferantIbanFundstelle: "",
  lieferantStrasse: "Musterweg 1",
  lieferantPlz: "12345",
  lieferantOrt: "Musterstadt",
  lieferantLand: "DE",
  lieferantEmail: "",
  empfaenger: "",
  empfaengerUstId: "",
  rechnungsnummer: "R-1",
  belegdatum: "2026-12-01",
  leistungVon: "",
  leistungBis: "",
  faelligAm: "",
  waehrung: "EUR",
  istGutschrift: false,
  betraege: [{ steuersatz: "19", netto: "10.00", steuer: "1.90", vorzeichen: "plus" }],
  brutto: "11.90",
  positionen: null,
  abrechnung: null,
  kategorie: "telefon",
  reverseCharge: null,
  hinweis: "",
  keinBeleg: false,
  kuenftigeForderung: false,
  abschlagszahlung: false,
  vertragsnummer: [],
};

const auslesen = (extraction: unknown) => {
  service.reply(antwort(extraction));
  return extractWithAnthropic(CONFIG, JPEG, "jpeg");
};

interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  type?: string | string[];
  anyOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
}

/** Felder mit Union und optionale Felder, auch in Listen, Unterobjekten und hinter `$ref` */
function felderZaehlen(wurzel: Schema) {
  const mitUnion: string[] = [];
  const optional: string[] = [];
  const aufloesen = (schema: Schema): Schema => (schema.$ref ? aufloesen(wurzel.$defs![schema.$ref.split("/").at(-1)!]!) : schema);
  const lesen = (roh: Schema, pfad: string) => {
    const schema = aufloesen(roh);
    for (const variante of schema.anyOf ?? []) lesen(variante, pfad);
    if (schema.items) lesen(schema.items, pfad);
    for (const [name, feld] of Object.entries(schema.properties ?? {})) {
      const { anyOf, type } = aufloesen(feld);
      if (anyOf || Array.isArray(type)) mitUnion.push(pfad + name);
      if (!schema.required?.includes(name)) optional.push(pfad + name);
      lesen(feld, `${pfad}${name}.`);
    }
  };
  lesen(wurzel, "");
  return { mitUnion, optional };
}

describe("Anthropic: Schema der strukturierten Ausgabe (#3687)", () => {
  // Grenzen bis Claude 5.5: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules#explicit-limits
  it("bleibt in den Grenzen der API: höchstens 16 Felder mit Union, höchstens 24 optionale", async () => {
    await auslesen(TELEFONRECHNUNG).catch(() => {});
    const { format } = service.requests.at(-1)!.body.output_config as { format: { type: string; schema: Schema } };
    expect(format.type).toBe("json_schema");
    const { mitUnion, optional } = felderZaehlen(format.schema);
    expect(mitUnion.length, mitUnion.join(", ")).toBeLessThanOrEqual(16);
    expect(optional.length, optional.join(", ")).toBeLessThanOrEqual(24);
  });

  it("fragt jedes Feld des gemeinsamen Schemas ab", async () => {
    await auslesen(TELEFONRECHNUNG);
    const { format } = service.requests.at(-1)!.body.output_config as { format: { schema: Schema } };
    expect(Object.keys(format.schema.properties!)).toEqual(Object.keys(extractionSchema.shape));
  });

  it("liest einen leeren Text als fehlende Angabe, auch in der Abrechnung", async () => {
    const { extraction } = await auslesen({ ...TELEFONRECHNUNG, abrechnung: { aufwand: "", zahlungen: ["5.00"], saldo: "6.90" } });
    expect(extraction).toEqual({
      ...TELEFONRECHNUNG,
      lieferantIban: null,
      lieferantIbanFundstelle: null,
      lieferantEmail: null,
      empfaenger: null,
      empfaengerUstId: null,
      leistungVon: null,
      leistungBis: null,
      faelligAm: null,
      hinweis: null,
      abrechnung: { aufwand: null, zahlungen: ["5.00"], saldo: "6.90" },
    });
  });

  it("liest auch das Wort „null“ als fehlende Angabe, sonst stünde es als Rechnungsnummer am Beleg", async () => {
    const { extraction } = await auslesen({ ...TELEFONRECHNUNG, rechnungsnummer: "null" });
    expect(extraction.rechnungsnummer).toBeNull();
  });

  it("lässt Pflichttexte, wie sie sind", async () => {
    const betraege = [{ steuersatz: "19", netto: "", steuer: "1.90", vorzeichen: null }];
    const { extraction } = await auslesen({ ...TELEFONRECHNUNG, waehrung: "", betraege });
    expect(extraction).toMatchObject({ waehrung: "", betraege });
  });

  it.each([
    ["eine unbekannte Kategorie", { kategorie: "erfunden" }],
    ["einen unbekannten Steuersatz", { betraege: [{ steuersatz: "16", netto: "1.00", steuer: "0.16", vorzeichen: null }] }],
    ["ein fehlendes Feld", { rechnungsnummer: undefined }],
    ["eine Zahl statt Text", { brutto: 11.9 }],
  ])("weist %s weiter ab", async (_, fehler) => {
    await expect(auslesen({ ...TELEFONRECHNUNG, ...fehler })).rejects.toThrow("Failed to parse structured output");
  });
});
