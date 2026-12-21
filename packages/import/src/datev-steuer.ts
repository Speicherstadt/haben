import { ACCOUNTS, type Cents, DATEV_13B_OHNE_SATZ, kontoart } from "@haben/core";
import { datevAutomatik, datevOhneSteuer, type DatevSteuersatz } from "./datev-automatikkonten.ts";
import { datevSachkonto, isPersonenkonto, type Kontenrahmen } from "./datev-konten.ts";
import { datevSteuerschluessel } from "./datev-steuerschluessel.ts";
import type { DatevBooking } from "./datev.ts";

/*
 * Eine Zeile des Buchungsstapels so zerlegt, wie DATEV sie bucht (#2594): Auf einem Automatikkonto oder mit einem
 * Steuerschlüssel ist der Betrag brutto gebucht, die Steuer geht auf das Steuerkonto. Bei § 13b und beim
 * innergemeinschaftlichen Erwerb bleibt der Betrag netto, Vorsteuer und Umsatzsteuer kommen in gleicher Höhe dazu.
 * Grundlage für die Salden (datev-salden.ts) und die Jahressummen (datev-jahressummen.ts).
 */

export type DatevSteuerBooking = Pick<DatevBooking, "amount" | "side" | "account" | "contraAccount" | "buKey"> & {
  /** Sachkontenlänge aus der Kopfzeile des Stapels; fehlt sie oder ist 0, gilt 4 */
  accountLength?: number | null;
};

export interface DatevZeile {
  /** Sachkonto vierstellig (0320, 8400), ein Personenkonto wie im Stapel */
  account: string;
  /** Soll − Haben */
  saldo: Cents;
  /** Debitor (erste Ziffer 1 bis 6) oder Kreditor (7 bis 9) */
  person?: "debitor" | "kreditor";
  /** Steuer, die DATEV aus der Buchung rechnet */
  steuer?: "ust" | "vorsteuer";
  /** Steuer, die der Empfänger selbst schuldet und als Vorsteuer gleich wieder abzieht (§ 13b, innergemeinschaftlicher Erwerb) */
  selbstgeschuldet?: true;
  /** Art und Satz der abgeteilten Steuer, an der Bemessungsgrundlage und an ihren Steuerzeilen */
  satz?: DatevSteuersatz;
}

type Hinweis = { art: "schluessel" | "seite"; schluessel: string } | { art: "konto"; konto: string };

/** Steuerkonten je Art und Satz. 19 % und 7 % aus dem Kontenplan; für § 13b mit 7 % die Konten ohne Satz (DATEV_13B_OHNE_SATZ). */
function steuerkonten(kontenrahmen: Kontenrahmen, { art, rate }: DatevSteuersatz): { vorsteuer?: string; ust?: string } {
  const a = ACCOUNTS[kontenrahmen];
  if (art === "ust") return { ust: a.ust[rate] };
  if (art === "vorsteuer") return { vorsteuer: a.vorsteuer[rate] };
  if (art === "ige") return { vorsteuer: a.vorsteuerIge[rate], ust: a.ustIge[rate] };
  if (rate === 1900) return { vorsteuer: a.vorsteuerRc, ust: a.ustRc };
  return DATEV_13B_OHNE_SATZ[kontenrahmen];
}

/**
 * Seite, auf der ein Steuerschlüssel die Steuer abteilt, Stufe um Stufe, bis genau eine Seite passt:
 * 1. das Sachkonto gegenüber einem Personenkonto, auch eines mit KU (etwa der Wareneinkauf auf Bestand aus BuchhaltungsButler);
 * 2. das Konto, auf dem DATEV Umsatzsteuer errechnen kann, nicht eines mit KU (datevOhneSteuer, etwa Geld-, Sammel- und
 *    Steuerkonten);
 * 3. das Erfolgskonto (kontoart in @haben/core, mit den Klassen gemischten Inhalts SKR03 2 und SKR04 7).
 * Passt auf einer Stufe keine Seite oder auf der letzten beide, null: Das DATEV-Format legt die Seite nicht fest, und Haben rät nicht.
 */
function zielseite(kontenrahmen: Kontenrahmen, soll: DatevZeile, haben: DatevZeile): DatevZeile | null {
  const stufen: ((z: DatevZeile) => boolean)[] = [
    (z) => z.person === undefined,
    (z) => !datevOhneSteuer(kontenrahmen, z.account),
    (z) => kontoart(kontenrahmen, z.account) !== "bestand",
  ];
  for (const passt of stufen) {
    const [s, h] = [passt(soll), passt(haben)];
    if (s !== h) return s ? soll : haben;
    if (!s) return null;
  }
  return null;
}

/**
 * Debitor oder Kreditor nach der ersten Ziffer (Kontenrahmen 2026, Klasse 9: 10000–69999 Debitoren, 70000–99999 Kreditoren
 * bei vierstelligen Sachkonten). DATEV-Format, Buchungsstapel (developer.datev.de, Feld Konto): „Die Personenkontenlänge darf
 * nur 1 Stelle länger sein als die definierte Sachkontennummernlänge“; die erste Ziffer bestimmt die Art also bei jeder Länge.
 */
