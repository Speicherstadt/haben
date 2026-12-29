import { type Cents, ohneUnsichtbares, skontoOffer, tageBis } from "@haben/core";
import { perLastschrift, readEInvoice } from "@haben/dokumente";
import { inArray } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";
import { type TransferCandidate, transferCandidates } from "./sepa-transfers.ts";

/** So viele Tage vor dem Ende einer Skontofrist erinnern Übersicht und Fristen-Mail */
export const SKONTO_VORLAUF_TAGE = 7;

/** So viele Tage vor der Fälligkeit erinnern sie, damit die Überweisung rechtzeitig ankommt */
export const FAELLIG_VORLAUF_TAGE = 3;

/** Ein Beleg, den man jetzt überweisen sollte: Sein Skonto läuft bald ab, oder er ist (bald) fällig */
export interface FaelligeZahlung {
  documentId: string;
  supplierName: string;
  /** Offener Betrag ohne Abzug */
  open: Cents;
  /** Letzter Tag der Skontofrist, ohne Skonto die Fälligkeit */
  datum: string;
  /** Abzug bis `datum` in Cent und Satz in Basispunkten; null = bald fällig, fällig oder überfällig */
  skonto: { amount: Cents; percent: number } | null;
}

/** Läuft ein Skonto bald ab, zählt der Beleg nur damit, auch wenn er schon fällig ist */
function zahlung(c: TransferCandidate, today: string): FaelligeZahlung | null {
  const basis = { documentId: c.documentId, supplierName: ohneUnsichtbares(c.supplierName).replace(/\s+/g, " ").trim() || "Lieferant fehlt", open: c.open };
  const angebot = c.documentDate ? skontoOffer(c.skontoTerms, c.documentDate, today, c.open) : null;
  if (angebot && tageBis(angebot.until, today) <= SKONTO_VORLAUF_TAGE)
    return { ...basis, datum: angebot.until, skonto: { amount: angebot.amount, percent: angebot.term.percent } };
  return c.dueDate && tageBis(c.dueDate, today) <= FAELLIG_VORLAUF_TAGE ? { ...basis, datum: c.dueDate, skonto: null } : null;
}

/** Zahlungsart je Datei (SHA-256): Die Datei ändert sich nie, und die Übersicht fragt bei jedem Aufruf */
const einzugJeDatei = new Map<string, boolean>();

async function zieht(sha256: string, datei: { mimeType: string; filename: string }): Promise<boolean> {
  const bekannt = einzugJeDatei.get(sha256);
  if (bekannt !== undefined) return bekannt;
  const bytes = await loadFile(sha256);
  // Eine kaputte Datei bleibt kaputt: einmal melden, nicht bei jedem Aufruf
  const eRechnung = await readEInvoice({ bytes, ...datei }).catch((error: unknown) => {
    console.warn(`Zahlungserinnerung: Datei ${sha256} nicht als E-Rechnung lesbar`, error);
    return null;
  });
  const einzug = eRechnung !== null && perLastschrift(eRechnung.xml);
  einzugJeDatei.set(sha256, einzug);
  return einzug;
}

/**
 * Nimmt die Belege heraus, die der Lieferant selbst abbucht. Haben weiß das nur aus der E-Rechnung; lässt sich die
 * Datei nicht lesen, bleibt die Erinnerung. Gefragt wird die Datei selbst: `extractedBy` nennt nach einer Auslesung durch
 * die KI und an Duplikaten keine E-Rechnung.
 */
async function ohneLastschrift(zahlungen: FaelligeZahlung[]): Promise<FaelligeZahlung[]> {
  if (zahlungen.length === 0) return [];
  const dateien = await db
    .select({ id: schema.documents.id, sha256: schema.documents.sha256, filename: schema.documents.filename, mimeType: schema.documents.mimeType })
    .from(schema.documents)
    .where(
      inArray(
        schema.documents.id,
        zahlungen.map((z) => z.documentId),
      ),
    );
  const eingezogen = new Set<string>();
  for (const { id, sha256, filename, mimeType } of dateien) {
    try {
      if (await zieht(sha256, { mimeType, filename })) eingezogen.add(id);
    } catch (error) {
      console.warn(`Zahlungserinnerung: Datei zum Beleg ${id} nicht gelesen`, error);
    }
  }
  return zahlungen.filter((z) => !eingezogen.has(z.documentId));
}

/**
 * Belege, die man selbst überweisen muss und an die Haben erinnert, die früheste Frist zuerst: offen und über das
 * Geschäftskonto zu bezahlen (`transferCandidates`), ohne Lastschrift und ohne die schon per SEPA-Datei angewiesenen (#4377)
 */
export async function faelligeZahlungen(today: string): Promise<FaelligeZahlung[]> {
  const zahlungen = (await transferCandidates())
    .filter((c) => c.transfers.length === 0)
    .map((c) => zahlung(c, today))
    .filter((z) => z !== null);
  return (await ohneLastschrift(zahlungen)).sort((a, b) => a.datum.localeCompare(b.datum));
}
