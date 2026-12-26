import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * Technical Validation Subsets der Deutschen Kreditwirtschaft (Anlage 3 des DFÜ-Abkommens, Version 3.9, Stand
 * 01.04.2025): veröffentlicht auf ebics.de ohne Lizenzangabe, deshalb nicht im Repository. Geladen werden sie von einem
 * festen Commit eines Projekts, das sie unverändert führt.
 */
const QUELLE = "https://raw.githubusercontent.com/MeinGrundeinkommen/konfipay/f6e1704d5bc93e77b995f9c0e8ccb75b59baa544/spec/schemas";
export const DK_UEBERWEISUNG = {
  url: `${QUELLE}/pain.001.001.09_GBIC_5.xsd`,
  sha256: "d64da6e1553cf8dd38f98818fe3234fb79daec792d0a69483a1ab8e90dec8b8c",
};
// Gilt mit Version 26.11 ab 15.11.2026 weiter; gleicher SHA-256 wie die Datei im ZIP DK-TVS_SEPA_GBIC_5zzglISO_Originale
// von ebics.de
export const DK_LASTSCHRIFT = {
  url: `${QUELLE}/pain.008.001.08_GBIC_5.xsd`,
  sha256: "f0d9429a114f496d78644a0b734452aa0e33ad4ae082fcbf806923fe138ad754",
};

/** Von Git ignoriert; die CI bewahrt den Ordner zwischen den Läufen auf (Job test-teil in ci.yml) */
export const ZWISCHENSPEICHER = fileURLToPath(new URL("../../../.cache/dk-schemas", import.meta.url));

const VERSUCHE = 3;
const ZEITLIMIT_MS = 7_000;
// Nach einem 429 braucht GitHub Sekunden; mit drei Zeitlimits bleibt es unter den 30 s der Tests
const PAUSEN_MS = [2_000, 5_000] as const;
const VERSUCHSNUMMERN = Array.from({ length: VERSUCHE }, (_, versuch) => versuch);

type Warte = (ms: number) => Promise<void>;
type SchemaFetch = (url: string, init?: RequestInit) => Promise<Response>;

const warten: Warte = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const passt = (bytes: Uint8Array, sha256: string) => createHash("sha256").update(bytes).digest("hex") === sha256;

async function ausDemNetz(url: string, sha256: string, fetcher: SchemaFetch, pause: Warte): Promise<Uint8Array | null> {
  for (const versuch of VERSUCHSNUMMERN) {
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(ZEITLIMIT_MS) });
      if (!response.ok) {
        if (response.status !== 429 && response.status < 500) return null;
        if (versuch === VERSUCHE - 1) return null;
        await pause(PAUSEN_MS[versuch]!);
        continue;
      }

      const bytes = new Uint8Array(await response.arrayBuffer());
      return passt(bytes, sha256) ? bytes : null;
    } catch {
      if (versuch === VERSUCHE - 1) return null;
      await pause(PAUSEN_MS[versuch]!);
    }
  }
  return null;
}

async function gespeichert(datei: string, sha256: string): Promise<Uint8Array | null> {
  const bytes = await readFile(datei).catch(() => null);
  return bytes && passt(bytes, sha256) ? bytes : null;
}

/** Schreibt über eine eigene Datei: Ein Testlauf nebenan liest so nie einen halben Inhalt */
async function speichern(ordner: string, datei: string, bytes: Uint8Array): Promise<void> {
  try {
    await mkdir(ordner, { recursive: true });
    const neu = `${datei}.${randomUUID()}`;
    await writeFile(neu, bytes);
    await rename(neu, datei);
  } catch {
    // Ohne Zwischenspeicher lädt der nächste Lauf neu
  }
}

/**
 * Lädt ein externes Testschema aus dem Zwischenspeicher, sonst begrenzt oft aus dem Netz. Beide Wege nehmen nur den
 * festgeschriebenen Inhalt an.
 */
export async function loadVerifiedSchema(
  url: string,
  sha256: string,
  fetcher: SchemaFetch = fetch,
  pause: Warte = warten,
  ordner: string = ZWISCHENSPEICHER,
): Promise<string | null> {
  const datei = join(ordner, `${sha256}.xsd`);
  const vorhanden = await gespeichert(datei, sha256);
  if (vorhanden) return new TextDecoder().decode(vorhanden);

  const geladen = await ausDemNetz(url, sha256, fetcher, pause);
  if (!geladen) return null;
  await speichern(ordner, datei, geladen);
  return new TextDecoder().decode(geladen);
}
