import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "../middleware.ts";
import { legacyVoucherDetail } from "../modules/archiv/index.ts";
import { buchungenZumArchivbeleg } from "../modules/buchhaltung/index.ts";
import { detailId } from "./schemas.ts";

/** Ein Archivbeleg mit den übernommenen Buchungen, die auf ihn verweisen (#2651) */
export const getLegacyVoucher = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(({ id }: { id: string }) => ({ id: detailId(id) }))
  .handler(async ({ data }) => {
    const detail = await legacyVoucherDetail(data.id);
    if (!detail) throw notFound();
    return { ...detail, buchungen: await buchungenZumArchivbeleg(data.id) };
  });
