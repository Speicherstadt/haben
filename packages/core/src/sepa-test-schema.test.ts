import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadVerifiedSchema } from "./sepa-test-schema.ts";

const URL_SCHEMA = "https://example.test/schema.xsd";
const schema = "<schema>DK</schema>";
const hash = createHash("sha256").update(schema).digest("hex");

const ohnePause = async () => {};
const ohneNetz = async (): Promise<Response> => {
  throw new Error("network unreachable");
};

let ordner = "";
beforeEach(async () => {
  ordner = await mkdtemp(join(tmpdir(), "haben-dk-schemas-"));
});
afterEach(() => rm(ordner, { recursive: true, force: true }));

describe("loadVerifiedSchema", () => {
  it("retries a transient network failure and still verifies the schema hash", async () => {
    const responses: (Response | Error)[] = [new Error("temporary network failure"), new Response(schema, { status: 200 })];
    let calls = 0;
    const fetcher = async () => {
      calls++;
      const response = responses.shift()!;
      if (response instanceof Error) throw response;
      return response;
    };

    await expect(loadVerifiedSchema(URL_SCHEMA, hash, fetcher, ohnePause, ordner)).resolves.toBe(schema);
    expect(calls).toBe(2);
  });

  it("does not retry, accept or store a schema with a different hash", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return new Response("<schema>changed</schema>", { status: 200 });
    };

    await expect(loadVerifiedSchema(URL_SCHEMA, hash, fetcher, ohnePause, ordner)).resolves.toBeNull();
    expect(calls).toBe(1);
    expect(await readdir(ordner)).toEqual([]);
  });

  it("needs no network once the schema is stored", async () => {
    await loadVerifiedSchema(URL_SCHEMA, hash, async () => new Response(schema), ohnePause, ordner);

    await expect(loadVerifiedSchema(URL_SCHEMA, hash, ohneNetz, ohnePause, ordner)).resolves.toBe(schema);
    // Nur die fertige Datei, kein Rest vom Schreiben
    expect(await readdir(ordner)).toEqual([`${hash}.xsd`]);
  });

  it("rejects a stored schema with different content and replaces it from the network", async () => {
    const datei = join(ordner, `${hash}.xsd`);
    await writeFile(datei, "<schema>changed</schema>");

    await expect(loadVerifiedSchema(URL_SCHEMA, hash, ohneNetz, ohnePause, ordner)).resolves.toBeNull();
    await expect(loadVerifiedSchema(URL_SCHEMA, hash, async () => new Response(schema), ohnePause, ordner)).resolves.toBe(schema);
    expect(await readFile(datei, "utf8")).toBe(schema);
  });

  it("returns the schema even if it cannot be stored", async () => {
    const keinOrdner = join(ordner, "datei");
    await writeFile(keinOrdner, "");

    await expect(loadVerifiedSchema(URL_SCHEMA, hash, async () => new Response(schema), ohnePause, keinOrdner)).resolves.toBe(schema);
  });
});
