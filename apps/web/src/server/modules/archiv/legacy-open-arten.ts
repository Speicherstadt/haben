import { GWG_LIMIT, isKapitalgesellschaft, legacyNeutralKind, PRIVATENTNAHME, type LegacyAccountKind, type Rechtsform } from "@haben/core";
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

/** Kosten, auch wenn der Name Privates oder ein Darlehen nennt: „Zinsen Darlehen“, „Private Kfz-Nutzung“, „Privatkunden“ */
const COSTS = /zins|gebühr|gebuehr|kosten|aufwand|aufwend|lohn|gehalt|nutzung|fahrt|reise|pkw|kfz|fahrzeug|anteil|kunde|miete|beratung|werbung/i;

const OWNER_KINDS: [RegExp, LegacyAccountKind][] = [
  // Bezeichnungen in Lexware Office: „Privatentnahmen allgemein“, „Privateinlagen“, „Darlehen“, „Tilgung“ (Hilfe-Artikel 548152 und 548673)
  [/privat|einkommensteuer|kirchensteuer/i, "privat"],
  [/darlehen|tilgung/i, "darlehen"],
  [/geldtransit/i, "geldtransit"],
];

/** Kontoart im Einzelunternehmen; die Gewerbesteuer auch mit Nebenleistungen (§ 4 Abs. 5b EStG) */
function ownerKind(name: string): LegacyAccountKind | null {
  if (/gewerbesteuer/i.test(name)) return "ertragsteuern";
  if (COSTS.test(name)) return null;
  return OWNER_KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

const withAmount = (voucher: KindVoucher) => voucher.positions.filter((p) => p.net !== 0 || p.tax !== 0);

/**
 * Kontoart je Kategorie eines Belegs nach ihrem Namen, bei Accountable und JSON-Paketen auch nach dem Schlüssel von Haben. Eine
 * Position mit Umsatzsteuer ist Leistungsaustausch und bleibt Ausgabe, wie in legacyNeutralKind. Null bei sevDesk (Kontostamm).
 */
export function namedAccountKinds(voucher: KindVoucher, rechtsform: Rechtsform): (LegacyAccountKind | null)[] | null {
  if (voucher.source === "sevdesk") return null;
  return withAmount(voucher).flatMap((position) => {
    if (position.tax !== 0) return [null];
    if (ownKeyOf(position.categoryId, voucher.source) === PRIVATENTNAHME) return ["privat" as const];
    return categoryTexts(voucher, position).map((name) =>
      isKapitalgesellschaft(rechtsform) ? legacyNeutralKind({ privat: false, categories: [name], tax: 0 }, rechtsform) : ownerKind(name),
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

/** Der Name nennt das Anlagevermögen selbst */
const FIXED_ASSETS = /anlagevermögen|anlagevermoegen|anlagegut|anlagegüter|sachanlage/i;
/** Namen wie die DATEV-Anlagekonten (ASSET_ACCOUNT_NAMES), dazu „Anschaffungen“ aus Lexware Office (Hilfe-Artikel 548146) */
const ASSET_NAMES =
  /(?<!\p{L})(maschinen?|pkw|lkw|fahrzeuge?|fuhrpark|transportmittel|(büro|laden|betriebs|geschäfts)?(einrichtung|ausstattung)|anschaffung(en)?|sammelposten)(?!\p{L})/iu;
const RUNNING_COSTS = /kosten|aufwand|aufwend|reparatur|wartung|instandhaltung|miete|leasing|versicherung|steuer|zins|gebühr|abschreibung|nutzung|reinigung/i;

function isNamedAsset(name: string, net: number): boolean {
  if (RUNNING_COSTS.test(name)) return false;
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
  return withAmount(voucher).some(
    (position) =>
      ownKeyOf(position.categoryId, voucher.source) === "anlage" || categoryTexts(voucher, position).some((name) => isNamedAsset(name, position.net)),
  );
}
