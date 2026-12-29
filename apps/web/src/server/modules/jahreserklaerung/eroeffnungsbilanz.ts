import { type Bargruendung, bargruendungFehler, type Cents, eroeffnungsbilanz, inCents, isKapitalgesellschaft, KAPITAL_KONTEN } from "@haben/core";
import { buildEroeffnungsbilanzPdf, companyFilename } from "@haben/dokumente";
import { ebilanzTaxonomie, type ElsterClient, type ElsterResult, eroeffnungsbilanzDaten } from "@haben/elster";
import { z } from "zod";
import { UserError } from "../../errors.ts";
import { accountName, gebuchteBargruendung, ledgerRange, saldenliste } from "../buchhaltung/index.ts";
import { SPERRE, uebermitteln } from "../elster/index.ts";
import { gruendungImJahr } from "../koerperschaft/index.ts";
import { type Company, loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { jahreserklaerungAbgabe } from "./abgaben.ts";
import { abschlussVermerke } from "./abschluss-vermerke.ts";
import { ebilanzSubmissions, type EbilanzSubmitOptions, ebilanzVoraussetzungen, xmlFor } from "./ebilanz.ts";
import { firmaOf } from "./hinterlegung.ts";

/*
 * Eröffnungsbilanz einer bar gegründeten GmbH oder UG zum Gründungstag (§ 242 Abs. 1 HGB, #4172) als PDF und an das Finanzamt
 * (§ 5b Abs. 1 Satz 4 EStG). Sie kommt aus der Gründungsbuchung; fehlt diese, aus den Angaben der Seite, die Haben weder bucht
 * noch speichert. Spätere Buchungen, auch die Einzahlung, ändern sie nicht. Im Protokoll und bei den Vermerken ist sie ein
 * eigenes Formular neben der E-Bilanz des Jahres.
 */

export class EroeffnungsbilanzError extends UserError {}

const FORM = "eroeffnungsbilanz" as const;

const betrag = inCents(z.number().int().min(0));
/** Angaben ohne Gründungsbuchung, in Cent; die Regeln prüft `bargruendungFehler` */
export const bargruendungSchema = z.object({ stammkapital: betrag, eingefordert: betrag });

interface Rahmen {
  company: Company;
  rechtsform: "gmbh" | "ug";
  /** Gründungstag */
  tag: string;
  /** Aus der Gründungsbuchung, sonst null */
  gebucht: Bargruendung | null;
}

/** Gesellschaft und Gründungsbuchung, mit `year` nur im Jahr der Gründung; sonst, warum es keine Eröffnungsbilanz gibt */
async function rahmenOf(year?: number): Promise<Rahmen | string> {
  const company = await loadCompany();
  const { rechtsform } = company;
  const tag = year === undefined ? company.foundedOn : gruendungImJahr(company, year);
  if (!isKapitalgesellschaft(rechtsform) || !tag)
    return "Eine Eröffnungsbilanz gibt es nur im Jahr der Gründung einer GmbH oder UG. Das Gründungsdatum steht in den Firmendaten.";
  const gebucht = await gebuchteBargruendung();
  if (gebucht === "sacheinlage") return "Am Gründungstag ist eine Sacheinlage gebucht. Haben kennt nur die Eröffnungsbilanz einer Bargründung.";
  return { company, rechtsform, tag, gebucht: gebucht && { stammkapital: gebucht.stammkapital, eingefordert: gebucht.eingefordert } };
}

async function rahmenOderFehler(year?: number): Promise<Rahmen> {
  const rahmen = await rahmenOf(year);
  if (typeof rahmen === "string") throw new EroeffnungsbilanzError(rahmen);
  return rahmen;
}

/** Die Buchung gilt vor den Angaben der Seite, sonst wichen Bilanz und Bücher voneinander ab */
function gruendungOf({ rechtsform, gebucht }: Rahmen, angaben: Bargruendung | undefined): Bargruendung {
  if (gebucht) return gebucht;
  const gruendung = angaben ?? { stammkapital: 0, eingefordert: 0 };
  const fehler = Object.values(bargruendungFehler(rechtsform, gruendung));
  if (fehler.length > 0) throw new EroeffnungsbilanzError(fehler.join(" "));
  return gruendung;
}

/**
 * Vorschlag aus den Kapitalkonten des Gründungsjahres, etwa nach einem DATEV-Import, der das Stammkapital erst bei der
 * Einzahlung bucht. Nur, wenn er als Bargründung aufgeht: Ein Teil des Stammkapitals sähe sonst wie das ganze aus.
 */
async function ausKapitalkonten(year: number, { company, rechtsform }: Rahmen): Promise<Bargruendung | null> {
  const konten = KAPITAL_KONTEN[company.kontenrahmen];
  const rows = await saldenliste(ledgerRange(wirtschaftsjahrEinstellung(company), year), { aufgeloest: true });
  const haben = (account: string): Cents =>
    rows.filter((r) => r.kontenrahmen === company.kontenrahmen && r.account === account).reduce((sum, r) => sum + r.habenJahr - r.sollJahr - r.vortrag, 0);
  const stammkapital = haben(konten.gezeichnet);
  const gruendung = { stammkapital, eingefordert: stammkapital + haben(konten.nichtEingefordert) };
  return Object.keys(bargruendungFehler(rechtsform, gruendung)).length > 0 ? null : gruendung;
}

/** Stand der Eröffnungsbilanz für die Seite Jahresabschluss im Jahr der Gründung; sonst null, auch bei einer Sacheinlage */
export async function eroeffnungsbilanzStand(year: number) {
  const rahmen = await rahmenOf(year);
  if (typeof rahmen === "string") return null;
  const { company, rechtsform, tag, gebucht } = rahmen;
  const [history, vermerke] = await Promise.all([ebilanzSubmissions(year, FORM), abschlussVermerke(year)]);
  const zuletzt = bargruendungSchema.safeParse(history[0]?.gruendung);
  return {
    stichtag: tag,
    rechtsform,
    nameFehlt: !firmaOf(company).name.trim(),
    gebucht: gebucht !== null,
    /** Vorbelegung der Angaben ohne Buchung: zuletzt geprüft oder gesendet, sonst aus den Kapitalkonten */
    vorschlag: gebucht ?? (zuletzt.success ? zuletzt.data : await ausKapitalkonten(year, rahmen)),
    issues: ebilanzVoraussetzungen(year, company, taxonomieOf(year, rahmen)),
    history,
    sent: history.find((h) => h.kind === "send" && h.ok) ?? null,
    vermerk: vermerke.eroeffnungsbilanz,
  };
}

const taxonomieOf = (year: number, { company, tag }: Rahmen) => ebilanzTaxonomie(year, company.wirtschaftsjahrBeginn, tag);

export async function eroeffnungsbilanzPdf(today: string, angaben?: Bargruendung): Promise<{ filename: string; pdf: Uint8Array }> {
  const rahmen = await rahmenOderFehler();
  const gruendung = gruendungOf(rahmen, angaben);
  const firma = firmaOf(rahmen.company);
  if (!firma.name.trim()) throw new EroeffnungsbilanzError("Der Name der Gesellschaft fehlt in den Firmendaten.");
  return {
    filename: companyFilename(`Eroeffnungsbilanz-${rahmen.tag}`, firma.name, "pdf"),
    pdf: buildEroeffnungsbilanzPdf(eroeffnungsbilanz(firma, { tag: rahmen.tag, ...gruendung }), today),
  };
}

export interface EroeffnungsbilanzSubmitOptions extends Omit<EbilanzSubmitOptions, "berichtigung"> {
  /** Ohne Gründungsbuchung: Angaben der Seite */
  gruendung?: Bargruendung | undefined;
}

/** Prüft oder übermittelt die Eröffnungsbilanz über das ELSTER-Gateway, unabhängig vom Abschluss des Jahres */
export function submitEroeffnungsbilanz(actor: string, year: number, client: ElsterClient, options: EroeffnungsbilanzSubmitOptions): Promise<ElsterResult> {
  return uebermitteln(client, {
    actor,
    sperre: SPERRE.jahreserklaerung(FORM, year),
    vorgang: options.kind,
    herstellerId: options.herstellerId,
    pin: options.pin,
    vorbereiten: async ({ test, herstellerId }) => {
      const rahmen = await rahmenOderFehler(year);
      const { company, rechtsform, tag, gebucht } = rahmen;
      const gruendung = gruendungOf(rahmen, options.gruendung);
      const taxonomie = taxonomieOf(year, rahmen);
      const offen = ebilanzVoraussetzungen(year, company, taxonomie);
      if (offen.length > 0) throw new EroeffnungsbilanzError(offen.map((i) => i.text).join(" "));
      if (options.kind === "send") await sendbar(year, tag, options.today);
      const { kontenrahmen } = company;
      const daten = {
        rechtsform,
        beginnMonat: company.wirtschaftsjahrBeginn,
        gruendung: tag,
        taxonomie,
        ...eroeffnungsbilanzDaten(gruendung, gebucht && { kontenrahmen, kontoName: (account) => accountName(kontenrahmen, account) }),
      };
      return {
        xml: xmlFor(year, company, daten, test, herstellerId, options.today),
        daten: { form: FORM, year, figures: { ...daten, gruendung, stichtag: tag }, correctsId: null },
      };
    },
    abgabe: jahreserklaerungAbgabe,
  });
}

/** Einmal und nicht vor dem Tag nach dem Stichtag (Technischer Leitfaden 6.9 und 6.10, Tz. B.14.3.1.4) */
async function sendbar(year: number, tag: string, today: string): Promise<void> {
  if (tag >= today) throw new EroeffnungsbilanzError("Die Eröffnungsbilanz lässt sich erst ab dem Tag nach der Gründung senden.");
  if ((await ebilanzSubmissions(year, FORM)).some((h) => h.kind === "send" && h.ok))
    throw new EroeffnungsbilanzError("Diese Eröffnungsbilanz ist schon übermittelt. Eine berichtigte geht über die Steuerberatung.");
  if ((await abschlussVermerke(year)).eroeffnungsbilanz)
    throw new EroeffnungsbilanzError("Die Eröffnungsbilanz ist als außerhalb von Haben übermittelt vermerkt; Haben sendet sie nicht noch einmal.");
}
