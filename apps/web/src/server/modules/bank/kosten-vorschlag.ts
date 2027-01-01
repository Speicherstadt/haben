import { type DirectSuggestion, direktMitKostenstelle, eindeutigeKostenstelle } from "@haben/core";

type Kostenstelle = { id: string; code: string; name: string; sphaere?: string | null };

/** Aktive Kostenstellen und die Vorgaben des Kontos */
export type KostenVorgabe = {
  stellen: ReadonlyMap<string, Kostenstelle>;
  standard: { kost1?: string | null; kost2?: string | null };
  /** Mit eingeschalteten Sphären (#3325) braucht die Buchung eine KOST1 mit Sphäre */
  sphaeren: boolean;
};

/**
 * Die früher immer gewählten Kostenstellen, sonst die Vorgaben des Kontos (#4522), und der Text dazu: Die Zeile nennt sie, denn
 * bestätigt wird genau das, was dasteht. Eine Buchungsregel (#4497) bringt keine Kostenstellen mit, für sie gelten die Vorgaben.
 * Null, wenn der Vorschlag mit Sphären keine eindeutige KOST1 mit Sphäre hat.
 */
export function kostenDesVorschlags({ kind, kosten }: DirectSuggestion, vorgabe: KostenVorgabe | undefined) {
  if (!vorgabe || !direktMitKostenstelle(kind)) return { ids: {}, anzeige: {} };
  const stelle = (dimension: "kost1" | "kost2") => vorgabe.stellen.get(eindeutigeKostenstelle(kosten?.[dimension]) ?? vorgabe.standard[dimension] ?? "");
  const kost1 = stelle("kost1");
  const kost2 = stelle("kost2");
  if (vorgabe.sphaeren && (!kost1?.sphaere || (kosten?.kost1?.length ?? 0) > 1)) return null;
  // Zu zweit ohne Namen, damit beide in eine Zeile passen
  const text = (name: string, k: Kostenstelle | undefined) => (k ? [`${name} ${k.code}${kost1 && kost2 ? "" : ` ${k.name}`}`] : []);
  const texte = [...text("KOST1", kost1), ...text("KOST2", kost2)];
  return {
    ids: { ...(kost1 && { kost1Id: kost1.id }), ...(kost2 && { kost2Id: kost2.id }) },
    anzeige: texte.length > 0 ? { kosten: texte.join(" · ") } : {},
  };
}
