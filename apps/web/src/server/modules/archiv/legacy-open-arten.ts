import { GWG_LIMIT, hatEigenschaft, isKapitalgesellschaft, legacyNeutralKind, PRIVATENTNAHME, type LegacyAccountKind, type Rechtsform } from "@haben/core";
import type { LegacyCategoryRow, LegacySource } from "../../db/schema.ts";
import { categoryTexts, ownKeyOf } from "./legacy-kategorie.ts";
import { sevdeskPositionAccountsOf, sevdeskPositionCategories, type SevdeskAccountCategories } from "./sevdesk-kategorie.ts";

/*
 * Was als Beleg übernommen falsch in der EÜR stünde (#3629): Privates, Darlehen und Steuern vom Einkommen sind keine Ausgabe, ein
 * Anlagegut ist es erst über die AfA. sevDesk nennt dazu das Buchungskonto, die übrigen Quellen nur den Namen der Kategorie. Der
 * Name zählt nur, wenn er eindeutig ist; alles andere bleibt Ausgabe.
 */

export interface KindVoucher {
  source: LegacySource;
  direction: "einnahme" | "ausgabe";
  raw: Record<string, unknown>;
  /** effectivePositions */
  positions: readonly LegacyCategoryRow[];
}

/** Einkommensteuer samt Zuschlagsteuern, privat (§ 12 Nr. 3 EStG); mit „Lohn“ ist es die der Angestellten und Betriebsausgabe */
export const isIncomeTaxName = (name: string): boolean => /einkommensteuer|kirchensteuer|solidarit(ä|ae)tszuschlag/i.test(name) && !/lohn/i.test(name);

/** Kosten der Finanzierung, auch wenn der Name ein Darlehen nennt: „Zinsen Darlehen“ */
const LOAN_COSTS = /zins|gebühr|gebuehr|kosten|aufwand|aufwend|beratung|versicherung|provision|disagio|damnum/i;
/** Kosten, auch wenn der Name Privates nennt: „Private Kfz-Nutzung“, „Fahrten Privat-Pkw“ */
const PRIVATE_COSTS =
  /zins|gebühr|gebuehr|kosten|aufwand|aufwend|lohn|gehalt|nutzung|fahrt|reise|pkw|kfz|fahrzeug|anteil|kunde|miete|beratung|werbung|provision/i;

// Bezeichnungen in Lexware Office: „Privatentnahmen allgemein“, „Privateinlagen“, „Darlehen“, „Tilgung“ (Hilfe-Artikel 548152 und 548673).
// Entnahme und Einlage bleiben es, auch wenn der Name sagt, wofür („Privatentnahme Miete“)
const WITHDRAWAL = /privat(e[nrs]?)?[\s-]*(entnahme|einlage)/i;
/** „Privat“ allein oder mit Konto, Vorsorge und Ähnlichem, nicht „Privatunterricht“ oder „Privatpatienten“ */
const PRIVATE = /(?<!\p{L})privat(?![\p{L}-])|privat(e[nrs]?)?[\s-]*(ausgabe|konto|steuer|spende|vorsorge|\p{L}*versicherung)/iu;

/**
 * Kontoarten eines Namens im Einzelunternehmen, zwei nur bei „Tilgung und Zinsen“. Gewerbesteuer (§ 4 Abs. 5b EStG) und
 * Einkommensteuer auch mit ihren Nebenleistungen wie Zinsen. `expense`: Die Quelle nennt eine Ausgabenkategorie von Haben, dann
 * zählen nur noch die Steuern am Namen. Die Standardnamen von Papierkram ordnet vorher papierkramCategoryKind ein (openAccountKinds).
 */
function ownerKinds(name: string, expense: boolean): (LegacyAccountKind | null)[] {
  if (/gewerbesteuer/i.test(name)) return ["ertragsteuern"];
  if (isIncomeTaxName(name)) return ["privat"];
  if (expense) return [null];
  if (WITHDRAWAL.test(name)) return ["privat"];
  if (/tilgung/i.test(name)) return LOAN_COSTS.test(name) ? ["darlehen", null] : ["darlehen"];
  if (/darlehen/i.test(name)) return [LOAN_COSTS.test(name) ? null : "darlehen"];
  if (/geldtransit/i.test(name)) return [LOAN_COSTS.test(name) ? null : "geldtransit"];
  return [PRIVATE.test(name) && !PRIVATE_COSTS.test(name) ? "privat" : null];
}

/** Positionen mit Betrag; nennt die Quelle zu keiner einen, alle */
function countedPositions(voucher: KindVoucher): readonly LegacyCategoryRow[] {
  const withAmount = voucher.positions.filter((p) => p.net !== 0 || p.tax !== 0);
  return withAmount.length > 0 ? withAmount : voucher.positions;
}

