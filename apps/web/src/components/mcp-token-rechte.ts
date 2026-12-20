import type { TokenScope } from "../server/modules/mcp/index.ts";
import type { SelectOption } from "./Select.tsx";

export const MCP_SCOPE: TokenScope = "haben:lesen";
export const FESTSCHREIBEN_SCOPE: TokenScope = "rechnungen:festschreiben";

export type TokenVorlageId = "mcp" | "webshop" | "belegarchiv" | "zeiterfassung" | "auswertung" | "benutzerdefiniert";

export interface TokenVorlage {
  id: TokenVorlageId;
  label: string;
  description: string;
  /** null bei „Benutzerdefiniert“: behält die aktuelle Auswahl unverändert */
  scopes: readonly TokenScope[] | null;
}

/** Typische Rechte-Profile als Startpunkt beim Anlegen eines Tokens (#3585) */
export const TOKEN_VORLAGEN: readonly TokenVorlage[] = [
  {
    id: "mcp",
    label: "KI-Assistent (MCP, nur lesen)",
    description: "Claude, lokales Modell oder Chat liest die Buchhaltung über MCP.",
    scopes: ["haben:lesen"],
  },
  {
    id: "webshop",
    label: "Webshop / Faktura (Entwürfe)",
    description: "Kontakte pflegen, Rechnungsentwürfe anlegen und Katalogartikel lesen.",
    scopes: ["kontakte:schreiben", "rechnungen:entwuerfe", "artikel:lesen"],
  },
  {
    id: "belegarchiv",
    label: "Belegarchiv",
    description: "Belege aus DMS oder Scanner hochladen (landen als „Zu prüfen“).",
    scopes: ["belege:anlegen"],
  },
  {
    id: "zeiterfassung",
    label: "Zeiterfassung",
    description: "Kontakte lesen und erfasste Leistungen eintragen.",
    scopes: ["kontakte:lesen", "leistungen:schreiben"],
  },
  {
    id: "auswertung",
    label: "Auswertung (nur lesen)",
    description: "Alle REST-API-Bereiche nur zum Lesen, ohne Schreibrechte und ohne MCP.",
    scopes: [
      "kontakte:lesen",
      "rechnungen:lesen",
      "angebote:lesen",
      "auftragsbestaetigungen:lesen",
      "lieferscheine:lesen",
      "belege:lesen",
      "artikel:lesen",
      "leistungen:lesen",
      "anlagen:lesen",
      "uebersicht:lesen",
    ],
  },
  {
    id: "benutzerdefiniert",
    label: "Benutzerdefiniert",
    description: "Rechte einzeln nach Bereich zusammenstellen.",
    scopes: null,
  },
];

export const VORLAGE_OPTIONEN: SelectOption[] = TOKEN_VORLAGEN.map((vorlage) => ({
  value: vorlage.id,
  label: vorlage.label,
  description: vorlage.description,
}));

export const GUELTIGKEIT_OPTIONEN: SelectOption[] = [
  { value: "30", label: "30 Tage" },
  { value: "90", label: "90 Tage" },
  { value: "365", label: "1 Jahr" },
];

export interface BereichStufe {
  value: "aus" | TokenScope;
  label: string;
  name: string;
}

export interface RestBereich {
  id: string;
  label: string;
  kurz?: string;
  stufen: readonly BereichStufe[];
}

/**
 * Standard-Bereiche der REST-API als Matrix mit Segmented-Stufen: Eine höhere Stufe schließt das Leserecht automatisch mit
 * ein (IMPLIED in server/modules/mcp/tokens.ts), sodass doppelte Lese-/Schreib-Checkboxen entfallen.
 */
