import type { Cents } from "./money.ts";
import t2020 from "./auslandspauschalen/2020.json" with { type: "json" };
import t2021 from "./auslandspauschalen/2021.json" with { type: "json" };
import t2023 from "./auslandspauschalen/2023.json" with { type: "json" };
import t2024 from "./auslandspauschalen/2024.json" with { type: "json" };
import t2025 from "./auslandspauschalen/2025.json" with { type: "json" };
import t2026 from "./auslandspauschalen/2026.json" with { type: "json" };
import t2027 from "./auslandspauschalen/2027.json" with { type: "json" };

/**
 * Pauschbeträge für Verpflegungsmehraufwendungen im Ausland (§ 9 Abs. 4a Satz 5 EStG, für Betriebsausgaben über § 4
 * Abs. 5 Satz 1 Nr. 5 EStG). Das BMF macht sie je Jahr in einem Schreiben bekannt; die Tabellen liest
 * `scripts/auslandspauschalen/bmf.ts` aus dessen PDF (`sha256` der Datei steht in der JSON-Datei). Ein Jahr ohne
 * Schreiben rechnet Haben nicht mit dem Vorjahr, außer das BMF hat dessen Beträge verlängert (2022).
 */
interface Tabelle {
  ab: number;
  zeilen: { land: string; ort?: string; ganztag: number; teil: number }[];
}

const SCHREIBEN: Record<number, { tabelle: Tabelle; quelle: string }> = {
  2020: { tabelle: t2020, quelle: "BMF-Schreiben vom 15. November 2019, IV C 5 - S 2353/19/10010 :001, BStBl I 2019 S. 1254" },
  2021: { tabelle: t2021, quelle: "BMF-Schreiben vom 3. Dezember 2020, IV C 5 - S 2353/19/10010 :002, BStBl I 2020 S. 1256" },
  // Pandemiebedingt nicht neu festgesetzt: die Beträge 2021 gelten 2022 unverändert (BMF-Schreiben vom 27. September 2021)
  2022: {
    tabelle: t2021,
    quelle: "BMF-Schreiben vom 3. Dezember 2020, BStBl I 2020 S. 1256, für 2022 verlängert mit BMF-Schreiben vom 27. September 2021",
  },
  2023: { tabelle: t2023, quelle: "BMF-Schreiben vom 23. November 2022, IV C 5 - S 2353/19/10010 :004, BStBl I 2022 S. 1654" },
  2024: { tabelle: t2024, quelle: "BMF-Schreiben vom 21. November 2023, IV C 5 - S 2353/19/10010 :005, BStBl I 2023 S. 2076" },
  2025: { tabelle: t2025, quelle: "BMF-Schreiben vom 2. Dezember 2024, IV C 5 - S 2353/19/10010 :006, BStBl I 2024 S. 1549" },
  2026: { tabelle: t2026, quelle: "BMF-Schreiben vom 5. Dezember 2025, IV C 5 - S 2353/00094/007/012, BStBl I 2025 S. 2078" },
  // Fundstelle im BStBl I 2027 am 30.12.2026 noch nicht bekannt
  2027: { tabelle: t2027, quelle: "BMF-Schreiben vom 22. Dezember 2026, IV C 5 - S 2353/00094/008/010" },
};

/** Jahre mit Auslandspauschalen in Haben */
export const AUSLANDSPAUSCHALEN_JAHRE: readonly number[] = Object.keys(SCHREIBEN).map(Number);

export interface Auslandsort {
  /** Land, bei Ländern mit Orten „Land – Ort“ wie im BMF-Schreiben; steht so an der Pauschale */
  name: string;
  /** Pauschale bei 24 Stunden Abwesenheit */
  gross: Cents;
  /** Pauschale für An- und Abreisetag und eintägig mehr als 8 Stunden */
  klein: Cents;
}

// Im Fließtext der BMF-Schreiben 2020–2027 ausdrücklich zugeordnet, nicht der allgemeine Ersatzsatz Luxemburgs.
const ZUGEORDNETE_STAATEN: Record<string, readonly string[]> = {
  Philippinen: ["Mikronesien"],
  "Trinidad und Tobago": ["Antigua und Barbuda", "Dominica", "Grenada", "Guyana", "St. Kitts und Nevis", "St. Lucia", "St. Vincent und Grenadinen", "Suriname"],
};

/** Länder und Orte eines Jahres samt im BMF-Text zugeordneten Staaten; leer, wenn Haben das Jahr nicht kennt */
export function auslandsorte(year: number): Auslandsort[] {
  return (SCHREIBEN[year]?.tabelle.zeilen ?? []).flatMap((z) => {
    const ort = { name: z.ort ? `${z.land} – ${z.ort}` : z.land, gross: z.ganztag, klein: z.teil };
    return [ort, ...(ZUGEORDNETE_STAATEN[ort.name] ?? []).map((name) => ({ ...ort, name }))];
  });
}

/** Sätze eines Landes oder Ortes im Jahr mit Fundstelle; null, wenn Haben Jahr oder Ort nicht kennt */
export function auslandsSaetze(year: number, name: string): (Auslandsort & { quelle: string }) | null {
  const ort = auslandsorte(year).find((o) => o.name === name);
  return ort ? { ...ort, quelle: SCHREIBEN[year]!.quelle } : null;
}
