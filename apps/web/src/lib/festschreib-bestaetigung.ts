import type { UmsatzgrenzeBestaetigung } from "./kleinunternehmer.ts";

/** Was die Person vor dem Festschreiben in einer Rückfrage bestätigt hat: Umsatzgrenze (§ 19 UStG) oder 0 % auf „Regulär“ */
export type FestschreibBestaetigung = { umsatzgrenze?: UmsatzgrenzeBestaetigung; nullsatz?: boolean };
