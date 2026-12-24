import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const pdf = Buffer.from("%PDF-1.4\n%%EOF");
const hash = createHash("sha256").update(pdf).digest("hex");
// Jeder Lauf startet einen eigenen Prozess (spawnSync unten, bis 20 s), manche Tests zwei
vi.setConfig({ testTimeout: 45_000 });

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "haben-import-vorschau-"));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function preview(entries: unknown[], bytes = pdf) {
  const filename = join(directory, "bestand.json");
  await writeFile(filename, JSON.stringify({ version: 2, source: "test-cli", kontenrahmen: "SKR03", entries }));
  await writeFile(join(directory, `${hash}.pdf`), bytes);
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./import-cli.ts", import.meta.url)), "--paket", filename, "--originale", directory, "--akteur", "migration:test"],
    {
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...process.env,
        DATABASE_URL: "postgres://test:test@127.0.0.1:1/nicht_erreichbar",
        BETTER_AUTH_SECRET: "x".repeat(32),
        BETTER_AUTH_URL: "http://localhost:3000",
        HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      },
    },
  );
}
const quote = {
  kind: "quote",
  externalId: "a-1",
  number: "A-1",
  date: "2026-01-03",
  contactId: null,
  contactName: "Testkunde",
  currency: "EUR",
  net: 100,
  tax: 0,
  gross: 100,
  pdfSha256: hash,
  status: "open",
};

it("prüft Originale in der CLI-Vorschau ohne erreichbare Datenbank und ohne Übernahme", async () => {
  const result = await preview([quote]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ structureAndOriginalHashesChecked: true, entries: 1, targetNotChanged: true });
});

it("weist auch in der Vorschau ein verändertes Original ab", async () => {
  const result = await preview([quote], Buffer.from("%PDF-1.4\nverändert"));
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Herkunfts-Hash");
  expect(result.stdout).toBe("");
});

it("meldet einen unausgeglichenen Stapelsatz vor der Übernahme", async () => {
  const result = await preview([
    {
      kind: "journal",
      externalId: "j-1",
      date: "2026-01-03",
      description: "Beispielsatz",
      lines: [
        { account: "1200", debit: 100, credit: 0 },
        { account: "1400", debit: 0, credit: 99 },
      ],
    },
  ]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("nicht ausgeglichen");
});

async function datevVorschau(rc: string[], bis = "20251231", weitere: string[][] = []) {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, {
    0: "EXTF",
    1: "700",
    2: "21",
    3: "Buchungsstapel",
    4: "12",
    12: "20250101",
    13: "4",
    14: "20250101",
    15: bis,
    21: "EUR",
    26: "03",
  });
  const zeilen = [
    kopf,
    [
      "Umsatz (ohne Soll/Haben-Kz)",
      "Soll/Haben-Kennzeichen",
      "Konto",
      "Gegenkonto (ohne BU-Schlüssel)",
      "BU-Schlüssel",
      "Belegdatum",
      "Buchungstext",
      "Datum Zuord. Steuerperiode",
    ],
  ];
  zeilen.push(["119,00", "H", "1200", "4930", "9", "1503", "Bürobedarf"], ["18,00", "H", "1200", "4964", "511", "1603", "Software", "16032025"], ...weitere);
  const filename = join(directory, "EXTF_Buchungsstapel.csv");
  await writeFile(filename, zeilen.map((z) => z.map((f) => `"${f}"`).join(";")).join("\r\n"));
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./import-cli.ts", import.meta.url)), "--datev", filename, "--quelle", "BuchhaltungsButler", "--akteur", "migration:test", ...rc],
    {
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...process.env,
        DATABASE_URL: "postgres://test:test@127.0.0.1:1/nicht_erreichbar",
        BETTER_AUTH_SECRET: "x".repeat(32),
        BETTER_AUTH_URL: "http://localhost:3000",
        HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      },
    },
  );
}

it("nimmt für § 13b den Vorschlag aus dem Schlüssel, --rc geht vor", async () => {
  const ohne = await datevVorschau([]);
  expect(ohne.status, ohne.stderr).toBe(0);
  expect(JSON.parse(ohne.stdout)).toMatchObject({ entries: 2, reverseCharge: { "2025/zeile-4": "drittland" }, targetNotChanged: true });
  const mit = await datevVorschau(["--rc", "511=eu"]);
  expect(JSON.parse(mit.stdout)).toMatchObject({ entries: 2, reverseCharge: { "2025/zeile-4": "eu" } });
});

it("verlangt den Fall des § 13b, wo der Stapel keinen nahelegt", async () => {
  const offen = ["18,00", "H", "1200", "4964", "94", "1703", "Software", "17032025"];
  const ohne = await datevVorschau([], "20251231", [offen]);
  expect(ohne.status).toBe(1);
  expect(ohne.stderr).toContain("Buchung 2025/zeile-5: § 13b mit Schlüssel 94; eu (Kz 46/47), drittland oder bau (Kz 84/85) mit --rc angeben.");
  const mit = await datevVorschau(["--rc", "94=eu"], "20251231", [offen]);
  expect(mit.status, mit.stderr).toBe(0);
});

it("nennt im Prüflauf eines Stapels über zwei Jahre die Buchungen je Jahr", async () => {
  const zweites = ["11,90", "H", "1200", "4930", "9", "0201", "Bürobedarf", "02012026"];
  const lauf = await datevVorschau(["--rc", "511=eu"], "20261231", [zweites]);
  expect(lauf.status, lauf.stderr).toBe(0);
  expect(JSON.parse(lauf.stdout)).toMatchObject({ entries: 3, entriesPerYear: { "2025": 2, "2026": 1 } });
});
