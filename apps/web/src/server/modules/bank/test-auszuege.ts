/* Auszüge für die Tests der Automatik (auto-zuordnung.ts), am Bankkonto und beim Zahlungsdienstleister. Alles erfunden. */

/** PayPalZeile des englischen Aktivitätenexports von PayPal */
export interface PayPalZeile {
  tag?: string;
  name?: string;
  art?: string;
  brutto?: string;
  gebuehr?: string;
  kennung?: string;
  betreff?: string;
}

export const paypalCsv = (zeilen: PayPalZeile[]) => {
  const rows = zeilen.map(
    ({
      tag = "2026-10-06",
      name = "Erika Beispiel",
      art = "Express Checkout payment",
      brutto = "595.00",
      gebuehr = "0.00",
      kennung = "9XY12345AB678901C",
      betreff = "",
    }) =>
      [tag, "10:00:00", "CEST", name, art, "Completed", "EUR", brutto, gebuehr, (Number(brutto) + Number(gebuehr)).toFixed(2), kennung, betreff]
        .map((feld) => `"${feld}"`)
        .join(","),
  );
  const kopf = '"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID","Subject"';
  return { bytes: new TextEncoder().encode([kopf, ...rows].join("\n")), filename: "paypal.csv" };
};

const CUSTOMER_IBAN = "DE02100100100006820101";

/** Zeile des Umsatzexports der DKB für das Konto DE12 1203 0000 1234 5678 90 */
export type DkbZeile = [date: string, name: string, purpose: string, amount: string, iban?: string];

export function dkbCsv(rows: DkbZeile[]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const body = rows
    .map(([date, name, purpose, amount, iban = CUSTOMER_IBAN]) => {
      const ausgang = amount.startsWith("-");
      return [
        date,
        date,
        "Gebucht",
        ausgang ? "Testfirma" : name,
        ausgang ? name : "Testfirma",
        purpose,
        ausgang ? "Ausgang" : "Eingang",
        iban,
        amount,
        "",
        "",
        "",
      ]
        .map((c) => `"${c}"`)
        .join(";");
    })
    .join("\n");
  return { bytes: new TextEncoder().encode(`﻿${header}${columns}${body}\n`), filename: "auszug.csv" };
}
