import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { kontenblatt, ledgerPeriodSchema, ledgerRange, ledgerRangeDerFirma, ledgerRangeVonBis, ledgerVonBisSchema, saldenliste } from "../modules/buchhaltung/index.ts";
import { readMiddleware } from "../middleware.ts";
import { openPositions, reportYears } from "../modules/auswertungen/index.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../modules/stammdaten/index.ts";
import { gewinnermittlungImJahr, kalenderjahr } from "@haben/core";
import { today } from "../today.ts";
import { yearSchema } from "./schemas.ts";

export const getSaldenliste = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ year: yearSchema, period: ledgerPeriodSchema }))
  .handler(async ({ data }) => {
    const company = await loadCompany();
    const range = ledgerRange(wirtschaftsjahrEinstellung(company), data.year, data.period);
    const [rows, years] = await Promise.all([saldenliste(range), reportYears()]);
    // GmbH und UG bilanzieren: Bestandskonten tragen ihren Saldo aus den Vorjahren vor (saldenliste)
    const vortrag = gewinnermittlungImJahr(company, data.year) === "bilanz";
    // Ohne Vortrag fehlt auf den Konten, was aus dem Vorjahr offen ist; die Kacheln nennen dann die offenen Posten (#2106)
    const open = vortrag ? null : await openPositions(today());
    const offen = open && { forderungen: open.receivablesTotal, verbindlichkeiten: open.payablesTotal };
    return { ...range, rows, years, vortrag, kontenrahmen: company.kontenrahmen, offen };
  });

const vonBisSchema = ledgerVonBisSchema.refine((r) => yearSchema.safeParse(kalenderjahr(r.von)).success, "Jahr außerhalb des Bereichs");

export const getKontenblatt = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ account: z.string().regex(/^\d{4,8}$/), year: yearSchema, period: ledgerPeriodSchema, vonBis: vonBisSchema.optional() }))
  .handler(async ({ data }) => {
    // Von–bis (aus der BWA) statt Monat, Quartal oder Jahr
    const range = data.vonBis
      ? ledgerRangeVonBis(wirtschaftsjahrEinstellung(await loadCompany()), data.vonBis)
      : await ledgerRangeDerFirma(data.year, data.period);
    return { ...range, ...(await kontenblatt(data.account, range)) };
  });
