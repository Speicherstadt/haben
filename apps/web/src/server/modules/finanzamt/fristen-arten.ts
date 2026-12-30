import {
  abgabefrist,
  dauerfristActive,
  dauerfristActiveAt,
  dauerfristFromMonth,
  dueDate,
  gewerbesteuertermine,
  gewinnermittlungImJahr,
  hinterlegungFrist,
  isEinzelunternehmen,
  isKapitalgesellschaft,
  kalenderjahr,
  kalenderjahrZeitraum,
  kapestFrist,
  lastMonthOfPeriod,
  lstaFrist,
  lstaLabel,
  lstbFrist,
  parsePeriodKey,
  periodKey,
  periodLabel,
  sondervorauszahlungTermin,
  ustErklaerungGeschuldet,
  zaehlendeZeitraeume,
  vorauszahlungNummer,
  vorauszahlungstermine,
  wirtschaftsjahr,
  wirtschaftsjahrZu,
  isZmJahr,
  zmFristVon,
  type Bundesland,
  type VatPeriod,
} from "@haben/core";
import { type kleinunternehmerHistory, lastDayOfMonth, type loadCompany } from "../stammdaten/index.ts";
import { kapestAnmeldungen } from "../ausschuettung/index.ts";
import { lstaZeitraeume, lstbJahre } from "../lohn/index.ts";
import { type loadDauerfrist, type loadFrequencies, type SelbstGeschuldet, voranmeldungenAb, zmZeitraeume } from "../umsatzsteuer/index.ts";
import { svFristen } from "../sv-meldungen/index.ts";
import type { Frist } from "./fristen.ts";

/* Fristen je Art für die Übersicht (fristen.ts) */

const FORM_LABEL = {
  ust: "Umsatzsteuererklärung",
  euer: "Anlage EÜR",
  kst: "Körperschaftsteuererklärung",
  gewst: "Gewerbesteuererklärung",
  ebilanz: "E-Bilanz",
} as const;

/** Was alle Arten von Fristen brauchen */
export interface Kontext {
  today: string;
  /** Ende des Fensters, ein Jahr ab heute */
  bis: string;
  /** Erster Buchungsmonat (JJJJ-MM) */
  start: string;
  bundesland: Bundesland | null;
  company: Awaited<ReturnType<typeof loadCompany>>;
  /** Im Fenster: Erledigtes der letzten 60 Tage, Offenes ohne Grenze */
  relevant: (datum: string, offen: boolean) => boolean;
  kleinunternehmerAm: Awaited<ReturnType<typeof kleinunternehmerHistory>>;
  /** Zeiträume und Jahre, für die auch ein Kleinunternehmer Umsatzsteuer erklärt */
  selbstGeschuldet: SelbstGeschuldet;
}

export type Frequencies = Awaited<ReturnType<typeof loadFrequencies>>;
export type Dauerfrist = Awaited<ReturnType<typeof loadDauerfrist>>;

const GRUND_KLEINUNTERNEHMER =
  "auch als Kleinunternehmer nötig, weil du in diesem Zeitraum selbst Umsatzsteuer schuldest, etwa für Leistungen aus dem Ausland oder Ware aus der EU (§ 18 Abs. 4a UStG)";

/**
 * Umsatzsteuer-Voranmeldungen: jeder Zeitraum, der zählt (`zaehlendeZeitraeume`: ab `voranmeldungenAb`, nicht
 * befreit, als Kleinunternehmer nur mit selbst geschuldeter Steuer), bis zum letzten mit Fälligkeit im Fenster. Dieselbe
 * Regel nehmen /umsatzsteuer und die Voranmeldung (#2103).
 */
