import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { describeExtractionError } from "./extraction.ts";
import { extractWithAnthropic } from "./extraction-anthropic.ts";
import { isTransient } from "./extraction-retry.ts";
import { startTestService, type TestService } from "./test-ki-dienst.ts";

// Was am Beleg und im Log steht, wenn die Auslesung mit Anthropic scheitert (#4649)

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 1, 2, 3]);

type Antwort = { status: number; body: object };

let service: TestService;
let antwort: Antwort;

beforeAll(async () => {
  service = await startTestService(() => antwort);
  // Ein Gateway mit Schlüssel im Pfad; die Variable liest das SDK selbst
  vi.stubEnv("ANTHROPIC_BASE_URL", service.baseUrl.replace(/\/v1$/, "/gateway-geheim-123"));
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await service?.close();
});

const fehlerBei = (reply: Antwort) => {
  antwort = reply;
  return extractWithAnthropic({ provider: "anthropic", model: "claude-test", apiKey: "test" }, JPEG, "jpeg").catch((e: unknown) => e);
};

it.each([
  ["den Grund der API", { type: "error", error: { type: "invalid_request_error", message: "Could not process image" } }, "Could not process image"],
  ["ohne Grund nur den Status", {}, "HTTP 400"],
])("nennt bei HTTP 400 %s, nicht den Pfad der Adresse", async (_, body, grund) => {
  const error = await fehlerBei({ status: 400, body });
  expect(service.requests.at(-1)!.path).toContain("/gateway-geheim-123/");
  expect(describeExtractionError(error)).toBe(`Die KI konnte den Beleg nicht verarbeiten: ${grund}`);
});

it("schreibt von einer Antwort, die kein JSON ist, nichts ins Log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const body = {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-test",
    stop_reason: "end_turn",
    usage: {},
    content: [{ type: "text", text: "Mustermann GmbH" }],
  };
  const error = await fehlerBei({ status: 200, body });
  expect(describeExtractionError(error)).toBe("Die Antwort der KI war nicht lesbar. Bitte erneut versuchen oder von Hand ausfüllen.");
  expect(log).not.toHaveBeenCalled();
  // Wie beim OpenAI-kompatiblen Dienst: kein Grund, von selbst erneut auszulesen
  expect(error).toMatchObject({ reason: "schema" });
  expect(isTransient(error)).toBe(false);
  log.mockRestore();
});
