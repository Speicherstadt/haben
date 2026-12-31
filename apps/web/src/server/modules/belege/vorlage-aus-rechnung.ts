import { type Cents, folgezeitraum, terminAbStichtag } from "@haben/core";
import { z } from "zod";
import { type DauerbelegAnfang, type DauerbelegValues, naechsterMonatserster } from "../../../lib/dauerbeleg-werte.ts";
import { LEERE_LAUFZEIT } from "../../../lib/vertragslaufzeit.ts";
import { einzigeVertragsnummer } from "./beleg-einordnung.ts";
import { type Belegposition, loadPositionen } from "./positionen.ts";
import { bruttoPosition, erlaubt, istSatz, jeSatzUndKonto, lieferantenKontakt, mitNutzbarenKonten } from "./vorlage-aus-umsatz.ts";

/*
 * „Als Dauerbeleg anlegen“ an einer gewöhnlichen Rechnung (#4479): füllt das Formular aus den gespeicherten Angaben des Belegs,
 * nicht aus der Auslesung. So zählen Korrekturen von Hand, und es geht auch mit einer E-Rechnung.
 */

interface Rechnung {
  id: string;
  supplierName: string;
  supplierUstId: string;
  supplierContactId: string | null;
  payment: DauerbelegValues["payment"];
  currency: string;
  net: Cents;
  tax: Cents;
  privateShare: number;
  serviceFrom: string | null;
  serviceTo: string | null;
  extraction: Record<string, unknown> | null;
}

type Position = DauerbelegValues["amounts"][number];
type Zeile = Pick<Belegposition, "taxRate" | "net" | "tax" | "category" | "ownAccountId" | "description">;

const VERTRAGSNUMMER_MAX = 100;
const vertragsnummern = z.union([z.string(), z.array(z.string())]);

const STEUER_FEHLT =
  "Die Umsatzsteuer der Rechnung ist nicht übernommen: Ein Dauerbeleg kennt nur Beträge in Euro ab 0 € zu 19, 7 oder 0 %. Deshalb steht hier der Bruttobetrag ohne Umsatzsteuer.";

/**
 * Beträge je Satz und Kategorie. Trägt ein Dauerbeleg eine Zeile nicht (anderer Satz, Abzug, Fremdwährung), steht der
 * Bruttobetrag ohne Umsatzsteuer da: Nur die übrigen Zeilen sähen vollständig aus. Eine Kategorie, die ein Dauerbeleg nicht
 * kennt, bleibt zu wählen.
 */
export function positionenDerRechnung(zeilen: readonly Zeile[], brutto: Cents, inEuro: boolean): Position[] {
  const uebernehmbar = zeilen.flatMap(({ taxRate, net, tax, category, ownAccountId, description }) =>
    istSatz(taxRate) && net >= 0 && tax >= 0
      ? [{ taxRate, net, tax, category: erlaubt(category) ? category : "", ownAccountId: erlaubt(category) ? ownAccountId : null, description }]
      : [],
  );
  if (!inEuro || zeilen.length === 0 || uebernehmbar.length !== zeilen.length) return [bruttoPosition(brutto, zeilen)];
  return jeSatzUndKonto(uebernehmbar).map(({ gleiche, ...zeile }) => ({
    ...zeile,
    description: [...new Set(gleiche.map((z) => z.description.trim()).filter((text) => text !== ""))].join(", ").slice(0, 200),
  }));
}

/** Intervall und erster Termin nach dem Zeitraum; liegt der zurück, der erste ab heute, sonst entstünden Belege für vergangene Jahre */
function termine(rechnung: Rechnung, heute: string): Pick<DauerbelegAnfang, "recurrence" | "nextDate" | "anchorDay"> {
  const folge = folgezeitraum(rechnung.serviceFrom, rechnung.serviceTo);
  if (!folge) {
    const nextDate = naechsterMonatserster(heute);
    return { recurrence: "", nextDate, anchorDay: Number(nextDate.slice(8, 10)) };
  }
  const anchorDay = Number(rechnung.serviceFrom!.slice(8, 10));
  return { recurrence: folge.recurrence, nextDate: terminAbStichtag({ ...folge, anchorDay }, heute), anchorDay };
}

function vertragsnummer(extraction: Record<string, unknown> | null): string {
  const gelesen = vertragsnummern.safeParse(extraction?.vertragsnummer);
  const nummer = gelesen.success ? einzigeVertragsnummer(gelesen.data) : "";
  return nummer.length <= VERTRAGSNUMMER_MAX ? nummer : "";
}

export async function rechnungsWerte(rechnung: Rechnung, heute: string): Promise<{ hinweis: string | null; initial: DauerbelegAnfang }> {
  // Der Privatanteil eines Altbelegs steht nicht in den Positionen; er lässt die Kategorie offen
  const zeilen = (await loadPositionen(rechnung.id)).map((z) => (rechnung.privateShare > 0 ? { ...z, category: null } : z));
  const amounts = await mitNutzbarenKonten(positionenDerRechnung(zeilen, rechnung.net + rechnung.tax, rechnung.currency === "EUR"));
  const kontakt = await lieferantenKontakt(rechnung.supplierContactId, null);
  const supplierName = rechnung.supplierName.trim() || (kontakt?.name ?? "");
  const taxShown = amounts.some((a) => a.tax !== 0);
  return {
    hinweis: rechnung.tax !== 0 && !taxShown ? STEUER_FEHLT : null,
    initial: {
      name: supplierName.slice(0, 200),
      supplierName,
      supplierUstId: rechnung.supplierUstId || (kontakt?.ustId ?? ""),
      supplierContactId: kontakt?.id ?? null,
      reference: vertragsnummer(rechnung.extraction),
      payment: rechnung.payment,
      amounts,
      taxShown,
      kleinbetrag: false,
      note: "",
      ...termine(rechnung, heute),
      // Wann der Vertrag begann, sagt eine Rechnung nicht
      startDate: null,
      endDate: null,
      dueDays: 0,
      laufzeit: LEERE_LAUFZEIT,
    },
  };
}