export function ustvaFristen(c: Kontext, sentReturns: { year: number; month: number }[], frequencies: Frequencies, dauerfrist: Dauerfrist): Frist[] {
  const fristen: Frist[] = [];
  const sent = new Set(sentReturns.map((r) => periodKey(r)));
  const start = parsePeriodKey(voranmeldungenAb(c.company, c.start))!;
  const kleinunternehmer = (letzterMonat: VatPeriod) => c.kleinunternehmerAm(lastDayOfMonth(letzterMonat.year, letzterMonat.month));
  const periods = zaehlendeZeitraeume(frequencies, start, parsePeriodKey(c.bis.slice(0, 7))!, kleinunternehmer, c.selbstGeschuldet.imZeitraum);
  for (const period of periods) {
    // Mit Dauerfristverlängerung einen Monat später (§ 46 UStDV)
    const datum = dueDate(period, c.bundesland, dauerfristActiveAt(dauerfrist, period));
    const erledigt = sent.has(periodKey(period));
    if (!c.relevant(datum, !erledigt)) continue;
    fristen.push({
      id: `ustva-${periodKey(period)}`,
      art: "ustva",
      datum,
      titel: `Umsatzsteuer-Voranmeldung ${periodLabel(period)}`,
      ...(kleinunternehmer(lastMonthOfPeriod(period))
        ? { detail: `Abgabe und Zahlung der Zahllast; ${GRUND_KLEINUNTERNEHMER}`, grund: GRUND_KLEINUNTERNEHMER }
        : { detail: "Abgabe und Zahlung der Zahllast" }),
      status: erledigt ? "erledigt" : "offen",
      link: `/umsatzsteuer/${periodKey(period)}`,
    });
  }
  return fristen;
}

/** Sondervorauszahlungen bei Dauerfristverlängerung */
export function sondervorauszahlungFristen(c: Kontext, frequencies: Frequencies, dauerfrist: Dauerfrist): Frist[] {
  const fristen: Frist[] = [];
  // Sondervorauszahlung: Bei monatlicher Abgabe mit Dauerfristverlängerung jedes Jahr neu, zum Termin aus
  // `sondervorauszahlungTermin` (§ 48 UStDV, #2648), im Gründungsjahr wie im Bereich Dauerfristverlängerung ab dem
  // Gründungsdatum und mit einem Beginn im Lauf des Jahres zu dessen Termin (#2788). Erledigt, sobald sie für das Jahr
  // eingetragen ist.
  // Ohne Angabe zur ersten Voranmeldung (#3662) ab dem zweiten Buchungsjahr, sonst ab dem Startmonat: Dann gab es schon ein Vorjahr
  const ab = voranmeldungenAb(c.company, c.start);
  // Kalenderjahr: Sondervorauszahlung der Dauerfristverlängerung (Umsatzsteuer)
  for (let year = kalenderjahr(ab) + (c.company.ersteVoranmeldung ? 0 : 1); year <= kalenderjahr(c.bis); year++) {
    const termin = sondervorauszahlungTermin(frequencies, year, c.bundesland, c.company.foundedOn, dauerfristFromMonth(dauerfrist, year));
    if (!termin || periodKey(termin.zeitraum) < ab || !dauerfristActive(dauerfrist, year)) continue;
    const datum = termin.datum;
    const erledigt = dauerfrist.some((d) => d.year === year && d.active && d.sondervorauszahlung !== null);
    if (!c.relevant(datum, !erledigt)) continue;
    fristen.push({
      id: `svz-${year}`,
      art: "ustva",
      datum,
      titel: `Sondervorauszahlung ${year} (Dauerfristverlängerung)`,
      detail: `Anmeldung und Zahlung zum Termin der Voranmeldung ${periodLabel(termin.zeitraum)}, ein Elftel der Vorauszahlungen des Vorjahres`,
      status: erledigt ? "erledigt" : "offen",
      link: `/umsatzsteuer/${periodKey(termin.zeitraum)}`,
    });
  }
  return fristen;
}

/** Zusammenfassende Meldungen je Quartal oder, bei Befreiung auf Wunsch, je Kalenderjahr */
export async function zmFristen(c: Kontext): Promise<Frist[]> {
  const fristen: Frist[] = [];
  // Zusammenfassende Meldung je Quartal mit sonstigen Leistungen ins EU-Ausland, bis zum 25. nach Quartalsende (§ 18a Abs. 2
  // UStG), bei jährlicher Meldung bis zum 25. Januar (§ 18a Abs. 9 UStG); nur Zeiträume mit solchen Umsätzen, erledigt mit der ersten Echtübermittlung oder dem Vermerk der Abgabe außerhalb
  for (const zeitraum of await zmZeitraeume()) {
    const datum = zmFristVon(zeitraum);
    if (!c.relevant(datum, !zeitraum.sent)) continue;
    fristen.push({
      id: `zm-${periodKey(zeitraum)}`,
      art: "zm",
      datum,
      titel: `Zusammenfassende Meldung ${periodLabel(zeitraum)}`,
      detail: `Sonstige Leistungen ins EU-Ausland je USt-IdNr. an das BZSt${isZmJahr(zeitraum) ? ", einmal im Jahr (§ 18a Abs. 9 UStG)" : ""}`,
      status: zeitraum.sent ? "erledigt" : "offen",
      link: `/umsatzsteuer/zm/${periodKey(zeitraum)}`,
    });
  }
  return fristen;
}

