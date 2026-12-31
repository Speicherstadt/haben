import { dunningAmounts, EINGEBAUTE_LAYOUTS } from "@haben/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDunningPdf } from "./dunning.ts";
import { renderInvoicePdf } from "./pdf.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import type { Letterhead } from "./types.ts";

/** Steht eine Liste am Anfang oder Ende eines Belegtexts (#1977), bleiben die Abstände zu Titel, Tabelle und Gruß wie bei einem Absatz */

type Wort = { text: string; y: number };

/** Wörter mit ihrer Höhe, Folgeseiten weiter unten; null ohne pdftotext (poppler-utils) */
function worte(pdf: Uint8Array): Wort[] | null {
  const dir = mkdtempSync(join(tmpdir(), "haben-listen-rand-"));
  try {
    writeFileSync(join(dir, "beleg.pdf"), pdf);
    const xml = execFileSync("pdftotext", ["-bbox", join(dir, "beleg.pdf"), "-"], { encoding: "utf8" });
    return xml.split("<page ").flatMap((seite, nummer) =>
      [...seite.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="[\d.]+">([^<]*)</g)].map((m) => ({
        y: Number(m[1]) + nummer * 10_000,
        text: m[2]!,
      })),
    );
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Abstand der Zeile mit dem Wort von zur Zeile davor und der Zeile mit dem Wort bis zur Zeile danach */
function abstaende(alle: Wort[], von: string, bis: string) {
  const i = alle.findIndex((w) => w.text === von);
  const j = alle.findIndex((w) => w.text === bis);
  expect(i, von).toBeGreaterThan(0);
  expect(j, bis).toBeGreaterThanOrEqual(i);
  const davor = alle.slice(0, i).findLast((w) => w.y < alle[i]!.y - 1)!;
  const danach = alle.slice(j + 1).find((w) => w.y > alle[j]!.y + 1)!;
  return { davor: alle[i]!.y - davor.y, danach: danach.y - alle[j]!.y };
}

const VORLAGEN: { name: string; layout?: Letterhead["layout"] }[] = [
  { name: "Klar Klassisch (rechnung.typ, mahnung.typ)" },
  ...EINGEBAUTE_LAYOUTS.map((layout) => ({ name: layout.name, layout: { id: layout.id } })),
];

const ABSATZ = ["Punkteins\nPunktzwei", "Hinweiseins\nHinweiszwei"] as const;
const LISTE = ["- Punkteins\n- Punktzwei", "1. Hinweiseins\n2. Hinweiszwei"] as const;

const hatPdftotext = worte(await renderInvoicePdf(sampleDocument())) !== null;

describe.skipIf(!hatPdftotext)("Liste als erstes und letztes Element eines Belegtexts (#1977)", () => {
  it.each(VORLAGEN)("$name: Rechnung, Einleitung und Hinweis", async ({ layout }) => {
    const setzen = async ([intro, note]: readonly [string, string]) =>
      worte(await renderInvoicePdf({ ...sampleDocument({ intro, note }), ...(layout ? { layout } : {}) }))!;
    const absatz = await setzen(ABSATZ);
    const liste = await setzen(LISTE);
    const einleitung = abstaende(absatz, "Punkteins", "Punktzwei");
    const hinweis = abstaende(absatz, "Hinweiseins", "Hinweiszwei");
    expect(abstaende(liste, "Punkteins", "Punktzwei").davor, "Titel bis Einleitung").toBeCloseTo(einleitung.davor, 0);
    expect(abstaende(liste, "Punkteins", "Punktzwei").danach, "Einleitung bis Tabelle").toBeCloseTo(einleitung.danach, 0);
    expect(abstaende(liste, "Hinweiseins", "Hinweiszwei").davor, "vor dem Hinweis").toBeCloseTo(hinweis.davor, 0);
  });

  it.each(VORLAGEN)("$name: Mahnung, Einleitung und Schluss", async ({ layout }) => {
    const setzen = async ([intro, closing]: readonly [string, string]) =>
      worte(
        await buildDunningPdf({
          level: 2,
          date: "2026-10-16",
          dueDate: "2026-10-26",
          seller: sampleSeller,
          buyer: sampleBuyer,
          invoice: { number: "2026-034", issueDate: "2026-09-02", dueDate: "2026-09-16" },
          amounts: dunningAmounts({ open: 174_000, dueDate: "2026-09-16", date: "2026-10-16", fee: 0, flatFee: false, interestRate: 0 }),
          intro,
          closing,
          ...(layout ? { layout } : {}),
        }),
      )!;
    const absatz = await setzen(ABSATZ);
    const liste = await setzen(LISTE);
    for (const [von, bis] of [
      ["Punkteins", "Punktzwei"],
      ["Hinweiseins", "Hinweiszwei"],
    ] as const) {
      const soll = abstaende(absatz, von, bis);
      const ist = abstaende(liste, von, bis);
      expect(ist.davor, `vor ${von}`).toBeCloseTo(soll.davor, 0);
      expect(ist.danach, `nach ${bis}`).toBeCloseTo(soll.danach, 0);
    }
  });
});
