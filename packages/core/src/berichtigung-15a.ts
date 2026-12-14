import type { Cents } from "./money.ts";

/*
 * Berichtigung des Vorsteuerabzugs nach § 15a UStG für die Umsatzsteuererklärung (#3144). Haben rechnet sie nicht (#1810):
 * Die Steuerberatung rechnet, Haben nimmt die Beträge und Gründe an und meldet sie. Aufbau wie im Vordruck USt 2 A 2026
 * (Abschnitt „Berichtigung des Vorsteuerabzugs“), Wortlaut der Gründe aus der ERiC-Jahresdokumentation E50 2026
 * (ERiC 45.2.6.0, E50-2026.xsd, Ber_VoSt_15a).
 */

/** Gründe der Änderung der Verhältnisse, in der Reihenfolge des Vordrucks; die letzten drei sind Nutzungsänderungen */
export const BERICHTIGUNG_15A_GRUENDE = {
  veraeusserung: "Veräußerung",
  entnahme: "Lieferung im Sinne des § 3 Absatz 1b UStG",
  besteuerungsform: "Wechsel der Besteuerungsform, § 15a Absatz 7 UStG",
  kleinunternehmer: "Wechsel der Besteuerungsform im Rahmen der Kleinunternehmer-Regelung",
  vermietung:
    "Nutzungsänderung: Übergang von steuerpflichtiger zu steuerfreier Vermietung oder umgekehrt beziehungsweise Änderung des Verwendungsschlüssels bei gemischt genutzten Grundstücken (insbesondere bei Mieterwechsel)",
  eigennutzung:
    "Nutzungsänderung: steuerfreie Vermietung bisher eigengewerblich genutzter Räume oder umgekehrt; Übergang von einer Vermietung für NATO- oder ähnliche Zwecke zu einer nach § 4 Nummer 12 UStG steuerfreien Vermietung",
  andere: "Nutzungsänderung: andere Gründe für die geänderte Beurteilung des Vorsteuerabzugs",
} as const;

export type Berichtigung15aGrund = keyof typeof BERICHTIGUNG_15A_GRUENDE;
export const BERICHTIGUNG_15A_GRUND_KEYS = Object.keys(BERICHTIGUNG_15A_GRUENDE) as [Berichtigung15aGrund, ...Berichtigung15aGrund[]];

/** Gründe, die im Vordruck unter „Nutzungsänderung, und zwar“ stehen */
export const NUTZUNGSAENDERUNG_15A: readonly Berichtigung15aGrund[] = ["vermietung", "eigennutzung", "andere"];

/**
 * Beträge der Berichtigung in Cent, nie negativ: je Art des Wirtschaftsguts nachträglich abziehbar und zurückzuzahlen.
 * Grundstücke und Gebäude (§ 15a Abs. 1 Satz 2 UStG, zehn Jahre), andere Wirtschaftsgüter und sonstige Leistungen (§ 15a
 * Abs. 1 Satz 1 UStG, fünf Jahre), nur einmalig verwendete (§ 15a Abs. 2 UStG).
 */
export interface Berichtigung15a {
  grundstueckeAbziehbar: Cents;
  grundstueckeZurueck: Cents;
  andereAbziehbar: Cents;
  andereZurueck: Cents;
  einmaligAbziehbar: Cents;
  einmaligZurueck: Cents;
  gruende: readonly Berichtigung15aGrund[];
  /** Begründung bei „andere Gründe“; geht an ELSTER */
  begruendung?: string | null;
}

/** Summen wie im Vordruck 2026, Zeile 108: nachträglich abziehbar und zurückzuzahlen (E3008901, E3008902) */
export function berichtigung15aSummen(b: Berichtigung15a | null | undefined): { abziehbar: Cents; zurueck: Cents } {
  if (!b) return { abziehbar: 0, zurueck: 0 };
  return {
    abziehbar: b.grundstueckeAbziehbar + b.andereAbziehbar + b.einmaligAbziehbar,
    zurueck: b.grundstueckeZurueck + b.andereZurueck + b.einmaligZurueck,
  };
}