/**
 * Jahr, in dem das erste Wirtschaftsjahr endet, für das Haben Abschluss und Erklärungen zum Gewinn erwartet (#2880). Mit der
 * ersten Jahreserklärung aus Haben (#3662) zählt die Gründung, falls sie vor der ersten Buchung liegt: Nach einem Umzug gab
 * es die Firma schon vorher; ohne Gründungsdatum gilt die Angabe
 */
function erstesWirtschaftsjahr({ company, start }: Kontext): number {
  const { ersteJahreserklaerung: ab, foundedOn, wirtschaftsjahrBeginn } = company;
  const gewinnAb = (tag: string) => wirtschaftsjahrZu(tag, { beginnMonat: wirtschaftsjahrBeginn }).jahr;
  const buchungAb = `${start}-01`;
  if (ab === null) return gewinnAb(buchungAb);
  return foundedOn ? gewinnAb(foundedOn < buchungAb ? foundedOn : buchungAb) : ab;
}

/** Jahreserklärungen ohne Steuerberater */
export function erklaerungFristen(c: Kontext, sentAnnual: { form: string; year: number }[]): Frist[] {
  const fristen: Frist[] = [];
  // Jahreserklärungen ohne Steuerberater, ab der ersten aus Haben laut Firmendaten (#3662), sonst ab dem ersten Buchungsjahr
  const ab = c.company.ersteJahreserklaerung;
  const sentForms = new Set(sentAnnual.map((s) => `${s.form}-${s.year}`));
  // Kalenderjahr: Veranlagungszeitraum der Jahreserklärungen
  const gewinnAb = erstesWirtschaftsjahr(c);
  for (let year = ab ?? kalenderjahr(c.start); year <= kalenderjahr(c.today); year++) {
    const datum = abgabefrist(year, c.bundesland);
    // Stand im Jahr selbst, nicht heute
    const kleinunternehmer = c.kleinunternehmerAm(kalenderjahrZeitraum(year).bis);
    const ust = ustErklaerungGeschuldet(kleinunternehmer, year, c.selbstGeschuldet.imJahr(year));
    // GmbH und UG: keine EÜR, dafür Körperschaft- und Gewerbesteuer und die E-Bilanz mit der Frist der Steuererklärung
    // (§ 5b EStG, § 149 Abs. 2 AO). Die Einkommensteuererklärung gibt man in Mein ELSTER ab; Haben führt ihre Frist nicht (#2739)
    const kapitalgesellschaft = isKapitalgesellschaft(c.company.rechtsform);
    const bilanz = gewinnermittlungImJahr(c.company, year) === "bilanz";
    const gewinn = year >= gewinnAb;
    const forms = [
      ...(ust ? (["ust"] as const) : []),
      ...(gewinn && c.company.rechtsform === "gbr" && c.company.einkunftsart === "gewerbe" ? (["gewst"] as const) : []),
      ...(gewinn && kapitalgesellschaft ? (["kst", "gewst"] as const) : []),
      ...(!gewinn ? [] : bilanz ? (["ebilanz"] as const) : (["euer"] as const)),
    ];
    for (const form of forms) {
      const erledigt = sentForms.has(`${form}-${year}`);
      if (!c.relevant(datum, !erledigt)) continue;
      fristen.push({
        id: `${form}-${year}`,
        art: "erklaerung",
        datum,
        titel: `${FORM_LABEL[form]} ${year}`,
        detail:
          form === "ust" && kleinunternehmer && year >= 2024
            ? "Abgabefrist ohne Steuerberater; auch als Kleinunternehmer nötig, weil du in diesem Jahr selbst Umsatzsteuer schuldest (§ 18 Abs. 4a UStG)"
            : "Abgabefrist ohne Steuerberater",
        status: erledigt ? "erledigt" : "offen",
        link: form === "ebilanz" ? `/abschluss/${year}` : `/jahreserklaerung/${year}`,
      });
    }
  }
  return fristen;
}

