import {
  BANK_CSV_FIELDS,
  type BankCsvField,
  type BankCsvFile,
  type BankCsvMapping,
  changesDuplicateDetection,
  changesSign,
  findSavedHeader,
  initialMapping,
  sameHeader,
  sameMapping,
} from "@haben/import/bank-zuordnung";

export type ZuordnungStart = {
  headerRow: number;
  mapping: BankCsvMapping;
  saved: boolean;
  /** „Vorzeichen umkehren“ war gesetzt und ist mit einer neuen Spalte entfallen; der Dialog sagt es */
  umkehrenEntfallen?: boolean;
  /** Am Konto gespeicherte Zuordnung, mit der der Dialog begann; eigene Änderungen stehen nur in `mapping` */
  gespeichert?: BankCsvMapping;
  /**
   * Eine gespeicherte Zuordnung ist dem Vorschlag gewichen, und dadurch hat sich etwas geändert: Das Konto ist gewechselt,
   * oder seine Zuordnung gilt nach dem Nachladen für eine andere Kopfzeile. Der Dialog sagt es (zeigtZurueckgesetzt).
   */
  zurueckgesetzt?: boolean;
  /** Die Person hat die Kopfzeile selbst gewählt */
  kopfzeileGewaehlt?: boolean;
};

/** Zählt am Betrag sein Vorzeichen? Sonst sagen Richtung oder Soll und Haben, was ein Ausgang ist (#521). */
export function vorzeichenZaehlt({ columns }: BankCsvMapping): boolean {
  return (["direction", "debit", "credit"] as const).every((key) => (columns[key] ?? null) === null);
}

/** Legt eine Spalte auf ein Feld; „Vorzeichen umkehren“ fällt weg, sobald das Vorzeichen nicht mehr zählt. */
export function mitSpalte(mapping: BankCsvMapping, key: BankCsvField, index: number | null): BankCsvMapping {
  const next = { ...mapping, columns: { ...mapping.columns, [key]: index } };
  return next.invertSign && !vorzeichenZaehlt(next) ? { ...next, invertSign: false } : next;
}

/** Wahl einer Spalte im Dialog */
export function spalteWaehlen(start: ZuordnungStart, key: BankCsvField, index: number | null): ZuordnungStart {
  const mapping = mitSpalte(start.mapping, key, index);
  const entfallen = Boolean(start.umkehrenEntfallen || start.mapping.invertSign) && !vorzeichenZaehlt(mapping);
  return { ...start, mapping, saved: false, umkehrenEntfallen: entfallen };
}

/** „2 Ausgänge, 1 Eingang“: Umgekehrte Vorzeichen fallen so auch ohne Blick auf jeden Betrag auf */
export function richtungenText(amounts: readonly number[]): string {
  const ausgaenge = amounts.filter((amount) => amount < 0).length;
  const eingaenge = amounts.length - ausgaenge;
  return `${ausgaenge} ${ausgaenge === 1 ? "Ausgang" : "Ausgänge"}, ${eingaenge} ${eingaenge === 1 ? "Eingang" : "Eingänge"}`;
}

/**
 * Hinweise, wenn die Zuordnung im Dialog von der am Konto gespeicherten für dieselbe Kopfzeile abweicht; sonst null. Die
 * Warnung zum Vorzeichen nennt die doppelten Umsätze selbst. Der allgemeine Hinweis zu Dubletten steht deshalb nur
 * daneben, wenn sich außer dem Vorzeichen noch etwas geändert hat; er gälte auch mit dem alten Vorzeichen.
 */
export function hinweiseZurZuordnung(stored: BankCsvMapping | null, next: BankCsvMapping): { dubletten: boolean; vorzeichen: boolean } | null {
  if (!stored || !sameHeader(stored.header, next.header)) return null;
  const altesVorzeichen = { ...next, invertSign: stored.invertSign, columns: { ...next.columns, direction: stored.columns.direction ?? null } };
  return { dubletten: changesDuplicateDetection(stored, altesVorzeichen), vorzeichen: changesSign(stored, next) };
}

/** Übernimmt das anfangs gewählte Konto, sobald die Kontenliste eintrifft, solange der Nutzer nicht selbst wählte. */
export function kontoNachladen(konto: string, vorgabe: string, konten: readonly { id: string }[], manuellGeaendert: boolean): string {
  if (manuellGeaendert || !vorgabe || !konten.some((k) => k.id === vorgabe)) return konto;
  return vorgabe;
}