export const REST_BEREICHE: readonly RestBereich[] = [
  {
    id: "kontakte",
    label: "Kontakte",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Kontakte" },
      { value: "kontakte:lesen", label: "Lesen", name: "Kontakte lesen (kontakte:lesen)" },
      { value: "kontakte:schreiben", label: "Schreiben", name: "Kontakte lesen, anlegen und ändern (kontakte:schreiben)" },
    ],
  },
  {
    id: "rechnungen",
    label: "Rechnungen",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Rechnungen" },
      { value: "rechnungen:lesen", label: "Lesen", name: "Rechnungen, Entwürfe und Serienvorlagen lesen (rechnungen:lesen)" },
      { value: "rechnungen:entwuerfe", label: "Entwürfe", name: "Rechnungen lesen, Entwürfe anlegen, ändern und löschen (rechnungen:entwuerfe)" },
    ],
  },
  {
    id: "angebote",
    label: "Angebote",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Angebote" },
      { value: "angebote:lesen", label: "Lesen", name: "Angebote und Entwürfe lesen (angebote:lesen)" },
      { value: "angebote:entwuerfe", label: "Entwürfe", name: "Angebote lesen, Entwürfe anlegen, ändern und löschen (angebote:entwuerfe)" },
    ],
  },
  {
    id: "auftragsbestaetigungen",
    label: "Auftragsbestätigungen",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Auftragsbestätigungen" },
      { value: "auftragsbestaetigungen:lesen", label: "Lesen", name: "Auftragsbestätigungen und ihre PDFs lesen (auftragsbestaetigungen:lesen)" },
      {
        value: "auftragsbestaetigungen:anlegen",
        label: "Festschreiben",
        name: "Auftragsbestätigungen festschreiben und lesen (auftragsbestaetigungen:anlegen)",
      },
    ],
  },
  {
    id: "lieferscheine",
    label: "Lieferscheine",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Lieferscheine" },
      { value: "lieferscheine:lesen", label: "Lesen", name: "Lieferscheine und Entwürfe lesen (lieferscheine:lesen)" },
      { value: "lieferscheine:entwuerfe", label: "Entwürfe", name: "Lieferscheine lesen, Entwürfe anlegen, ändern und löschen (lieferscheine:entwuerfe)" },
    ],
  },
  {
    id: "belege",
    label: "Belege",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Belege" },
      { value: "belege:lesen", label: "Lesen", name: "Belege lesen (belege:lesen)" },
      { value: "belege:anlegen", label: "Hochladen", name: "Belege lesen und hochladen, landen als „Zu prüfen“ (belege:anlegen)" },
    ],
  },
  {
    id: "artikel",
    label: "Artikel",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Katalogartikel" },
      { value: "artikel:lesen", label: "Lesen", name: "Katalogartikel lesen (artikel:lesen)" },
      { value: "artikel:schreiben", label: "Schreiben", name: "Katalogartikel lesen, anlegen und ändern (artikel:schreiben)" },
    ],
  },
  {
    id: "leistungen",
    label: "Leistungen",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Leistungen" },
      { value: "leistungen:lesen", label: "Lesen", name: "Leistungseinträge lesen (leistungen:lesen)" },
      { value: "leistungen:schreiben", label: "Schreiben", name: "Leistungseinträge lesen, anlegen und löschen (leistungen:schreiben)" },
    ],
  },
  {
    id: "anlagen",
    label: "Anlagen",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf das Anlagenverzeichnis" },
      { value: "anlagen:lesen", label: "Lesen", name: "Anlagenverzeichnis lesen (anlagen:lesen)" },
    ],
  },
  {
    id: "uebersicht",
    label: "Übersicht & offene Posten",
    kurz: "Übersicht",
    stufen: [
      { value: "aus", label: "Aus", name: "Kein Zugriff auf Übersicht und offene Posten" },
      {
        value: "uebersicht:lesen",
        label: "Lesen",
        name: "Stand auf einen Blick und offene Posten lesen; keine einzelnen Bankumsätze (uebersicht:lesen)",
      },
    ],
  },
];

export interface ErweitertesRecht {
  scope: TokenScope;
  label: string;
  /** Kurzname für die Statuszeile im zugeklappten Abschnitt */
  kurz: string;
  /** Kompakte Anzeige in der Liste bestehender Tokens */
  zeilenLabel: string;
  hint: string;
}

