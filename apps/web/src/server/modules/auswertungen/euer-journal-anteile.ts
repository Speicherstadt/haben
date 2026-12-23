import {
  euerKostenanteile,
  istEuerSteueranteil,
  saldierterKostenstand,
  zahlungsStand,
  type BasisPoints,
  type EuerKostenanteil,
  type Kontenrahmen,
  type TaxShare,
} from "@haben/core";
import { satzZumErloesSchluessel } from "../rechnungen/index.ts";
import type { Verrechnung } from "./euer-journal-ausgleiche.ts";
import { offenerPosten, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";

export const offenerSaldo = (b: Buchung) => b.zeilen.filter((z) => offenerPosten(b.kontenrahmen, z)).reduce((s, z) => s + z.debit - z.credit, 0);

export type Rechnungskosten = Map<string, (EuerKostenanteil[] | undefined)[]>;

function kostenZusammen(a: EuerKostenanteil[] | undefined, b: EuerKostenanteil[] | undefined, vorzeichen: 1 | -1 = 1) {
  if (!a && !b) return undefined;
  const gruppen = new Map<string, EuerKostenanteil>();
  const add = (teil: EuerKostenanteil, faktor: number) => {
    const key = JSON.stringify([teil.kost1, teil.kost2]);
    gruppen.set(key, { ...teil, betrag: (gruppen.get(key)?.betrag ?? 0) + faktor * teil.betrag });
  };
  for (const teil of a ?? []) add(teil, 1);
  for (const teil of b ?? []) add(teil, vorzeichen);
  return [...gruppen.values()];
}

/** Zeile einer Rechnung; `neuerSatz` an einer leeren Zeile, deren Steuersatz erst eine Gegenrechnung einführt (mitNeuenSaetzen) */
type RechnungsZeile = Zeile & { neuerSatz?: BasisPoints };

const zeilenSchluessel = (z: Zeile) => `${z.account}|${z.taxCode ?? ""}`;

/**
 * Zeilen der Rechnung und je eine leere für jede Zeile der Gegenrechnungen mit einem Steuersatz, den die Rechnung nicht hat:
 * Eine Korrektur berichtigt 19 % auf 7 % (#3862). Erst darauf kann restNachVerrechnungen dieses Entgelt stellen.
 */
export function mitNeuenSaetzen(zeilen: Zeile[], verrechnungen: readonly Verrechnung[]): RechnungsZeile[] {
  const saetze = new Set(zeilen.flatMap((z) => (z.taxCode ? [satzZumErloesSchluessel(z.taxCode)] : [])));
  const neu = new Map<string, RechnungsZeile>();
  for (const z of verrechnungen.flatMap((v) => v.zeilen)) {
    if (!z.taxCode || saetze.has(satzZumErloesSchluessel(z.taxCode))) continue;
    neu.set(zeilenSchluessel(z), { ...z, debit: 0, credit: 0, kostenanteile: undefined, neuerSatz: satzZumErloesSchluessel(z.taxCode) });
  }
  return [...zeilen, ...neu.values()];
}

/**
 * Zeilen und offener Posten einer Rechnung nach ihren Verrechnungen: Eine Verrechnung nimmt das Entgelt der Gegenrechnung
 * weg, also deren Anteil an den Zeilen; über den Rest verteilen sich die Zahlungen. Ohne diesen Schritt teilt die EÜR eine
 * Zahlung über die volle Rechnung, während die Voranmeldung sie über den Rest teilt (#877, Befund 3).
 *
 * `gebucht` ist der gespeicherte Anteil der Zahlung, für die der Rest gilt. Eine Zahlung von vor #3862 ist ohne den neuen Satz gebucht;
 * für sie bleibt der Rest wie damals, sonst änderte sich die EÜR nachträglich und wiche von der Voranmeldung ab.
 */
function restNachVerrechnungen(
  zeilen: RechnungsZeile[],
  gesamt: number,
  verrechnungen: readonly Verrechnung[],
  gebucht: readonly TaxShare[] | undefined,
): { zeilen: Zeile[]; gesamt: number } {
  if (verrechnungen.length === 0 || gesamt === 0) return { zeilen, gesamt };
  const saldo = zeilen.map((z) => z.debit - z.credit);
  const kosten = zeilen.map((z) => z.kostenanteile);
  const jeZeile = new Map(zeilen.map((z, i) => [zeilenSchluessel(z), i]));
  // Falls die Gegenrechnung ein anderes Erlöskonto führt: je Steuerschlüssel die Zeile mit dem größten Betrag
  const jeSatz = new Map<string, number>();
  zeilen.forEach((z, i) => {
    const satz = z.taxCode ?? "";
    const alt = jeSatz.get(satz);
    if (alt === undefined || Math.abs(saldo[i]!) > Math.abs(saldo[alt]!)) jeSatz.set(satz, i);
  });
  let abgezogen = 0;
  for (const v of verrechnungen) {
    if (v.gesamt === 0 || v.betrag === 0) continue;
    // Der Anteil der Gegenrechnung an ihren eigenen Zeilen, ausgeglichen so weit wie ihr offener Posten reicht
    const anteil = zahlungsStand(v.kontenrahmen, v.zeilen, v.gesamt, Math.sign(v.gesamt) * v.betrag);
    anteil.forEach((a, i) => {
      if (a === 0) return;
      const quelle = v.zeilen[i]!;
      const ziel = jeZeile.get(zeilenSchluessel(quelle)) ?? jeSatz.get(quelle.taxCode ?? "");
      if (ziel === undefined) return;
      const { neuerSatz } = zeilen[ziel]!;
      if (neuerSatz !== undefined && !gebucht?.some((s) => s.rate === neuerSatz)) return;
      const korrektur = euerKostenanteile(quelle.kostenanteile, a);
      if (korrektur) {
        const bisher = kosten[ziel] ?? [{ kost1: null, kost2: null, betrag: saldo[ziel]! }];
        kosten[ziel] = kostenZusammen(bisher, korrektur);
      } else if (kosten[ziel]) {
        kosten[ziel] = euerKostenanteile(kosten[ziel], saldo[ziel]! + a);
      }
      saldo[ziel] = saldo[ziel]! + a;
      abgezogen += a;
    });
  }
  if (abgezogen === 0) return { zeilen, gesamt };
  return {
    zeilen: zeilen.map((z, i) => ({ ...z, debit: Math.max(saldo[i]!, 0), credit: saldo[i]! < 0 ? -saldo[i]! : 0, kostenanteile: kosten[i] })),
    gesamt: gesamt - abgezogen,
  };
}

type Kostenanteile = (EuerKostenanteil[] | undefined)[];

/** Ausgeglichener Betrag einer Rechnung und sein Anteil an ihren Zeilen, je Zeile auch nach Kostenstellen */
interface Stand {
  betrag: number;
  anteile: number[];
  kosten: Kostenanteile;
}

/** Anteil an den Zeilen, wenn `betrag` ausgeglichen ist */
function standBei(
  kr: Kontenrahmen,
  rahmen: { zeilen: Zeile[]; gesamt: number },
  betrag: number,
  herkunft: "importZahlung" | "sonst",
  mitKosten: boolean,
): Stand {
  const anteile = zahlungsStand(kr, rahmen.zeilen, rahmen.gesamt, betrag, herkunft);
  const kosten = mitKosten
    ? rahmen.zeilen.map(
        (z, i) =>
          euerKostenanteile(z.kostenanteile, anteile[i]!) ??
          saldierterKostenstand(z.kostenanteile, rahmen.gesamt, betrag) ?? [{ kost1: null, kost2: null, betrag: anteile[i]! }],
      )
    : [];
  return { betrag, anteile, kosten };
}

/** `a` plus oder minus `b`; die Länge gibt `a` vor */
const verrechneStand = (a: Stand, b: Stand, vorzeichen: 1 | -1): Stand => ({
  betrag: a.betrag + vorzeichen * b.betrag,
  anteile: a.anteile.map((v, i) => v + vorzeichen * b.anteile[i]!),
  kosten: a.kosten.map((k, i) => kostenZusammen(k, b.kosten[i], vorzeichen)),
});

/** Wie weit der Anteil je Steuersatz vom gespeicherten abweicht, am Entgelt gemessen */
function abstand(kr: Kontenrahmen, zeilen: readonly Zeile[], anteile: readonly number[], gebucht: readonly TaxShare[]): number {
  const entgelt = new Map<BasisPoints, number>();
  zeilen.forEach((z, i) => {
    if (!z.taxCode || istEuerSteueranteil(kr, z, "sonst")) return;
    const satz = satzZumErloesSchluessel(z.taxCode);
    entgelt.set(satz, (entgelt.get(satz) ?? 0) - anteile[i]!);
  });
  return [...entgelt].reduce((summe, [satz, betrag]) => summe + Math.abs(betrag - (gebucht.find((g) => g.rate === satz)?.base ?? 0)), 0);
}

/**
 * Jede Teilzahlung gegen das bereits Erfasste; eine Gegenbuchung hebt genau ihre ursprünglichen Anteile auf. Verrechnungen
 * wirken wie eine Zahlung ohne Geld: Sie nehmen das Entgelt der Gegenrechnung aus dem Mix, und zwar an ihrer Stelle in der
 * Reihenfolge der Buchungen — eine Zahlung davor verteilt sich über die volle Rechnung, eine danach über den Rest (#877).
 *
 * Eine Ausbuchung nach einer Verrechnung trägt nur ihren eigenen Anteil am Rest (erfasstVorAusbuchung) oder gleicht auch
 * frühere Zahlungen aus: bei Ist, wenn sie den ganzen Rest ausbucht, und immer, wenn sie vor #3862 gebucht ist. Welches von
 * beidem, sagt ihr gespeicherter Anteil; sonst wiche die nächste Zahlung in der EÜR von der Voranmeldung ab.
 */
export function rechnungsAnteile(
  kr: Kontenrahmen,
  zeilen: Zeile[],
  gesamt: number,
  ausgleiche: Buchung[],
  verrechnungen: readonly Verrechnung[] = [],
  kosten?: Rechnungskosten,
): Map<string, number[]> {
  const gebucht = new Map<string, Stand>();
  const ausbuchungen = ausgleiche.filter((b) => b.sourceType === "ausbuchung").map((b) => b.id);
  type Ereignis = { position: number; zahlung?: Buchung; verrechnung?: Verrechnung };
  const ereignisse: Ereignis[] = [
    ...ausgleiche.map((b) => ({ position: b.position ?? Number.MAX_SAFE_INTEGER, zahlung: b })),
    ...verrechnungen.map((v) => ({ position: v.position, verrechnung: v })),
  ].sort((a, b) => a.position - b.position);
  const mitKosten = Boolean(kosten && (zeilen.some((z) => z.kostenanteile) || verrechnungen.some((v) => v.zeilen.some((z) => z.kostenanteile))));
  const leer: Stand = { betrag: 0, anteile: zeilen.map(() => 0), kosten: mitKosten ? zeilen.map(() => undefined) : [] };
  let aktiv: Verrechnung[] = [];
  let erfasst = leer;
  for (const e of ereignisse) {
    if (e.verrechnung) {
      const v = e.verrechnung;
      // Eine Aufhebung gibt das Entgelt ab ihrer Stelle zurück; Zahlungen davor bleiben beim damaligen Rest
      aktiv = v.hebtAuf ? aktiv.filter((a) => a.id !== v.hebtAuf) : [...aktiv, v];
      continue;
    }
    const b = e.zahlung!;
    const betrag = -offenerSaldo(b);
    const original = b.reversesId ? gebucht.get(b.reversesId) : undefined;
    const anteil = () => {
      if (original) return { ...verrechneStand(leer, original, -1), betrag };
      const rahmen = restNachVerrechnungen(zeilen, gesamt, aktiv, b.anteile);
      const stand = (bis: number) => standBei(kr, rahmen, bis, b.sourceType === "import" ? "importZahlung" : "sonst", mitKosten);
      const danach = stand(erfasst.betrag + betrag);
      const mitAusgleich = verrechneStand(danach, erfasst, -1);
      if (b.sourceType !== "ausbuchung" || !b.anteile || !verrechnungen.some((v) => v.position < e.position)) return mitAusgleich;
      const ausgebucht = ausbuchungen.flatMap((id) => gebucht.get(id) ?? []).reduce((summe, teil) => verrechneStand(summe, teil, 1), leer);
      const fuerSich = verrechneStand(danach, verrechneStand(stand(erfasst.betrag - ausgebucht.betrag), ausgebucht, 1), -1);
      return abstand(kr, zeilen, fuerSich.anteile, b.anteile) < abstand(kr, zeilen, mitAusgleich.anteile, b.anteile) ? fuerSich : mitAusgleich;
    };
    const dieser = anteil();
    gebucht.set(b.id, dieser);
    erfasst = verrechneStand(erfasst, dieser, 1);
    if (mitKosten) kosten!.set(b.id, dieser.kosten);
  }
  return new Map([...gebucht].map(([id, stand]) => [id, stand.anteile]));
}
