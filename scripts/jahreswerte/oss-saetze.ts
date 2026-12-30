/*
 * Umsatzsteuersätze der anderen Mitgliedstaaten für den One-Stop-Shop (#3657): Haben schlägt sie aus `OSS_SAETZE`
 * (packages/core/src/oss-saetze.ts) vor. Quelle ist die „Taxes in Europe Database“ der EU-Kommission, SOAP-Dienst
 * `retrieveVatRates` (https://ec.europa.eu/taxation_customs/tedb/ws/VatRetrievalService.wsdl), je Land und Stichtag. Gefragt
 * wird nach dem Stand in 30 Tagen, damit eine angekündigte Änderung vor ihrem Beginn auffällt.
 */
import type { BasisPoints } from "../../packages/core/src/money.ts";
import { ossSaetze } from "../../packages/core/src/oss-saetze.ts";
import { abrufen, befund, beschreibe, type Ergebnis, type Holen, LEER, SKILL_JAHRESWERTE, text, warnung } from "./abruf.ts";

export const TEDB_URL = "https://ec.europa.eu/taxation_customs/tedb/ws/";
const NS = "urn:ec.europa.eu:taxud:tedb:services:v1";
const VORLAUF_MS = 30 * 86_400_000;

/** Griechenland heißt beim Dienst EL */
const beimDienst = (land: string) => (land === "GR" ? "EL" : land);

export const anfrage = (laender: readonly string[], stichtag: string): string =>
  `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:u="${NS}:IVatRetrievalService" xmlns:t="${NS}:IVatRetrievalService:types"><s:Body><u:retrieveVatRatesReqMsg><t:memberStates>${laender
    .map((land) => `<t:isoCode>${beimDienst(land)}</t:isoCode>`)
    .join("")}</t:memberStates><t:situationOn>${stichtag}</t:situationOn></u:retrieveVatRatesReqMsg></s:Body></s:Envelope>`;

/**
 * Sätze je Land aus der Antwort, der Normalsatz zuerst. Ohne 0 % und ohne regionale Sätze: Kategorie REGION und der
 * Eintrag der Kanaren, den der Dienst als zweiten Normalsatz Spaniens führt.
 */
export function saetzeAusAntwort(xml: string): Map<string, BasisPoints[]> {
  const normal = new Map<string, Set<BasisPoints>>();
  const ermaessigt = new Map<string, Set<BasisPoints>>();
  for (const [, eintrag = ""] of xml.matchAll(/<vatRateResults>(.*?)<\/vatRateResults>/gs)) {
    const land = /<memberState>(\w\w)</.exec(eintrag)?.[1];
    const satz = Math.round(Number(/<value>([\d.]+)<\/value>\s*<\/rate>/.exec(eintrag)?.[1] ?? 0) * 100);
    if (!land || satz === 0 || /<identifier>REGION</.test(eintrag) || /<comment>[^<]*Canary Islands/.test(eintrag)) continue;
    const ziel = /<type>STANDARD</.test(eintrag) ? normal : ermaessigt;
    ziel.set(land, (ziel.get(land) ?? new Set()).add(satz));
  }
  return new Map(
    [...normal].map(([land, saetze]) => [
      land === "EL" ? "GR" : land,
      [...saetze, ...[...(ermaessigt.get(land) ?? [])].filter((satz) => !saetze.has(satz)).sort((a, b) => b - a)],
    ]),
  );
}

export async function pruefeOssSaetze(laender: readonly string[], heute: Date, holen: Holen): Promise<Ergebnis> {
  const stichtag = new Date(heute.getTime() + VORLAUF_MS).toISOString().slice(0, 10);
  const a = await abrufen(holen, TEDB_URL, {
    method: "POST",
    headers: { "content-type": "text/xml; charset=UTF-8", soapaction: `"${NS}:VatRetrievalService/RetrieveVatRates"` },
    body: anfrage(laender, stichtag),
  });
  if (a.art === "fehler" || a.status !== 200) return warnung(`Steuersätze der EU-Länder: ${TEDB_URL} nicht erreichbar (${beschreibe(a)})`);
  const aktuell = saetzeAusAntwort(text(a));
  const fehlt = laender.filter((land) => !aktuell.has(land));
  if (fehlt.length > 0) return warnung(`Steuersätze der EU-Länder: Antwort von ${TEDB_URL} ohne Normalsatz für ${fehlt.join(", ")}`);
  const prozent = (saetze: readonly BasisPoints[]) => saetze.map((satz) => `${String(satz / 100).replace(".", ",")} %`).join(", ");
  const geaendert = laender.flatMap((land) => {
    const [hinterlegt, neu] = [prozent(ossSaetze(land, stichtag)), prozent(aktuell.get(land)!)];
    return hinterlegt === neu ? [] : [`- ${land}: ${neu} (Haben: ${hinterlegt || "keine"})`];
  });
  if (geaendert.length === 0) return LEER;
  return befund({
    schluessel: "oss-saetze",
    titel: `Umsatzsteuersätze der EU-Länder: ${geaendert.length === 1 ? "1 Land" : `${geaendert.length} Länder`} geändert`,
    text: [
      `Die „Taxes in Europe Database“ der EU-Kommission nennt für den ${stichtag} andere Sätze als \`OSS_SAETZE\` in \`packages/core/src/oss-saetze.ts\`, Normalsatz zuerst:`,
      "",
      ...geaendert,
      "",
      `Zu tun: den ersten Tag der Änderung feststellen, die alte Zeile mit \`bis\` beenden und eine neue anlegen. Schritte in [Skill jahreswerte, „Steuersätze der EU-Länder“](${SKILL_JAHRESWERTE}#steuersätze-der-eu-länder).`,
    ].join("\n"),
  });
}