function seite(account: string, saldo: Cents, accountLength: number): DatevZeile {
  if (isPersonenkonto(account, accountLength)) return { account, saldo, person: Number(account[0]) <= 6 ? "debitor" : "kreditor" };
  return { account: /^\d+$/.test(account) ? datevSachkonto(account, accountLength) : account, saldo };
}

/** Teilt die Steuer von einer Seite ab und gibt die Zeilen der Steuerkonten zurück */
function abteilen(kontenrahmen: Kontenrahmen, zeile: DatevZeile, satz: DatevSteuersatz): DatevZeile[] {
  const sign = Math.sign(zeile.saldo);
  const betrag = Math.abs(zeile.saldo);
  const konten = steuerkonten(kontenrahmen, satz);
  zeile.satz = satz;
  if (satz.art === "ust" || satz.art === "vorsteuer") {
    const tax = Math.round((betrag * satz.rate) / (10_000 + satz.rate));
    zeile.saldo = sign * (betrag - tax);
    return [{ account: konten[satz.art]!, saldo: sign * tax, steuer: satz.art, satz }];
  }
  const tax = Math.round((betrag * satz.rate) / 10_000);
  return [
    { account: konten.vorsteuer!, saldo: sign * tax, steuer: "vorsteuer", selbstgeschuldet: true, satz },
    { account: konten.ust!, saldo: -sign * tax, steuer: "ust", selbstgeschuldet: true, satz },
  ];
}

/** Die Zeilen einer Buchung samt Steuer, und was Haben daran nicht nachrechnen kann */
export function datevZeilen(b: DatevSteuerBooking, kontenrahmen: Kontenrahmen): { zeilen: DatevZeile[]; hinweis: Hinweis | null } {
  const accountLength = b.accountLength || 4;
  const [debit, credit] = b.side === "S" ? [b.account, b.contraAccount] : [b.contraAccount, b.account];
  const soll = seite(debit, b.amount, accountLength);
  const haben = seite(credit, -b.amount, accountLength);
  const zeilen = [soll, haben];
  const schluessel = datevSteuerschluessel(b.buKey);
  if (schluessel === "aufhebung" || schluessel === "ohne") return { zeilen, hinweis: null };
  const key = b.buKey.trim().replace(/^0+/, "");
  if (schluessel === null) return { zeilen, hinweis: { art: "schluessel", schluessel: key } };
  if (schluessel === "automatik") {
    let hinweis: Hinweis | null = null;
    for (const z of [soll, haben]) {
      const automatik = z.person ? null : datevAutomatik(kontenrahmen, z.account);
      if (automatik === "unbekannt") hinweis = { art: "konto", konto: z.account };
      else if (automatik) zeilen.push(...abteilen(kontenrahmen, z, automatik));
    }
    return { zeilen, hinweis };
  }
  const ziel = zielseite(kontenrahmen, soll, haben);
  if (!ziel) return { zeilen, hinweis: { art: "seite", schluessel: key } };
  zeilen.push(...abteilen(kontenrahmen, ziel, schluessel));
  return { zeilen, hinweis: null };
}

const buchungen = (n: number) => `${n} ${n === 1 ? "Buchung" : "Buchungen"}`;

function hinweisText(hinweis: Hinweis, n: number): string {
  const brutto = "der Betrag steht wie gebucht auf dem Konto, ohne Steuer.";
  if (hinweis.art === "konto") {
    return `Konto ${hinweis.konto} in ${buchungen(n)}: Die Steuerautomatik des Kontos (ohne Vorsteuerabzug, § 13a, Dreiecksgeschäft, Neufahrzeug oder ein Satz außer 7 und 19 %) rechnet Haben nicht nach; ${brutto}`;
  }
  if (hinweis.art === "schluessel") return `Steuerschlüssel ${hinweis.schluessel} in ${buchungen(n)}: Haben kennt ihn nicht; ${brutto}`;
  return `Steuerschlüssel ${hinweis.schluessel} in ${buchungen(n)}: Haben erkennt nicht, welchem Konto die Steuer gilt (zwei Personenkonten, zwei Konten mit „Keine Errechnung der Umsatzsteuer“ im Kontenrahmen oder zwei ohne, von denen nicht genau eines ein Erfolgskonto ist); ${brutto}`;
}

/** Was Haben an der Steuer eines Stapels nicht nachrechnen kann, je Ursache einmal mit der Zahl der Buchungen */
export function datevSteuerHinweise(bookings: readonly DatevSteuerBooking[], kontenrahmen: Kontenrahmen): string[] {
  const gezaehlt = new Map<string, { hinweis: Hinweis; n: number }>();
  for (const b of bookings) {
    const { hinweis } = datevZeilen(b, kontenrahmen);
    if (!hinweis) continue;
    const key = JSON.stringify(hinweis);
    gezaehlt.set(key, { hinweis, n: (gezaehlt.get(key)?.n ?? 0) + 1 });
  }
  return [...gezaehlt.values()].map(({ hinweis, n }) => hinweisText(hinweis, n));
}
