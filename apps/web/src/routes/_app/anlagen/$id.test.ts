import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown>, beginn: 1 }));
vi.mock("../../../server/functions/assets.ts", () => ({ updateAssetFn: null, deleteAssetFn: null, completeAssetFn: null, getAssetDetail: null }));
vi.mock("../../../server/functions/kostenstellen.ts", () => ({ getCostCenters: null }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
// Der Tab-Titel liest den Produktnamen aus dem Betreiberverzeichnis (createIsomorphicFn); hier zählt nur der Kopf der Seite
vi.mock("../../../lib/tab-titel.ts", () => ({ tabTitel: (titel: string) => titel }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useLoaderData: () => state.data,
    useRouteContext: () => ({ rechtsform: "einzelunternehmen", wirtschaftsjahrBeginn: state.beginn }),
  }),
  useRouteContext: () => ({ kontenrahmen: "SKR03" }),
  useNavigate: () => () => undefined,
  useRouter: () => ({ invalidate: async () => undefined }),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
import { Route } from "./$id.tsx";

const vertippt = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Vertippte Werkbank",
  kind: "sonstiges",
  method: "linear",
  account: "0490",
  acquisitionDate: "9999-09-01",
  cost: 90_000,
  usefulLifeMonths: 60,
  degressiveRate: null,
  linearFromYear: null,
  memoValue: false,
  openingDate: "9999-09-01",
  openingBookValue: 90_000,
  openingEntryId: null,
  documentId: null,
  kost1Id: null,
  kost2Id: null,
  disposalDate: null as string | null,
  disposalWithdrawal: null,
  privateUse: null,
  specialDepreciation: [],
  additions: [],
  note: "",
};

describe("Seite einer Anlage", () => {
  it.each([1, 7])("öffnet auch mit dem Jahr 9999, damit sie sich berichtigen und löschen lässt (#3804), Wirtschaftsjahr ab Monat %i", (beginn) => {
    state.beginn = beginn;
    state.data = {
      asset: vertippt,
      schedule: [],
      bookedYears: [],
      privateUseDate: null,
      documentInputVat: null,
      kleinunternehmer: false,
      costCenters: [],
    };
    const html = renderToStaticMarkup(createElement((Route as unknown as { options: { component: ComponentType } }).options.component));
    expect(html).toContain("Vertippte Werkbank");
    expect(html).toContain("Löschen");
    expect(html).toContain('value="01.09.9999"');
  });
});

/* Anlage im Bau (#3466): 10.000 € im März, 5.000 € im Juni, 3.000 € im September 2026, fertig im Februar 2027 */
const bau = {
  ...vertippt,
  name: "Spezialanhänger",
  kind: "transport",
  account: "0498",
  acquisitionDate: "2026-03-10",
  cost: 1_000_000,
  usefulLifeMonths: null,
  openingDate: null,
  openingBookValue: null,
  documentId: "00000000-0000-4000-8000-0000000000b1",
  constructionAccount: "0498",
  constructionStart: "2026-03-10",
  completionEntryId: null as string | null,
  additions: [
    { documentId: "00000000-0000-4000-8000-0000000000b2", documentAssetNumber: 1, date: "2026-06-15", amount: 500_000 },
    { documentId: "00000000-0000-4000-8000-0000000000b3", documentAssetNumber: 1, date: "2026-09-20", amount: 300_000 },
  ],
};
const seite = (asset: object, underConstruction: boolean, schedule: object[] = []) => {
  state.beginn = 1;
  state.data = { asset, underConstruction, schedule, bookedYears: [], privateUseDate: null, documentInputVat: null, kleinunternehmer: false, costCenters: [] };
  return renderToStaticMarkup(createElement((Route as unknown as { options: { component: ComponentType } }).options.component));
};

describe("Seite einer Anlage im Bau (#3466)", () => {
  it("zeigt in den Angaben nur Bezeichnung, Kostenstellen und Notiz", () => {
    const html = seite(bau, true);
    // Herstellungskosten als Tabelle: Datum, Beleg, Betrag und die Summenzeile
    const tabelle = html.slice(html.indexOf('aria-label="Herstellungskosten bisher"'), html.indexOf("</table>"));
    expect(tabelle).toContain('<td>10.03.2026</td><td><a>Beleg</a></td><td class="num">10.000,00\u00a0€</td>');
    expect(tabelle).toContain('<td>20.09.2026</td><td><a>Beleg</a></td><td class="num">3.000,00\u00a0€</td>');
    expect(tabelle).toMatch(/<tfoot><tr><th scope="row" colSpan="2">Herstellungskosten bisher<\/th><td class="num">18\.000,00\u00a0€<\/td>/i);
    const angaben = html.slice(html.indexOf('id="edit-heading"'));
    expect(angaben).toContain("Bezeichnung");
    expect(angaben).toContain("Notiz");
    for (const weg of ["Anschaffungsdatum", "Anschaffungskosten netto", "asset-depreciation", "Abgang", ">Art<"]) expect(angaben).not.toContain(weg);
  });

  it("nennt nach der Fertigstellung Herstellungskosten und Fertigstellung getrennt, nachträglich nur Kosten danach", () => {
    const fertig = {
      ...bau,
      account: "0380",
      acquisitionDate: "2027-02-01",
      method: "linear",
      usefulLifeMonths: 72,
      completionEntryId: "00000000-0000-4000-8000-0000000000c1",
      additions: [...bau.additions, { documentId: "00000000-0000-4000-8000-0000000000b4", documentAssetNumber: 1, date: "2027-05-04", amount: 60_000 }],
    };
    const html = seite(fertig, false);
    expect(html).toContain("Herstellungskosten 18.000,00\u00a0€, fertiggestellt am 01.02.2027");
    expect(html).toContain("Nachträgliche Herstellungskosten 600,00\u00a0€");
    expect(html).not.toContain("davon nachträglich");
    expect(html).toContain("Art und Tag kommen aus der Fertigstellung, die Herstellungskosten aus den gebuchten Belegen");
    expect(html).not.toContain("erster Beleg");
    const angaben = html.slice(html.indexOf('id="edit-heading"'));
    expect(angaben).not.toContain("Anschaffungsdatum");
    expect(angaben).not.toContain("Anschaffungskosten netto");
  });
});

describe("Seite einer fertiggestellten Anlage im Bau, Review (#3466)", () => {
  it("zählt eine Rechnung vom Tag der Fertigstellung zu den Herstellungskosten, wie asCompleted in @haben/core", () => {
    // Das Formular „Fertigstellen“ erlaubt als frühesten Tag den der letzten Kosten (min am Feld)
    const fertig = {
      ...bau,
      account: "0380",
      acquisitionDate: "2026-09-20",
      method: "linear",
      usefulLifeMonths: 72,
      completionEntryId: "00000000-0000-4000-8000-0000000000c1",
    };
    const html = seite(fertig, false);
    expect(html).toContain("Herstellungskosten 18.000,00\u00a0€, fertiggestellt am 20.09.2026");
    expect(html).not.toContain("Nachträgliche Herstellungskosten");
  });
});

describe("Nachträgliche Anschaffungskosten einer gekauften Anlage (#3938, #3466)", () => {
  it("stehen als Tabelle wie die Herstellungskosten einer Anlage im Bau, die Summe im Satz darüber", () => {
    const gekauft = {
      ...bau,
      name: "Werkbank",
      account: "0490",
      method: "linear",
      usefulLifeMonths: 72,
      constructionAccount: null,
      constructionStart: null,
      additions: [{ documentId: "00000000-0000-4000-8000-0000000000b2", documentAssetNumber: 1, date: "2026-06-15", amount: 50_000 }],
    };
    const html = seite(gekauft, false);
    expect(html).toContain("Anschaffungskosten zusammen 10.500,00\u00a0€, davon nachträglich");
    const tabelle = html.slice(html.indexOf('aria-label="Nachträgliche Anschaffungskosten"'));
    expect(tabelle).toContain('<td>15.06.2026</td><td><a>Beleg</a></td><td class="num">500,00\u00a0€</td>');
    expect(tabelle.slice(0, tabelle.indexOf("</table>"))).not.toContain("<tfoot>");
  });

  it("nennt im Satz die Summe der nachträglichen Kosten wie auf main (davon nachträglich: …), bei mehreren Rechnungen zusammen", () => {
    const gekauft = {
      ...bau,
      name: "Werkbank",
      account: "0490",
      method: "linear",
      usefulLifeMonths: 72,
      constructionAccount: null,
      constructionStart: null,
      additions: [
        { documentId: "00000000-0000-4000-8000-0000000000b2", documentAssetNumber: 1, date: "2026-06-15", amount: 50_000 },
        { documentId: "00000000-0000-4000-8000-0000000000b3", documentAssetNumber: 1, date: "2026-08-03", amount: 10_000 },
      ],
    };
    expect(seite(gekauft, false)).toContain("Anschaffungskosten zusammen 10.600,00\u00a0€, davon nachträglich: 600,00\u00a0€");
  });
});

describe("Tabelle der Kosten auf der Seite einer Anlage (#3466)", () => {
  it("lädt die Regeln von .report-table (auswertungen.css) wie die Liste der Anlagen, sonst steht die Tabelle ohne Abstände und Linien da", async () => {
    type Kopf = { links?: { rel: string; href: string }[] };
    const head = (Route as unknown as { options: { head: (a: { loaderData: undefined }) => Kopf } }).options.head({ loaderData: undefined });
    const { default: reportStyles } = await import("../../../styles/auswertungen.css?url");
    expect(head.links ?? []).toContainEqual({ rel: "stylesheet", href: reportStyles });
  });
});
