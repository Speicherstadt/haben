import type { TokenScope } from "../server/modules/mcp/index.ts";

export interface ErweitertesRecht {
  scope: TokenScope;
  label: string;
  /** Kurzname für die Statuszeile im zugeklappten Abschnitt */
  kurz: string;
  /** Kompakte Anzeige in der Liste bestehender Tokens */
  zeilenLabel: string;
  hint: string;
  /** Leserecht, das dieses Recht einschließt (IMPLIED in server/modules/mcp/tokens.ts); die Matrix zeigt es an */
  liest?: TokenScope;
  /** Überschrift über zusammengehörigen Rechten, die in der Liste nacheinander stehen */
  gruppe?: string;
}

/** Kritischere oder quellenbezogene Rechte, im EinklappAbschnitt abgesetzt von den Standard-Bereichen */
export const ERWEITERTE_RECHTE: readonly ErweitertesRecht[] = [
  {
    scope: "haben:bankabruf",
    label: "Bankabruf starten (KI-Assistent)",
    kurz: "Bankabruf",
    zeilenLabel: "Bankabruf",
    liest: "haben:lesen",
    hint: "Holt neue Umsätze wie „Jetzt abrufen“ unter Bank. TANs und Zugangsdaten gibst du nur in Haben ein, zuordnen und buchen kann der Assistent nicht.",
  },
  {
    scope: "rechnungen:festschreiben",
    label: "Entwürfe festschreiben & versenden",
    kurz: "Festschreiben",
    zeilenLabel: "Rechnungen: Festschreiben",
    liest: "rechnungen:lesen",
    hint: "Schreibt bereits bezahlte Entwürfe einer gewählten Quelle samt Buchung fest, unbezahlte nur mit dem Haken dafür, und versendet sie auf Wunsch per E-Mail; Abschlags- und Schlussrechnung, Storno und Korrektur bleiben in Haben.",
  },
  {
    scope: "rechnungen:mahnen",
    label: "Rechnungen mahnen",
    kurz: "Mahnen",
    zeilenLabel: "Rechnungen: Mahnen",
    liest: "rechnungen:lesen",
    hint: "Mahnt überfällige Rechnungen der gewählten Quelle wie unter Mahnwesen und versendet die Mahnung auf Wunsch per E-Mail; bucht nichts. Liegt im Bankabgleich ein passender Eingang, mahnt Haben nicht.",
  },
  {
    scope: "lieferscheine:festschreiben",
    label: "Lieferscheine festschreiben",
    kurz: "Lieferscheine",
    zeilenLabel: "Lieferscheine: Festschreiben",
    liest: "lieferscheine:lesen",
    hint: "Schreibt Lieferschein-Entwürfe der gewählten Quelle, die zu einer Rechnung gehören, mit Nummer und PDF fest; bucht nichts. Storno und Korrektur sowie Lieferscheine zu stornierten Rechnungen bleiben in Haben.",
  },
  {
    scope: "rechnungen:extern",
    label: "Fremdrechnungen einliefern",
    kurz: "Fremdrechnungen",
    zeilenLabel: "Rechnungen: Fremdsystem",
    hint: "Liefert Ausgangsrechnungen und Stornos aus einem Fremdsystem ein und meldet, wann sie versendet wurden; übernommen und gebucht wird in Haben. Liest alle Einträge zum Übernehmen mit Dateiname und Stand, auch die aus Postfach, Belegen und dem Hochladen, außerdem die nächste Rechnungsnummer und die letzte in Haben vergebene mit Datum, je Jahr, beim Zähler je Kunde für einzelne Kunden.",
  },
  {
    scope: "rechnungen:versand-melden",
    label: "Versand melden",
    kurz: "Versand melden",
    zeilenLabel: "Rechnungen: Versand melden",
    liest: "rechnungen:lesen",
    hint: "Markiert festgeschriebene Rechnungen als versendet, wenn ein anderes Programm sie verschickt hat, und ersetzt dabei eine bestehende Markierung; sendet und bucht nichts.",
  },
  {
    scope: "rechnungen:vorlagen-anlegen",
    label: "Serienvorlagen anlegen",
    kurz: "Vorlagen anlegen",
    zeilenLabel: "Serienvorlagen: Anlegen",
    hint: "Legt neue Vorlagen für wiederkehrende Rechnungen an.",
  },
  {
    scope: "rechnungen:vorlagen-bearbeiten",
    label: "Serienvorlagen bearbeiten",
    kurz: "Vorlagen bearbeiten",
    zeilenLabel: "Serienvorlagen: Bearbeiten",
    hint: "Ändert pausierte Vorlagen und löscht Vorlagen ohne erzeugte Rechnungen.",
  },
  {
    scope: "bank:importieren",
    label: "Bankumsätze importieren",
    kurz: "Bank-Import",
    zeilenLabel: "Bankumsätze: Importieren",
    hint: "Liefert Bankumsätze in freigegebene Quellen; liest keine Umsätze und bucht nichts.",
  },
  {
    scope: "kontoauszuege:anlegen",
    label: "Kontoauszüge hochladen",
    kurz: "Kontoauszüge",
    zeilenLabel: "Kontoauszüge: Hochladen",
    hint: "Lädt Kontoauszüge als Entwurf ohne Umsätze hoch und liest keine Umsätze; Festschreiben und Stornieren bleiben in Haben.",
  },
  {
    scope: "webhooks:verwalten",
    label: "Webhooks verwalten",
    kurz: "Webhooks",
    zeilenLabel: "Webhooks: Verwalten",
    hint: "Legt eigene Webhooks an, liest, testet und löscht sie – nur für Ereignisse zu Daten, die das Token lesen darf.",
  },
  {
    scope: "adressbuch:lesen",
    label: "Adressbuch (CardDAV)",
    kurz: "Adressbuch",
    zeilenLabel: "Adressbuch (CardDAV)",
    hint: "Liest Kontakte und Ansprechpartner mit Telefon, E-Mail, Anschrift, Webseite, Kundennummer und Funktion fürs Handy.",
  },
  // Belege herunterladen (#3872), ändern und buchen (#439): eigene Rechte statt Stufen über „Hochladen“, sonst ersetzte eine höhere Stufe belege:anlegen
  {
    scope: "belege:dateien",
    label: "Belege herunterladen",
    kurz: "Belege herunterladen",
    zeilenLabel: "Belege: Herunterladen",
    liest: "belege:lesen",
    gruppe: "Belege",
    hint: "Liest Belege und lädt ihre Dateien herunter, wie sie hochgeladen wurden, auch von gebuchten und stornierten; ändert nichts.",
  },
  {
    scope: "belege:bearbeiten",
    label: "Belege ändern",
    kurz: "Belege ändern",
    zeilenLabel: "Belege: Ändern",
    liest: "belege:lesen",
    gruppe: "Belege",
    hint: "Ändert ungebuchte Belege (Lieferant, Nummer, Datum, Positionen, Steuer) mit Versionsprüfung; bucht nichts.",
  },
  {
    scope: "belege:buchen",
    label: "Belege buchen",
    kurz: "Belege buchen",
    zeilenLabel: "Belege: Buchen",
    liest: "belege:lesen",
    gruppe: "Belege",
    hint: "Liest die Buchungsvorschau und bucht Belege ohne Klick in Haben, mit denselben Prüfungen; gebuchte Belege sind festgeschrieben, Storno bleibt in Haben.",
  },
];