/** Zu welchen Steuern Vorauszahlungen anfallen können: Rechtsform, Einkunftsart und was in den persönlichen Angaben abgestellt ist */
function vorauszahlungsSteuern({ rechtsform, einkunftsart, taxpayer }: Kontext["company"]) {
  const kapitalgesellschaft = isKapitalgesellschaft(rechtsform);
  const est = isEinzelunternehmen(rechtsform) && taxpayer.a !== undefined;
  const gewst = kapitalgesellschaft || einkunftsart === "gewerbe";
  // Mit der Gewerbesteuer hat die Seite Finanzamt nichts zu tun; ihr Link führt zum Haken, der sie abstellt
  const angaben = "/einstellungen?bereich=persoenlich";
  return [
    ...(est && !taxpayer.keineVorauszahlungen ? [{ id: "vz", name: "Einkommensteuer", termine: vorauszahlungstermine, link: "/finanzamt" }] : []),
    ...(kapitalgesellschaft && !taxpayer.keineVorauszahlungen
      ? [{ id: "kstvz", name: "Körperschaftsteuer", termine: vorauszahlungstermine, link: "/finanzamt" }]
      : []),
    ...(gewst && !taxpayer.keineGewerbesteuerVorauszahlungen ? [{ id: "gewstvz", name: "Gewerbesteuer", termine: gewerbesteuertermine, link: angaben }] : []),
  ];
}

/**
 * Vorauszahlungen zur Einkommen-, Körperschaft- und Gewerbesteuer als Hinweis; ob welche festgesetzt sind, steht im Bescheid. Wer
 * keine zahlt, schaltet die Hinweise in den Einstellungen ab (#1240, #4380) und bekommt dann auch keinen Kalendereintrag
 */
export function vorauszahlungFristen(c: Kontext): Frist[] {
  // Kalenderjahr: Vorauszahlungstermine
  const jahre = [kalenderjahr(c.today), kalenderjahr(c.today) + 1];
  return vorauszahlungsSteuern(c.company).flatMap(({ id, name, termine, link }) =>
    jahre.flatMap((year) =>
      termine(year, c.bundesland).flatMap((datum, index): Frist[] => {
        if (datum < c.today || datum > c.bis) return [];
        const { nummer, jahr } = vorauszahlungNummer(datum, c.company.wirtschaftsjahrBeginn);
        return [
          {
            id: `${id}-${year}-q${index + 1}`,
            art: "vorauszahlung",
            datum,
            titel: `${name}-Vorauszahlung ${nummer}/${jahr}`,
            detail: "falls im Bescheid festgesetzt; Betrag laut Vorauszahlungsbescheid",
            status: "hinweis",
            link,
          },
        ];
      }),
    ),
  );
}

/** Kapitalertragsteuer-Anmeldungen je Ausschüttung */
export async function kapestFristen(c: Kontext): Promise<Frist[]> {
  const fristen: Frist[] = [];
  // Kapitalertragsteuer-Anmeldung je Ausschüttung (GmbH, UG), erledigt mit der Echtübermittlung
  if (isKapitalgesellschaft(c.company.rechtsform)) {
    for (const d of await kapestAnmeldungen()) {
      const datum = kapestFrist(d.zufluss, c.bundesland);
      if (!c.relevant(datum, !d.angemeldet)) continue;
      fristen.push({
        id: `kapest-${d.id}`,
        art: "kapest",
        datum,
        titel: `Kapitalertragsteuer-Anmeldung (Zufluss ${d.zufluss.split("-").reverse().join(".")})`,
        detail: "Anmeldung und Zahlung der einbehaltenen Kapitalertragsteuer, Soli und Kirchensteuer",
        status: d.angemeldet ? "erledigt" : "offen",
        // Die Seite zeigt die Ausschüttungen eines Wirtschaftsjahres (#2880)
        link: `/ausschuettungen?jahr=${wirtschaftsjahrZu(d.zufluss, { beginnMonat: c.company.wirtschaftsjahrBeginn }).jahr}`,
      });
    }
  }
  return fristen;
}

