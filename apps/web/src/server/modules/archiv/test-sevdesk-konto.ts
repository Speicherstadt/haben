import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * Nachgestelltes sevDesk-Konto, das sich zwischen zwei Abrufen ändert (#2645): zahlen, Zuordnung aufheben, stornieren, mit
 * Skonto ausgleichen. Alle Vorgänge sind erfunden, der Aufbau der Antworten folgt packages/import/test-fixtures/sevdesk
 * (Statusverlauf, CheckAccountTransactionLog, AccountingCorrection). Eingetragen wird zur echten Zeit des Testlaufs, denn
 * Haben ordnet Zuordnungen nach ihrem Eintrag (`create`) dem Abruf davor oder danach zu.
 */

type Art = "Invoice" | "Voucher" | "CreditNote";
type Vorgang = Record<string, unknown> & { id: string; status: string; paidAmount: number; sumGross: string };
type Zahlung = {
  betrag: number;
  datum: string;
  /** Ohne Bankumsatz (Barzahlung): sevDesk führt sie nur im Statusverlauf */
  ohneBank?: boolean;
  /** sevDesk nennt den neuen Stand, aber keine Zuordnung und keinen Eintrag dazu */
  ohneNachweis?: boolean;
  /** Rest, den eine Korrektur ausgleicht, etwa Skonto (CB) */
  korrektur?: { art: "CB" | "O"; betrag: number };
};

const FELD = { Invoice: "invoice", Voucher: "voucher", CreditNote: "creditNote" } as const;
const OFFEN = { Invoice: "200", Voucher: "100", CreditNote: "200" } as const;
const tag = (datum: string) => `${datum}T00:00:00+01:00`;
const jetzt = () => new Date().toISOString();

/** Was im Konto liegt; `nummer` zählt die Kennungen neuer Einträge */
function neuerBestand() {
  return {
    vorgaenge: { Invoice: new Map(), Voucher: new Map(), CreditNote: new Map() } as Record<Art, Map<string, Vorgang>>,
    verlauf: { Invoice: [], Voucher: [], CreditNote: [] } as Record<Art, Record<string, unknown>[]>,
    zuordnungen: [] as (Record<string, unknown> & { object: { id: string; objectName: Art } })[],
    korrekturen: [] as Record<string, unknown>[],
    zustand: { zuordnungenStatus: 200, nummer: 8000, verfremden: (body: string, _pfad: string) => body },
  };
}
type Bestand = ReturnType<typeof neuerBestand>;

const neueId = ({ zustand }: Bestand) => {
  zustand.nummer += 1;
  return String(zustand.nummer);
};

const anlegen = ({ vorgaenge }: Bestand, art: Art, id: string, felder: Record<string, unknown>) =>
  vorgaenge[art].set(id, {
    id,
    objectName: art,
    status: OFFEN[art],
    currency: "EUR",
    sumNet: "100",
    sumTax: "19",
    sumGross: "119",
    paidAmount: 0,
    payDate: null,
    taxType: "default",
    contact: { id: "1", objectName: "Contact" },
    create: "2025-11-10T10:00:00+01:00",
    ...felder,
  } as Vorgang);
const eintragen = (bestand: Bestand, art: Art, id: string, von: string, nach: string, zahlung?: { betrag: number; datum: string }) =>
  bestand.verlauf[art].push({
    id: neueId(bestand),
    objectName: `${art}Log`,
    create: jetzt(),
    [FELD[art]]: { id, objectName: art },
    fromStatus: von,
    toStatus: nach,
    [art === "Voucher" ? "amountPayed" : "ammountPayed"]: zahlung ? String(zahlung.betrag) : null,
    bookingDate: zahlung ? tag(zahlung.datum) : null,
  });

function zahlen(bestand: Bestand, art: Art, id: string, z: Zahlung) {
  const v = bestand.vorgaenge[art].get(id)!;
  const gezahlt = v.paidAmount + z.betrag;
  const neu = gezahlt + (z.korrektur?.betrag ?? 0) >= Number(v.sumGross) ? "1000" : "750";
  if (!z.ohneNachweis) {
    eintragen(bestand, art, id, v.status, neu, z);
    if (!z.ohneBank)
      bestand.zuordnungen.push({
        id: neueId(bestand),
        objectName: "CheckAccountTransactionLog",
        create: jetzt(),
        checkAccountTransaction: {
          id: `t${bestand.zustand.nummer}`,
          objectName: "CheckAccountTransaction",
          valueDate: tag(z.datum),
          checkAccount: { id: "501", objectName: "CheckAccount" },
          deletedAt: null,
        },
        // Ausgang bei Ausgaben und bei der Erstattung einer Gutschrift
        amountPaid: art === "Invoice" ? z.betrag : -z.betrag,
        bookingDate: tag(z.datum),
        object: { id, objectName: art },
      });
    if (z.korrektur)
      bestand.korrekturen.push({
        id: neueId(bestand),
        objectName: "AccountingCorrection",
        create: jetzt(),
        object: { id, objectName: art },
        ammount: String(z.korrektur.betrag),
        correctionType: z.korrektur.art,
      });
  }
  Object.assign(v, { status: neu, paidAmount: gezahlt, payDate: tag(z.datum) });
}

/** Antworten der API zum Bestand; ein schreibender Aufruf ist ein Fehler */
const antworten = ({ vorgaenge, verlauf, zuordnungen, korrekturen, zustand }: Bestand) =>
  sevdeskFakeFetch(({ path, url, method, list }) => {
    if (method !== "GET") throw new Error(`Haben darf in sevDesk nicht schreiben: ${method} ${path}`);
    const position = { id: "1", taxRate: "19", sumNet: "100", sumTax: "19", accountingType: { id: "26", objectName: "AccountingType" } };
    if (/^\/Invoice\/[^/]+\/getPositions$/.test(path)) return list([position]);
    const positionen = /^\/(Invoice|CreditNote|Voucher)Pos$/.exec(path)?.[1] as Art | undefined;
    if (positionen) {
      const nur = url.searchParams.get(`${FELD[positionen]}[id]`);
      const ids = [...vorgaenge[positionen].keys()].filter((id) => !nur || id === nur);
      return list(ids.map((id) => ({ ...position, id: `p${id}`, [FELD[positionen]]: { id, objectName: positionen } })));
    }
    if (/^\/(Invoice|CreditNote)\/[^/]+\/getPdf$/.test(path)) {
      const content = Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
      return json({ objects: { filename: "beleg.pdf", mimeType: "application/pdf", base64encoded: true, content } });
    }
    switch (path) {
      case "/Contact":
        return list([{ id: "1", name: "Kunde GmbH", customerNumber: "1001" }]);
      case "/Invoice":
        return list([...vorgaenge.Invoice.values()]);
      case "/CreditNote":
        return list([...vorgaenge.CreditNote.values()]);
      case "/Voucher":
        return list([...vorgaenge.Voucher.values()]);
      case "/CheckAccount":
        return list([{ id: "501", name: "Geschäftskonto", currency: "EUR" }]);
      case "/CheckAccountTransactionLog":
        return zustand.zuordnungenStatus === 200 ? list(zuordnungen) : json({ error: { message: "kaputt" } }, zustand.zuordnungenStatus);
      case "/AccountingCorrection":
        return list(korrekturen);
      case "/InvoiceLog":
        return list(verlauf.Invoice);
      case "/VoucherLog":
        return list(verlauf.Voucher);
      case "/CreditNoteLog":
        return list(verlauf.CreditNote);
    }
  });

export function sevdeskKonto() {
  const bestand = neuerBestand();
  const { vorgaenge, zuordnungen } = bestand;
  const antwort = antworten(bestand);
  return {
    /** Status der Zuordnungen; `verfremden` ändert den Text einer Antwort, für kaputte Daten */
    zustand: bestand.zustand,
    /** Neues, leeres Konto für den nächsten Test */
    leeren() {
      for (const art of ["Invoice", "Voucher", "CreditNote"] as const) {
        vorgaenge[art].clear();
        bestand.verlauf[art].length = 0;
      }
      zuordnungen.length = 0;
      bestand.korrekturen.length = 0;
      Object.assign(bestand.zustand, neuerBestand().zustand);
    },
    rechnung: (id: string, felder: Record<string, unknown> = {}) =>
      anlegen(bestand, "Invoice", id, { invoiceNumber: `RE-${id}`, invoiceDate: tag("2025-11-10"), invoiceType: "RE", ...felder }),
    gutschrift: (id: string, felder: Record<string, unknown> = {}) =>
      anlegen(bestand, "CreditNote", id, { creditNoteNumber: `GS-${id}`, creditNoteDate: tag("2025-11-10"), ...felder }),
    /** Ausgabebeleg (creditDebit C) */
    beleg: (id: string, felder: Record<string, unknown> = {}) =>
      anlegen(bestand, "Voucher", id, {
        description: `ER-${id}`,
        voucherDate: tag("2025-11-10"),
        voucherType: "VOU",
        creditDebit: "C",
        supplierName: "Lieferant",
        ...felder,
      }),
    zahlen: (art: Art, id: string, z: Zahlung) => zahlen(bestand, art, id, z),
    /**
     * Wie resetToOpen: Status offen, Zuordnungen gelöscht. Dass das Zahldatum stehen bleibt, ist angenommen nach einer teilweise
     * aufgehobenen Zahlung (invoice-teilzahlung-aufgehoben.json); die OpenAPI zeigt es im Beispiel leer.
     */
    aufheben(art: Art, id: string) {
      const v = vorgaenge[art].get(id)!;
      eintragen(bestand, art, id, v.status, OFFEN[art]);
      zuordnungen.splice(0, zuordnungen.length, ...zuordnungen.filter((z) => z.object.id !== id || z.object.objectName !== art));
      Object.assign(v, { status: OFFEN[art], paidAmount: 0 });
    },
    /** Stornorechnung (SR) zur Rechnung; sevDesk führt beide als bezahlt, ohne Zahlung (#472) */
    stornieren(id: string, storno: string, datum: string) {
      const v = vorgaenge.Invoice.get(id)!;
      Object.assign(v, { status: "1000", payDate: null });
      anlegen(bestand, "Invoice", storno, {
        invoiceNumber: `ST-${storno}`,
        invoiceDate: tag(datum),
        invoiceType: "SR",
        status: "1000",
        origin: { id, objectName: "Invoice" },
        sumNet: v.sumNet,
        sumTax: v.sumTax,
        sumGross: v.sumGross,
      });
    },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await antwort(input, init);
      const pfad = new URL(String(input)).pathname.replace("/api/v1", "");
      return new Response(bestand.zustand.verfremden(await res.text(), pfad), { status: res.status, headers: res.headers });
    }) as typeof fetch,
  };
}
