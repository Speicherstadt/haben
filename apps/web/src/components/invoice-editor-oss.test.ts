import { describe, expect, it, vi } from "vitest";

/*
 * Sätze der Positionen im One-Stop-Shop, wenn Behandlung, Land, Kunde oder Artikel wechseln. Die Hook-Laufzeit ist dieselbe
 * wie in invoice-editor-kundenwechsel.test.ts.
 */

const laufzeit = vi.hoisted(() => {
  const slots: { value: unknown; queue: unknown[] }[] = [];
  let index = 0;
  return {
    slots,
    beginne() {
      index = 0;
    },
    useState(init: unknown) {
      const i = index++;
      if (!slots[i]) slots[i] = { value: typeof init === "function" ? (init as () => unknown)() : init, queue: [] };
      const slot = slots[i]!;
      return [slot.value, (update: unknown) => slot.queue.push(update)];
    },
    useRef(init: unknown) {
      const i = index++;
      if (!slots[i]) slots[i] = { value: { current: init }, queue: [] };
      return slots[i]!.value;
    },
    anwenden() {
      let geaendert = false;
      for (const slot of slots) {
        for (const update of slot.queue.splice(0)) {
          slot.value = typeof update === "function" ? (update as (prev: unknown) => unknown)(slot.value) : update;
          geaendert = true;
        }
      }
      return geaendert;
    },
  };
});

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: laufzeit.useState,
  useRef: laufzeit.useRef,
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: () => {},
  useLayoutEffect: () => {},
}));
vi.mock("react-dom", () => ({ flushSync: (fn: () => void) => fn() }));
vi.mock("@tanstack/react-start", async (o) => ({ ...(await o<object>()), useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));

const { useInvoiceEditorState } = await import("./use-invoice-editor-state.ts");
const { useInvoiceEditorFigures } = await import("./use-invoice-editor-figures.ts");

const { useInvoiceEditorArticles } = await import("./use-invoice-editor-articles.ts");
const { appendLine, kautionActions } = await import("./QuoteLines.tsx");

const artikel = {
  id: "a1",
  number: "A-1",
  description: "Schulung",
  detail: "Ein Tag vor Ort",
  descriptionEn: "Training",
  detailEn: "One day on site",
  unitPrice: 90_000,
  unit: "Tag",
  taxRate: 1900,
  requiredFields: [],
};
const kunde = (id: string, mehr: object) => ({
  id,
  name: `Kunde ${id}`,
  ort: "Tübingen",
  kundennummer: null,
  ustId: "",
  isCustomer: true,
  land: "DE",
  leitwegId: "",
  defaultFormat: null,
  skonto: null,
  language: "de",
  lastUsed: null,
  ...mehr,
});

const stufe = (days: number, percent: number) => ({ days, percent });
const person = (id: string, contactId: string, isDefault = false) => ({ id, contactId, name: `Person ${id}`, anrede: "", deactivated: false, isDefault });

const kontext = {
  contacts: [
    kunde("london", { language: "en", land: "GB" }),
    kunde("bau", { taxTreatment: "bauleistung_13b", taxExemption: null }),
    kunde("lang", { paymentTermDays: 60, skonto: [stufe(14, 300), stufe(45, 100)] }),
    kunde("kurz", { paymentTermDays: 7 }),
    kunde("skonto", { skonto: [stufe(20, 200)] }),
    kunde("rahmen", { buyerOrderReference: "B-RAHMEN", contractReference: "RV-B" }),
    kunde("wien", { land: "AT", plz: "1010" }),
    kunde("wien2", { land: "AT", plz: "1020" }),
    kunde("bratislava", { land: "SK", plz: "81101" }),
    kunde("lyon", { land: "FR", plz: "69002" }),
  ],
  company: {},
  sellerIssues: [],
  letterIssues: [],
  numberCounters: {},
  numberFormat: "RE-{JJJJ}-{NNN}",
  numberRunning: false,
  numberMonthly: false,
  numberPerCustomer: false,
  bundesland: "BW",
  kleinunternehmer: false,
  articles: [artikel],
  textBlocks: [],
  units: [],
  abschlaege: [],
  quotes: [],
  tageskurs: false,
  companySkonto: [stufe(10, 200)],
  companyPaymentTermDays: 14,
  planTemplates: [],
  mandates: [],
  contactPersons: [person("einkauf", "lang"), person("buchhaltung", "lang", true), person("a", "kurz"), person("b", "kurz"), person("allein", "skonto")],
  bankverbindungen: [],
  standardIban: "",
};

const initial = {
  contactId: null,
  issueDate: "2026-12-18",
  serviceFrom: null,
  serviceTo: null,
  paymentTermDays: 14,
  skonto: [],
  format: "zugferd",
  intro: "",
  note: "",
  propertyRetention: false,
  groupedNumbering: false,
  attachmentsInEInvoice: false,
  deliveryAddress: null,
  taxTreatment: "regulaer",
  exemptionReason: "",
  priceMode: "netto",
  language: "de",
  variant: null,
  deducts: [],
  lines: [{ itemNumber: "A-1", description: "Schulung", detail: "Ein Tag vor Ort", quantity: 1000, unit: "Tag", unitPrice: 90_000, taxRate: 1900 }],
};

/** Die Hooks laufen hier in der nachgespielten Laufzeit, nicht in React; ohne „use“ im Namen gilt die Hook-Regel nicht für sie */
const editorZustand = useInvoiceEditorState;
const editorZahlen = useInvoiceEditorFigures;
const artikelHook = useInvoiceEditorArticles;

function render(mehr: { kleinunternehmer?: boolean; kleinunternehmerStand?: object; initial?: object; id?: string; kind?: string } = {}) {
  laufzeit.beginne();
  const state = editorZustand({
    kontext: { ...kontext, kleinunternehmer: mehr.kleinunternehmer ?? false, kleinunternehmerStand: mehr.kleinunternehmerStand },
    kind: mehr.kind ?? "rechnung",
    ...(mehr.id ? { entwurf: { id: mehr.id } } : {}),
    initial: { ...initial, ...mehr.initial },
  } as never);
  const editor = { ...state, ...editorZahlen(state) };
  return { ...editor, artikel: artikelHook(editor as never) };
}

const ort = (country: string) => ({ exemption: null, ancillary: null, foreignPlace: { country, noForeignVat: false }, assetDisposal: false }) as never;
function entwurf() {
  laufzeit.slots.length = 0;
  return (tun: (editor: ReturnType<typeof render>) => void = () => {}) => {
    tun(render());
    laufzeit.anwenden();
    return render();
  };
}
const oss = (kunde: string, land: string) => {
  const schritt = entwurf();
  schritt((e) => e.chooseContact(kunde));
  // wie OutgoingTaxFields.chooseTreatment: erst die Behandlung, dann das Land des Kunden
  schritt((e) => {
    e.chooseTreatment("oss_lieferung");
    e.chooseTaxDetails(ort(land));
  });
  return schritt;
};
const saetze = (e: ReturnType<typeof render>) => e.lines.map((l) => l.taxRate);

describe("Sätze der Positionen im One-Stop-Shop (#3657)", () => {
  it("setzt auch für einen danach eingefügten Artikel zu 19 % den Normalsatz der Slowakei", () => {
    const schritt = oss("bratislava", "SK");
    expect(saetze(schritt())).toEqual([2300]);
    expect(saetze(schritt((e) => e.artikel.insertArticle(artikel as never)))).toEqual([2300, 2300]);
  });

  it("setzt auch für einen in der Position gewählten Artikel den Normalsatz der Slowakei", () => {
    const schritt = oss("bratislava", "SK");
    expect(saetze(schritt((e) => e.artikel.pickArticle(e.lines[0]!.key, artikel as never)))).toEqual([2300]);
  });

  it("behält einen selbst gewählten ermäßigten Satz bei der anderen Behandlung und bei einem Kunden im selben Land", () => {
    const schritt = oss("wien", "AT");
    schritt((e) => e.setLines((prev) => prev.map((l) => ({ ...l, taxRate: 1000 }))));
    schritt((e) => {
      e.chooseTreatment("oss_leistung");
      e.chooseTaxDetails(ort("AT"));
    });
    expect(saetze(schritt())).toEqual([1000]);
    expect(saetze(schritt((e) => e.chooseContact("wien2")))).toEqual([1000]);
  });

  it("nimmt bei einem Kunden in einem anderen Land und beim Wechsel des Landes den Normalsatz", () => {
    const schritt = oss("wien", "AT");
    expect(saetze(schritt((e) => e.chooseContact("bratislava")))).toEqual([2300]);
    expect(saetze(schritt((e) => e.chooseTaxDetails(ort("MT"))))).toEqual([1800]);
  });

  it("nimmt beim Wechsel zurück zu regulär 19 %", () => {
    const schritt = oss("wien", "AT");
    schritt((e) => {
      e.chooseTreatment("regulaer");
      e.chooseTaxDetails({ exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false } as never);
    });
    expect(saetze(schritt())).toEqual([1900]);
  });

  it("beginnt neue Positionen und eine frühere Kaution mit dem Normalsatz, nicht mit 19 %", () => {
    const editor = { ...oss("bratislava", "SK")(), kind: "rechnung", variant: null } as never;
    const neu = (letzte: object[]) => {
      let lines = letzte;
      appendLine({ ...(editor as object), setLines: (update: (prev: object[]) => object[]) => (lines = update(letzte)), setDirty: () => {} } as never);
      return (lines.at(-1) as { taxRate: number }).taxRate;
    };
    // Gespeichert ist eine Kaution mit 0 %, im Editor steht dafür 19 %
    expect(neu([{ unit: "Stk.", taxRate: 1900, kaution: true }])).toBe(2300);
    expect(neu([])).toBe(2300);
    expect(neu([{ unit: "Stk.", taxRate: 500 }])).toBe(500);
    const patches: object[] = [];
    const [zurueck] = kautionActions(
      { ...(editor as object), updateLine: (_: number, patch: object) => patches.push(patch) } as never,
      { key: 1, kaution: true, taxRate: 1900 } as never,
    );
    zurueck!.onSelect!();
    expect(patches).toEqual([{ kaution: false, taxRate: 2300 }]);
  });
});
