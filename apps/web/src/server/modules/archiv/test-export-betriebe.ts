import { parseEuro, type Kontenrahmen } from "@haben/core";
import { unzipSync } from "fflate";
import type postgres from "postgres";
import { leeren } from "../../test-db.ts";

export const actor = "test-user";
export type Archiv = Record<string, Uint8Array>;

export async function firma(sql: postgres.Sql, kontenrahmen: Kontenrahmen, versteuerung: "ist" | "soll") {
  await leeren(
    sql,
  )`truncate document_settlements, invoice_settlements, write_offs, documents, allocations, bank_transactions, bank_imports, bank_accounts, vat_returns, invoices, contacts, journal_lines, journal_entries,
  asset_depreciations, assets, cost_centers, betriebe, company cascade`;
  await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, bundesland, iban, kontenrahmen, versteuerung, rechtsform, einkunftsart, taetigkeit)
  values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '0941 1', '198/113/10010', 'BY',
  'DE89370400440532013000', ${kontenrahmen}, ${versteuerung}, 'einzelunternehmen', 'selbstaendig', 'Beratung')`;
  const { createBetrieb, createCostCenter, setBetriebe } = await import("../kostenstellen/index.ts");
  await setBetriebe(actor, true);
  const photovoltaik = await createBetrieb(actor, { name: "Photovoltaik", einkunftsart: "gewerbe" });
  const lehre = await createBetrieb(actor, { name: "Lehre", einkunftsart: "selbstaendig" });
  const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: "PV", name: "Dach Süd", betriebId: photovoltaik });

  return { photovoltaik, kost1Id, lehre };
}

export async function kontakt() {
  const { createContact } = await import("../stammdaten/index.ts");
  return createContact(actor, {
    kundennummer: "",
    name: "Nordwerk Software GmbH",
    strasse: "Hafenstraße 5",
    plz: "20457",
    ort: "Hamburg",
    land: "DE",
    email: "rechnung@nordwerk.example",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
  });
}

export async function jahresarchiv(jahr: number): Promise<Archiv> {
  const { exportYear } = await import("./export.ts");
  const chunks: Uint8Array[] = [];
  for await (const chunk of exportYear(jahr, new Date("2026-12-31T10:00:00Z"))) chunks.push(chunk);
  return unzipSync(Buffer.concat(chunks));
}

/** Eine CSV des Archivs als Zeilen mit Spaltennamen; die Testdaten enthalten kein Semikolon in einem Feld */
export function zeilen(bytes: Uint8Array | undefined): Record<string, string>[] {
  const [kopf, ...rest] = new TextDecoder()
    .decode(bytes)
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split("\r\n")
    .map((z) => z.split(";"));
  return rest.map((z) => Object.fromEntries(kopf!.map((name, i) => [name, z[i]!])));
}

export function cent(betrag: string) {
  if (betrag === "") return 0;
  const wert = parseEuro(betrag);
  if (wert === null) throw new Error(`Kein Geldbetrag im Archiv: ${betrag}`);
  return wert;
}

/** Der Text des Liesmich ab der Liste der Kostenstellen, in der die Regeln stehen, in einer Zeile */
export function kostenstellenAbschnitt(files: Archiv) {
  const liesmich = new TextDecoder().decode(files["LIESMICH.txt"]).replace(/\s+/g, " ");
  return liesmich.slice(liesmich.indexOf("stammdaten/kostenstellen.csv"));
}

/** Der Betrieb einer KOST1 aus der Liste; ohne Kennung oder ohne Betrieb die Zeile ohne Kennung */
export function betriebDerKennung(files: Archiv, kennung: string) {
  const kost1 = zeilen(files["stammdaten/kostenstellen.csv"]).filter((z) => z.Feld === "KOST1");
  const liste = new Map(kost1.map((z) => [z.Kennung!, z["Betrieb oder Sphäre"]!]));
  return liste.get(kennung) || liste.get("");
}

/** Gesamteinnahmen oder -ausgaben der EÜR je Betrieb, mit Namen statt interner IDs. */
async function summeJeBetrieb(jahr: number, feld: "totalEinnahmen" | "totalAusgaben") {
  const { euerJeBetrieb } = await import("../auswertungen/index.ts");
  const { je, zuordnung } = (await euerJeBetrieb(jahr))!;
  return Object.fromEntries(zuordnung.betriebe.map(({ id, name }) => [name, je.get(id)!.euer[feld]] as const));
}

export const ausgabenJeBetrieb = (jahr: number) => summeJeBetrieb(jahr, "totalAusgaben");
export const einnahmenJeBetrieb = (jahr: number) => summeJeBetrieb(jahr, "totalEinnahmen");

type Summen = Awaited<ReturnType<typeof summeJeBetrieb>>;
export function unterschied(vorher: Summen, nachher: Summen) {
  return Object.fromEntries(
    Object.entries(nachher)
      .map(([name, wert]) => [name, wert - vorher[name]!] as const)
      .filter(([, betrag]) => betrag !== 0),
  );
}