/** Zuordnung, mit der der Dialog für ein Konto beginnt; `chosen` ist eine von Hand gewählte Kopfzeile */
export function zuordnungBeginnen(records: BankCsvFile["records"], stored: BankCsvMapping | null, chosen?: number): ZuordnungStart {
  const start = initialMapping(records, stored, chosen);
  return { ...start, ...(start.saved && { gespeichert: start.mapping }), ...(chosen !== undefined && { kopfzeileGewaehlt: true }) };
}

/**
 * Zuordnung, sobald ein anderes Konto gewählt ist oder am Konto eine andere Zuordnung steht (`stored`). Passt sie zur
 * Datei, gilt sie. Sonst zeigt der Dialog, was er zeigte, wäre dieses Konto zuerst gewählt worden: den Vorschlag mit dem,
 * was die Person selbst geändert hat, ohne den Rest der vorigen Zuordnung (#521).
 */
export function zuordnungFuerKonto(bisher: ZuordnungStart, records: BankCsvFile["records"], stored: BankCsvMapping | null): ZuordnungStart {
  if (stored && findSavedHeader(records, stored.header) >= 0) return zuordnungBeginnen(records, stored);
  if (!bisher.gespeichert) return bisher;
  const neu = vorschlagMitAenderungen(bisher, bisher.gespeichert, records);
  return sameMapping(bisher.mapping, neu.mapping) ? neu : { ...neu, zurueckgesetzt: true };
}

/**
 * Steht am Feld „Konto“, dass dort keine Zuordnung für diese Datei gespeichert ist und Haben den Vorschlag zeigt? Nicht,
 * wenn die Kontenliste nach dem Wechsel doch noch eine bringt: Der Dialog lädt sie dann nicht nach, der Satz wäre falsch.
 */
export function zeigtZurueckgesetzt(
  start: ZuordnungStart | null,
  konto: string,
  records: BankCsvFile["records"] | null,
  stored: BankCsvMapping | null,
): boolean {
  const gespeichert = Boolean(records && stored && findSavedHeader(records, stored.header) >= 0);
  return Boolean(konto && start?.zurueckgesetzt) && !gespeichert;
}

/** Vorschlag, dazu alles, was die Person an der gespeicherten Zuordnung selbst geändert hat */
function vorschlagMitAenderungen(
  { headerRow, kopfzeileGewaehlt, mapping }: ZuordnungStart,
  gespeichert: BankCsvMapping,
  records: BankCsvFile["records"],
): ZuordnungStart {
  if (sameMapping(gespeichert, mapping)) return zuordnungBeginnen(records, null, kopfzeileGewaehlt ? headerRow : undefined);
  const felder = BANK_CSV_FIELDS.filter(({ key }) => (mapping.columns[key] ?? null) !== (gespeichert.columns[key] ?? null));
  const neu = felder.reduce<ZuordnungStart>(
    (start, { key }) => spalteWaehlen(start, key, mapping.columns[key] ?? null),
    zuordnungBeginnen(records, null, headerRow),
  );
  const amountFormat = mapping.amountFormat === gespeichert.amountFormat ? neu.mapping.amountFormat : mapping.amountFormat;
  const start = { ...neu, mapping: { ...neu.mapping, amountFormat } };
  if (!mapping.invertSign || gespeichert.invertSign) return start;
  // Den selbst gesetzten Haken gibt es nicht, wenn der Vorschlag Richtung oder Soll und Haben mitbringt; der Dialog sagt es
  return vorzeichenZaehlt(neu.mapping) ? { ...start, mapping: { ...start.mapping, invertSign: true } } : { ...start, umkehrenEntfallen: true };
}

/**
 * Start-Zuordnung für den Dialog `BankCsvZuordnung`: Übernimmt ein nachträglich geladenes `csvMapping` am Konto
 * (etwa nach `router.invalidate()` direkt nach dem ersten Import), solange der Nutzer im Dialog noch nichts von Hand
 * geändert hat. Gilt die gespeicherte inzwischen für eine andere Kopfzeile, bleibt auch die frühere nicht stehen.
 */
export function zuordnungNachladen(
  bisher: ZuordnungStart | null,
  records: BankCsvFile["records"],
  stored: BankCsvMapping | null,
  bearbeitet: boolean,
): ZuordnungStart {
  if (!bisher) return zuordnungBeginnen(records, stored);
  return bearbeitet ? bisher : zuordnungFuerKonto(bisher, records, stored);
}
