import type { Tx } from "../../db/index.ts";
import { gbrPartnerWahl, gbrPrivatZeilen, type loadCompany } from "../stammdaten/index.ts";

/** Wie gebucht wird: in der GbR der Gesellschafter einer Privateinlage oder eines Privatanteils (#2540) */
export interface BelegBuchenOptionen {
  gbrPartnerNumber?: number;
}

/**
 * GbR (#2540): Privateinlage und Privatanteil gehören dem gewählten Gesellschafter, je Buchung, die ein Privatkonto berührt:
 * der Beleg, wenn seine Zeilen eines berühren, die getrennt gebuchte Zahlung (#2147), wenn er privat bezahlt ist.
 */
export async function belegGesellschafter(
  tx: Tx,
  company: Awaited<ReturnType<typeof loadCompany>>,
  lines: readonly { account: string }[],
  zahlungPrivat: boolean,
  gewaehlt: number | undefined,
): Promise<{ beleg: number | null; zahlung: number | null }> {
  const beleg = gbrPrivatZeilen(company, lines);
  const zahlung = company.rechtsform === "gbr" && zahlungPrivat;
  const partner = await gbrPartnerWahl(tx, beleg || zahlung, gewaehlt);
  return { beleg: beleg ? partner : null, zahlung: zahlung ? partner : null };
}