/** Der Schlüssel nennt eine Ausgabenkategorie von Haben und geht dem Namen vor (categoryFor); „Sonstiges“ sagt nichts */
function hasExpenseKey(position: LegacyCategoryRow, source: LegacySource): boolean {
  const key = ownKeyOf(position.categoryId, source);
  return key !== null && key !== "sonstiges" && hatEigenschaft(key, "aufwand");
}

/**
 * Kontoart je Kategorie eines Belegs nach ihrem Namen, bei Accountable und JSON-Paketen auch nach dem Schlüssel von Haben. Eine
 * Position mit Umsatzsteuer ist Leistungsaustausch und bleibt Ausgabe, wie in legacyNeutralKind. Null bei sevDesk (Kontostamm).
 */
export function namedAccountKinds(voucher: KindVoucher, rechtsform: Rechtsform): (LegacyAccountKind | null)[] | null {
  if (voucher.source === "sevdesk") return null;
  return countedPositions(voucher).flatMap((position) => {
    if (position.tax !== 0) return [null];
    if (ownKeyOf(position.categoryId, voucher.source) === PRIVATENTNAHME) return ["privat" as const];
    return categoryTexts(voucher, position).flatMap((name) =>
      isKapitalgesellschaft(rechtsform)
        ? [legacyNeutralKind({ privat: false, categories: [name], tax: 0 }, rechtsform)]
        : ownerKinds(name, hasExpenseKey(position, voucher.source)),
    );
  });
}

/** Kontoart für die Übernahme: Die aus den Rohdaten geht vor; Papierkram ordnet dort einen Beleg mit mehreren Kategorien nur als Ganzes ein */
export function openAccountKinds(
  voucher: KindVoucher,
  stated: (LegacyAccountKind | null)[] | null,
  rechtsform: Rechtsform,
): (LegacyAccountKind | null)[] | null {
  return stated?.some((kind) => kind !== null) ? stated : (namedAccountKinds(voucher, rechtsform) ?? stated);
}

/** Das Anlagevermögen selbst oder Güter, die nie geringwertig sind: § 6 Abs. 2 EStG gilt nur für bewegliche abnutzbare */
const FIXED_ASSETS =
  /anlagevermögen|anlagevermoegen|anlagegut|anlagegüter|sachanlage|(?<!\p{L})(grundstücke?|grund und boden|\p{L}*gebäude|immobilien?|beteiligung(en)?|finanzanlagen?|wertpapiere?)(?!\p{L})/iu;
/** Namen wie die DATEV-Anlagekonten (ASSET_ACCOUNT_NAMES), dazu „Anschaffungen“ aus Lexware Office (Hilfe-Artikel 548146) */
const ASSET_NAMES =
  /(?<!\p{L})((büro)?maschinen?|pkw|lkw|(kraft|personenkraft|lastkraft|firmen|dienst|geschäfts)?(fahrzeuge?|wagen)|fahrzeugkauf|büromöbel|fuhrpark|transportmittel|(büro|laden|betriebs|geschäfts)?(einrichtung|ausstattung)|anschaffung(en)?)(?!\p{L})/iu;
const RUNNING_COSTS =
  /kosten|aufwand|aufwend|reparatur|wartung|instandhaltung|miete|leasing|versicherung|steuer|zins|gebühr|abschreibung|nutzung|reinigung|treibstoff|kraftstoff|benzin|diesel|tanken|maut|tüv|ersatzteil|betriebsstoff|hilfsstoff|pacht|hausmeister|heizung|müll|abgabe|renovierung/i;

function isNamedAsset(name: string, net: number): boolean {
  if (RUNNING_COSTS.test(name)) return false;
  // Über fünf Jahre verteilt, schon ab 250,01 € (§ 6 Abs. 2a EStG)
  if (/sammelposten/i.test(name)) return true;
  if (/gwg|geringwertig/i.test(name)) return false;
  // Bis zur GWG-Grenze ist der ganze Betrag im Jahr der Anschaffung abziehbar (§ 6 Abs. 2 EStG)
  return FIXED_ASSETS.test(name) || (Math.abs(net) > GWG_LIMIT && ASSET_NAMES.test(name));
}

/** Ob eine Position eines Ausgabebelegs ins Anlagenverzeichnis gehört: Übernommen stünde sie ganz im Aufwand, neben der AfA der Anlage */
export function hasAsset(voucher: KindVoucher, known: SevdeskAccountCategories): boolean {
  if (voucher.direction !== "ausgabe") return false;
  if (voucher.source === "sevdesk") {
    const categories = sevdeskPositionCategories(voucher.positions, sevdeskPositionAccountsOf(voucher.raw), known) ?? [];
    return categories.some((category, i) => category?.art === "anlage" && (voucher.positions[i]!.net !== 0 || voucher.positions[i]!.tax !== 0));
  }
  return countedPositions(voucher).some(
    (position) =>
      ownKeyOf(position.categoryId, voucher.source) === "anlage" ||
      (!hasExpenseKey(position, voucher.source) && categoryTexts(voucher, position).some((name) => isNamedAsset(name, position.net))),
  );
}
