import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createRenderClient } from "./render-client.ts";
import { schriftInfo } from "./schrift-info.ts";
import { testschrift } from "./testschrift.ts";

const workspace = mkdtempSync(join(tmpdir(), "haben-schriftfamilie-test-"));
const client = createRenderClient({ timeoutMs: 5_000 });

afterAll(() => {
  client.close();
  rmSync(workspace, { recursive: true, force: true });
});

describe("Familie eigener Schriften wie Typst sie findet (#1376)", () => {
  it("unter der angezeigten Familie findet Typst einen Schnitt, der allein hochgeladen ist (nur SemiBold)", async () => {
    // Wie IBM Plex Sans SemiBold: Name-ID 16 „Testschrift A“, Name-ID 1 „Testschrift A SmBld“
    const datei = testschrift({ schnitt: "SemiBold" });
    const { family } = schriftInfo(datei);
    writeFileSync(join(workspace, "semibold.typ"), `#set text(font: "${family}")\nHallo`);
    const sheet = await client.render({
      workspace,
      main: join(workspace, "semibold.typ"),
      data: {},
      files: [],
      fonts: [{ sha256: "nur-semibold", base64: Buffer.from(datei).toString("base64") }],
    });
    expect(sheet.missingFonts).toEqual([]);
  });
});
