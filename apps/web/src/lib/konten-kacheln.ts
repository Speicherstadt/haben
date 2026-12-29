import { ACCOUNTS, type Cents, type Kontenrahmen } from "@haben/core";

export interface PostenKachel {
  label: string;
  wert: Cents;
  hinweis: string;
  /** Offene Posten von heute, wenn sie vom Saldo abweichen; `anker` ist die Tabelle in den Auswertungen */
  offen: { betrag: Cents; anker: "receivables" | "payables" } | null;
}

interface Eingabe {
  kontenrahmen: Kontenrahmen;
  /** GmbH und UG tragen den Saldo aus den Vorjahren vor, das Einzelunternehmen nicht */
  vortrag: boolean;
  /** Der Verweis auf die offenen Posten von heute steht nur im laufenden Jahr (Entscheidung Thomas, #2106) */
  laufendesJahr: boolean;
  saldo: { forderungen: Cents; verbindlichkeiten: Cents };
  /** Offene Posten von heute laut Rechnungen und Belegen (Auswertungen), nur ohne Vortrag nötig */
  offen: { forderungen: Cents; verbindlichkeiten: Cents } | null;
}

/**
 * Die Kacheln Forderungen und Verbindlichkeiten über der Saldenliste (#2106). Mit Vortrag ist der Saldo der offene
 * Posten. Ohne Vortrag fehlt, was aus dem Vorjahr noch offen ist: Dann heißt die Kachel nach dem Konto, damit sie nicht
 * wie die offenen Posten auf Übersicht und Auswertungen aussieht, und nennt im laufenden Jahr deren Betrag, wenn er abweicht.
 */
export function postenKacheln({ kontenrahmen, vortrag, laufendesJahr, saldo, offen }: Eingabe): PostenKachel[] {
  const konten = ACCOUNTS[kontenrahmen];
  const arten = [
    {
      name: "Forderungen",
      konto: konten.forderungen,
      wert: saldo.forderungen,
      hinweis: "Rechnungen noch nicht bezahlt",
      offen: offen?.forderungen,
      anker: "receivables",
    },
    {
      name: "Verbindlichkeiten",
      konto: konten.verbindlichkeiten,
      wert: saldo.verbindlichkeiten,
      hinweis: "Belege noch nicht bezahlt",
      offen: offen?.verbindlichkeiten,
      anker: "payables",
    },
  ] as const;
  return arten.map((a) =>
    vortrag
      ? { label: `Offene ${a.name}`, wert: a.wert, hinweis: a.hinweis, offen: null }
      : {
          label: `${a.name} (${a.konto})`,
          wert: a.wert,
          hinweis: "Saldo ohne Vortrag aus dem Vorjahr",
          offen: !laufendesJahr || a.offen === undefined || a.offen === a.wert ? null : { betrag: a.offen, anker: a.anker },
        },
  );
}

/**
 * Der Kontenrahmen des gewählten Jahres: Jedes Jahr ist in genau einem gebucht, nach einem Wechsel zum Jahreswechsel
 * ein anderer als in den Firmendaten (docs/buchhaltung-kontenrahmen.md). Ohne Buchungen gilt der eingestellte.
 */
export function kontenrahmenDerZeilen(zeilen: readonly { kontenrahmen: Kontenrahmen }[], eingestellt: Kontenrahmen): Kontenrahmen {
  return zeilen[0]?.kontenrahmen ?? eingestellt;
}