/** Kritischere oder quellenbezogene Rechte, im EinklappAbschnitt abgesetzt von den Standard-Bereichen */
export const ERWEITERTE_RECHTE: readonly ErweitertesRecht[] = [
  {
    scope: "rechnungen:festschreiben",
    label: "Entwürfe festschreiben & versenden",
    kurz: "Festschreiben",
    zeilenLabel: "Rechnungen: Festschreiben",
    hint: "Schreibt bereits bezahlte Entwürfe einer gewählten Quelle samt Buchung fest und versendet sie auf Wunsch per E-Mail; Storno und Korrektur bleiben in Haben.",
  },
  {
    scope: "rechnungen:extern",
    label: "Fremdrechnungen einliefern",
    kurz: "Fremdsystem",
    zeilenLabel: "Rechnungen: Fremdsystem",
    hint: "Liefert Ausgangsrechnungen und Stornos aus einem Fremdsystem ein; übernommen und gebucht wird in Haben.",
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
    scope: "webhooks:verwalten",
    label: "Webhooks verwalten",
    kurz: "Webhooks",
    zeilenLabel: "Webhooks: Verwalten",
    hint: "Legt eigene Webhooks an, liest, testet und löscht sie — nur für Ereignisse zu Daten, die das Token lesen darf.",
  },
];

/** Alle in der Oberfläche abgebildeten Scopes (mit etwaigen Doppelten, damit der Vollständigkeitstest sie findet) */
export function alleAbgebildetenScopes(): TokenScope[] {
  const matrixScopes = REST_BEREICHE.flatMap((bereich) => bereich.stufen.map((stufe) => stufe.value).filter((value): value is TokenScope => value !== "aus"));
  return [MCP_SCOPE, ...matrixScopes, ...ERWEITERTE_RECHTE.map((recht) => recht.scope)];
}

/** Aktive Stufe eines Bereichs in der Matrix; bei mehreren gilt die höchste Stufe der Liste */
export function bereichStufe(selected: ReadonlySet<TokenScope>, bereich: RestBereich): "aus" | TokenScope {
  return [...bereich.stufen].reverse().find((stufe) => stufe.value !== "aus" && selected.has(stufe.value))?.value ?? "aus";
}

/** Setzt die Stufe eines Bereichs und entfernt seine übrigen Scopes, sodass nie Lesen + Schreiben doppelt gesendet werden */
export function setzeBereichStufe(selected: ReadonlySet<TokenScope>, bereich: RestBereich, stufe: "aus" | TokenScope): Set<TokenScope> {
  const neu = new Set(selected);
  for (const eintrag of bereich.stufen) {
    if (eintrag.value !== "aus") neu.delete(eintrag.value);
  }
  if (stufe !== "aus") neu.add(stufe);
  return neu;
}

export function setzeScope(selected: ReadonlySet<TokenScope>, scope: TokenScope, aktiv: boolean): Set<TokenScope> {
  const neu = new Set(selected);
  if (aktiv) neu.add(scope);
  else neu.delete(scope);
  return neu;
}

export function scopesFuerVorlage(vorlageId: TokenVorlageId): Set<TokenScope> | null {
  const vorlage = TOKEN_VORLAGEN.find((eintrag) => eintrag.id === vorlageId);
  return vorlage?.scopes ? new Set(vorlage.scopes) : null;
}

/** Kurzstatus für den Kopf des zugeklappten Abschnitts „Erweiterte & buchungsrelevante Rechte“ */
export function erweiterteKurzstatus(selected: ReadonlySet<TokenScope>): string {
  const aktiv = ERWEITERTE_RECHTE.filter((recht) => selected.has(recht.scope)).map((recht) => recht.kurz);
  if (aktiv.length === 0) return "Keine gewählt";
  return `${aktiv.length} aktiv: ${aktiv.join(", ")}`;
}

/** Zusammenfassung über dem Knopf „Token anlegen“ */
export function rechteZaehlerText(anzahl: number): string {
  return anzahl === 1 ? "1 Recht gewählt" : `${anzahl} Rechte gewählt`;
}

const KURZ_LABELS: ReadonlyMap<string, string> = new Map<string, string>([
  [MCP_SCOPE, "KI-Assistent (MCP)"],
  ...REST_BEREICHE.flatMap((bereich) =>
    bereich.stufen
      .filter((stufe): stufe is BereichStufe & { value: TokenScope } => stufe.value !== "aus")
      .map((stufe): [string, string] => [stufe.value, `${bereich.kurz ?? bereich.label}: ${stufe.label}`]),
  ),
  ...ERWEITERTE_RECHTE.map((recht): [string, string] => [recht.scope, recht.zeilenLabel]),
]);

/** Kompakte Darstellung eines Rechts in der Liste bestehender Tokens ohne wiederholtes „API:“ */
export function kurzLabelFuerScope(scope: string): string {
  return KURZ_LABELS.get(scope) ?? scope;
}
