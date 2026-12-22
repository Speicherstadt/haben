import { ACCOUNTS, BANK_SACHKONTO_MAX, bankSachkonto, type Kontenrahmen } from "@haben/core";
import { Field } from "../../components/Field.tsx";

/** Was die Auswahl braucht: Kontenrahmen für die Nummern, vergebene Bank-Sachkonten je Abstand mit dem Konto darauf */
export type SachkontoDaten = {
  kontenrahmen: Kontenrahmen;
  vergebeneSachkonten: Record<number, string>;
  /** Kreditkarte, die auf die Kreditkartenabrechnung bucht (#2615) */
  kreditkartenabrechnungVon: string | null;
};

/**
 * Feld „Sachkonto“ (#1853): die Bank (1200/1800) oder ein eigenes Bank-Sachkonto (1201 … bzw. 1801 …); beim
 * Zahlungsdienstleister statt der Bank sein Verrechnungskonto (#1852). Angeboten werden nur freie Konten. Nach der ersten
 * Buchung ist das Feld gesperrt und nennt den Grund.
 */
export function SachkontoFeld({
  daten,
  kontoId,
  wert,
  onChange,
  dienstleister = false,
  verrechnungskonto,
  fest = false,
}: {
  daten: SachkontoDaten;
  /** Das Konto selbst, wenn es schon besteht: sein Sachkonto bleibt in der Auswahl */
  kontoId?: string;
  wert: number | null;
  onChange: (wert: number | null) => void;
  dienstleister?: boolean;
  /** Nummer des Verrechnungskontos, wenn das Konto schon eins hat */
  verrechnungskonto?: string;
  fest?: boolean;
}) {
  const { kontenrahmen, vergebeneSachkonten } = daten;
  const frei = Array.from({ length: BANK_SACHKONTO_MAX }, (_, i) => i + 1).filter((i) => !vergebeneSachkonten[i] || vergebeneSachkonten[i] === kontoId);
  const standard = dienstleister
    ? `Verrechnungskonto ${verrechnungskonto ?? (kontenrahmen === "SKR03" ? "(1361–1369)" : "(1461–1469)")}`
    : `${bankSachkonto(kontenrahmen, null)} Bank`;
  const hint = fest
    ? "Fest, weil ein Umsatz des Kontos gebucht ist oder es einen Anfangsbestand hat. Haben bucht nichts um."
    : dienstleister
      ? "Statt des Verrechnungskontos geht auch ein Bank-Sachkonto. Ob das Guthaben als Bankguthaben gilt, klärst du mit deiner Steuerberatung. Änderbar bis zur ersten Buchung."
      : "Ein eigenes Sachkonto je Bankkonto, etwa wie bei deiner Steuerberatung. Änderbar bis zur ersten Buchung.";
  return (
    <Field label="Sachkonto" hint={hint}>
      {(control) => (
        <select {...control} value={wert ?? ""} disabled={fest} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">{standard}</option>
          {frei.map((i) => (
            <option key={i} value={i}>
              {bankSachkonto(kontenrahmen, i)} Bank
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** Die Meldung zu den Kartenziffern, leer oder genau vier */
export const kartenziffernProblem = (ziffern: string) => (/^(\d{4})?$/.test(ziffern.trim()) ? null : "Trag nur die letzten vier Ziffern der Karte ein.");

/**
 * Felder einer Kreditkarte (#2615): Sachkonto (eigenes Verrechnungskonto oder Kreditkartenabrechnung, die höchstens eine
 * Karte nutzt) und die letzten vier Ziffern. Nach der ersten Buchung ist das Sachkonto fest.
 */
export function KartenFelder({
  daten,
  kontoId,
  abrechnung,
  onAbrechnung,
  ziffern,
  onZiffern,
  ziffernFehler,
  verrechnungskonto,
  fest = false,
}: {
  daten: SachkontoDaten;
  kontoId?: string;
  abrechnung: boolean;
  onAbrechnung: (wert: boolean) => void;
  ziffern: string;
  onZiffern: (wert: string) => void;
  ziffernFehler: string | undefined;
  /** Nummer des Verrechnungskontos, wenn das Konto schon eins hat */
  verrechnungskonto?: string;
  fest?: boolean;
}) {
  const { kontenrahmen, kreditkartenabrechnungVon } = daten;
  const frei = !kreditkartenabrechnungVon || kreditkartenabrechnungVon === kontoId;
  const hint = fest
    ? "Fest, weil ein Umsatz des Kontos gebucht ist oder es einen Anfangsbestand hat. Haben bucht nichts um."
    : "Jede Karte hat ihr eigenes Verrechnungskonto; die Kreditkartenabrechnung nutzt höchstens eine. Änderbar bis zur ersten Buchung.";
  return (
    <>
      <Field label="Sachkonto" hint={hint}>
        {(control) => (
          <select {...control} value={abrechnung ? "abrechnung" : ""} disabled={fest} onChange={(e) => onAbrechnung(e.target.value === "abrechnung")}>
            <option value="">Verrechnungskonto {verrechnungskonto ?? (kontenrahmen === "SKR03" ? "(1361–1369)" : "(1461–1469)")}</option>
            {frei && <option value="abrechnung">{ACCOUNTS[kontenrahmen].kreditkartenabrechnung} Kreditkartenabrechnung</option>}
          </select>
        )}
      </Field>
      <Field label="Letzte vier Ziffern (freiwillig)" error={ziffernFehler}>
        {(control) => <input {...control} value={ziffern} onChange={(e) => onZiffern(e.target.value)} inputMode="numeric" maxLength={4} className="mono" />}
      </Field>
    </>
  );
}
