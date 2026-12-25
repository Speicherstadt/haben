import { eRechnungHinweis, type ERechnungStufe } from "@haben/core";
import { Icon } from "../../../components/Icon.tsx";
import { NewTabLink } from "../../../components/NewTabLink.tsx";
import { land } from "../../../lib/land.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Hinweis am Beleg, wenn der Lieferant eine E-Rechnung hätte schicken müssen (#4058). Er folgt dem Eingabestand des
 * Formulars und verschwindet, sobald Datum, Betrag oder Lieferant nicht mehr passen. Nur ein Hinweis, keine Sperre.
 */

const E_RECHNUNG_DOCS = "https://haben.app/belege.html#rechnungen-ohne-e-rechnung-ab-2027";

type Eingaben = Pick<
  DocumentFormState,
  | "locked"
  | "documentDate"
  | "serviceFrom"
  | "serviceTo"
  | "reverseCharge"
  | "parsed"
  | "foreign"
  | "euroGross"
  | "belegBetrag"
  | "supplierContactId"
  | "supplierUstId"
>;

/**
 * Die Stufe des Hinweises zum Eingabestand. Keiner an gebuchten und abgelegten Belegen und an solchen aus einem
 * Dauerbeleg: Deren Datei ist der Vertrag, und eine E-Rechnung reicht einmal (BMF-Schreiben vom 15.10.2024, Rn. 44 bis 46).
 */
export function eRechnungStufeAmBeleg(
  f: Eingaben,
  data: Pick<Detail, "eRechnung" | "zustand" | "suppliers" | "dauerbeleg">,
  inland: string = land.inland,
): ERechnungStufe | null {
  if (inland !== "DE" || f.locked || data.eRechnung || data.dauerbeleg || data.zustand === "abgelegt" || data.zustand === "in_vorlage") return null;
  const kontakt = data.suppliers.find((s) => s.id === f.supplierContactId);
  return eRechnungHinweis({
    belegdatum: f.documentDate,
    leistungVon: f.serviceFrom || null,
    leistungBis: f.serviceTo || null,
    brutto: f.foreign ? f.euroGross : f.belegBetrag,
    // Bei § 13b und Erwerb rechnet Haben die Steuer selbst aus, ausgewiesen ist keine
    steuerAusgewiesen: !f.reverseCharge && f.parsed.some((p) => p.tax !== 0),
    lieferant: {
      land: kontakt?.land ?? null,
      vatTerritory: kontakt?.vatTerritory ?? null,
      ustId: f.supplierUstId.trim().toUpperCase(),
      eInvoiceExemption: kontakt?.eInvoiceExemption ?? null,
    },
  });
}

const AUSNAHME: Record<ERechnungStufe, string> = {
  umsatzgrenze: "Ohne E-Rechnung geht es 2027 noch, wenn dein Lieferant 2026 höchstens 800.000\u00a0€ Umsatz hatte oder Kleinunternehmer ist.",
  ausnahmen: "Ohne E-Rechnung geht es ab 2028 noch, wenn dein Lieferant Kleinunternehmer ist.",
};

/** Der Hinweis über dem Formular; ohne Stufe rendert die Komponente nichts */
export function ERechnungHinweis({ stufe }: { stufe: ERechnungStufe | null }) {
  if (!stufe) return null;
  return (
    <div className="banner" role="status">
      <Icon name="alert" />
      <span>
        Für diese Rechnung kann eine E-Rechnung nötig sein. Fehlt sie, ist der Vorsteuerabzug unsicher. {AUSNAHME[stufe]} Vermerke das dann am Lieferanten unter
        „Weitere Angaben“, sonst bitte ihn um eine E-Rechnung. Buchen kannst du trotzdem. <NewTabLink href={E_RECHNUNG_DOCS}>Mehr dazu</NewTabLink>
      </span>
    </div>
  );
}
