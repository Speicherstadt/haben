import { DARLEHEN_LAUFZEITEN, DARLEHEN_ZWECKE, DARLEHENSGEBER } from "@haben/core";
import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { datumImBereich } from "../../lib/jahre.ts";
import { authMiddleware } from "../middleware.ts";
import { createLoan, darlehenAnsicht, listLoanFiles, loanDefaultsSchema, loanDetail, loanSchema, updateLoanDefaults } from "../modules/bank/index.ts";
import { ownAccountsOverview } from "../modules/eigene-konten/index.ts";
import { kostenstellenZurWahl } from "../modules/kostenstellen/index.ts";
import { detailId } from "./schemas.ts";

export const getLoans = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ am: datumImBereich().optional() }))
  .handler(async ({ data: { am } }) => ({
    ...(await darlehenAnsicht(am ?? null)),
    kostenstellen: await kostenstellenZurWahl(),
    ownAccounts: (await ownAccountsOverview()).accounts,
    lenders: Object.entries(DARLEHENSGEBER).map(([value, label]) => ({ value, label })),
    terms: Object.entries(DARLEHEN_LAUFZEITEN).map(([value, label]) => ({ value, label })),
    purposes: Object.entries(DARLEHEN_ZWECKE).map(([value, label]) => ({ value, label })),
  }));

/** Detailseite: Stammdaten mit den Namen der Vorgaben, Bestand heute, Zahlungen und Unterlagen (#325) */
export const getLoan = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => {
    const detail = await loanDetail(data);
    if (!detail) throw notFound();
    return {
      ...detail,
      files: await listLoanFiles(data),
      kostenstellen: await kostenstellenZurWahl(),
      ownAccounts: (await ownAccountsOverview()).accounts,
    };
  });

export const createLoanFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(loanSchema)
  .handler(async ({ data, context }) => ({ id: await createLoan(context.user.id, data) }));

export const updateLoanDefaultsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(loanDefaultsSchema)
  .handler(async ({ data, context }) => {
    await updateLoanDefaults(context.user.id, data);
    return { ok: true };
  });