/** Lohnsteuer-Anmeldungen, Lohnsteuerbescheinigungen und Meldungen im SV-Meldeportal */
export async function lohnFristen(c: Kontext): Promise<Frist[]> {
  const fristen: Frist[] = [];
  // Lohnsteuer-Anmeldung je Anmeldungszeitraum mit festgeschriebenen Abrechnungen, am 10. nach Ablauf (§ 41a Abs. 1 EStG);
  // erledigt, solange die zuletzt echt übermittelte Anmeldung zu den Abrechnungen passt, sonst offen bis zur Berichtigung
  for (const z of await lstaZeitraeume(c.today)) {
    const datum = lstaFrist(z, c.bundesland);
    if (!c.relevant(datum, !z.angemeldet)) continue;
    fristen.push({
      id: `lsta-${z.key}`,
      art: "lsta",
      datum,
      titel: `Lohnsteuer-Anmeldung ${lstaLabel(z)}${z.gesendet && !z.angemeldet ? " (Berichtigung)" : ""}`,
      detail: "Anmeldung und Zahlung der einbehaltenen Lohnsteuer, Soli und Kirchensteuer",
      status: z.angemeldet ? "erledigt" : "offen",
      link: `/lohn/anmeldung/${z.key}`,
    });
  }

  // Lohnsteuerbescheinigungen je Jahr mit festgeschriebenen Abrechnungen, bis zum letzten Tag im Februar des Folgejahres
  // (§ 93c Abs. 1 Nr. 1 AO); erledigt, wenn für jeden Arbeitnehmer eine passende Bescheinigung übermittelt ist
  for (const j of await lstbJahre(c.today)) {
    const datum = lstbFrist(j.year, c.bundesland);
    if (!c.relevant(datum, !j.erledigt)) continue;
    fristen.push({
      id: `lstb-${j.year}`,
      art: "lstb",
      datum,
      titel: `Lohnsteuerbescheinigungen ${j.year}`,
      detail: "Elektronische Lohnsteuerbescheinigung je Arbeitnehmer (§ 41b EStG) und Ausdruck für den Arbeitnehmer",
      status: j.erledigt ? "erledigt" : "offen",
      link: `/lohn/bescheinigung/${j.year}`,
    });
  }

  // Beitragsnachweise und DEÜV-Meldungen im SV-Meldeportal; erledigt mit dem Vermerk „im Portal abgegeben“
  for (const f of await svFristen(c.today, c.bis)) {
    if (!c.relevant(f.datum, !f.erledigt)) continue;
    fristen.push({ id: f.id, art: "sv", datum: f.datum, titel: f.titel, detail: f.detail, status: f.erledigt ? "erledigt" : "offen", link: f.link });
  }
  return fristen;
}

/** Ältere Abschlüsse stehen nicht in den Fristen: Haben führt die Hinterlegung erst seit 2026 dort, sie stünden sonst alle als überfällig da (#4378) */
const HINTERLEGUNG_AB = 2025;

/**
 * GmbH und UG: Jahresabschluss beim Unternehmensregister hinterlegen oder offenlegen, spätestens ein Jahr nach dem Stichtag
 * (§ 325 Abs. 1a HGB, #4378); erledigt mit dem Vermerk auf der Seite Jahresabschluss (#2174). Das Datum ist dasselbe wie dort und
 * verschiebt sich nicht auf den nächsten Werktag: § 108 Abs. 3 AO gilt nur für Steuerfristen, und ob § 193 BGB greift, ist offen;
 * der frühere Tag ist die sichere Seite
 */
export function hinterlegungFristen(c: Kontext, vermerkt: number[]): Frist[] {
  if (!isKapitalgesellschaft(c.company.rechtsform)) return [];
  const ab = Math.max(HINTERLEGUNG_AB, erstesWirtschaftsjahr(c), c.company.ersteJahreserklaerung ?? 0);
  const jahre = Array.from({ length: Math.max(0, kalenderjahr(c.today) - ab + 1) }, (_, i) => ab + i);
  return jahre.flatMap((year): Frist[] => {
    const datum = hinterlegungFrist(wirtschaftsjahr(year, { beginnMonat: c.company.wirtschaftsjahrBeginn })!.bis);
    const erledigt = vermerkt.includes(year);
    if (!c.relevant(datum, !erledigt)) return [];
    return [
      {
        id: `hinterlegung-${year}`,
        art: "hinterlegung",
        datum,
        titel: `Hinterlegung des Jahresabschlusses ${year}`,
        detail: "Beim Unternehmensregister hinterlegen oder offenlegen, spätestens ein Jahr nach dem Stichtag (§ 325 Abs. 1a HGB)",
        status: erledigt ? "erledigt" : "offen",
        link: `/abschluss/${year}#hinterlegung-heading`,
      },
    ];
  });
}
