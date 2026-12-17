/**
 * Die Durchläufe der Ende-zu-Ende-Tests, jeder mit eigenem Server und eigener, leerer Datenbank, damit sie
 * parallel laufen: app.spec.ts legt die Daten für das Projekt „mit-daten“ an, die übrigen spielen je ein Thema
 * für sich durch. playwright.config.ts startet die Server, die Tests greifen über databaseUrlFuer direkt auf
 * ihre Datenbank zu, wo sie Daten von außen nachstellen.
 */

export const PORT = Number(process.env.E2E_PORT ?? 3100);
const databaseUrl = process.env.E2E_DATABASE_URL ?? "";

/** Name → Abstand des Ports zu E2E_PORT; der Hauptdurchlauf (app.spec.ts) hat den Port selbst */
export const DURCHLAEUFE = {
  gmbh: 1,
  rechnungen: 2,
  "belege-steuern": 3,
  rueckfragen: 4,
  belegimport: 5,
  "bb-import": 6,
  "beleg-storno": 11,
  "dauerfrist-euer": 12,
  verrechnung: 13,
  firmen: 14,
  passwort: 16,
  "fastbill-import": 17,
  // Umzug aus MOCO: Formular der Verbindung und verbundener Stand, ohne die API von MOCO aufzurufen
  "moco-import": 7,
  // GbR mit Feststellung (#639): Rechtsform vor der ersten Buchung, deshalb eigene Firma
  gbr: 8,
  "wiso-import": 18,
  "sevdesk-export": 19,
  "sevdesk-anlagen": 21,
  // Der Abstand 19 gehört sevdesk-export, 20 der nachgebauten sevDesk-API (SEVDESK_PORT), 21 dem
  // Durchlauf sevdesk-anlagen; vorjahre bekommt deshalb 22
  vorjahre: 22,
  steuerbefreiung: 23,
  ablage: 24,
  // Fragen zur Einrichtung und ausgeblendete Bereiche (#266): braucht eine Ersteinrichtung ohne Firmendaten
  einrichtung: 25,
  umstellung: 26,
  // Belege ohne Datei aus dem Accountable-Stapel (#1235, #1236): eigener Server und eigene Wegwerf-Datenbank
  "accountable-ohne-beleg": 27,
  fremdrechnung: 28,
  // Kleinunternehmer wechseln nur ohne Buchungen im Jahr: eigene Firma für die Rückfrage zur Umsatzgrenze
  "fremdrechnung-kleinunternehmer": 29,
  // Kontoabruf über FinTS (#654): nur dieser Server hat FINTS_PRODUKT_ID, die nachgebaute Bank liegt auf FINTS_BANK_PORT
  "fints-abruf": 30,
  // Etsy Payments (#1133): nur dieser Server fragt die nachgebaute Etsy-API auf ETSY_PORT
  "etsy-abruf": 32,
  // Zahlung und Gebühr eines Zahlungsdienstleisters in einer Zeile und in einem Schritt zugeordnet (#1417)
  "zahlung-gebuehr": 36,
  "bank-dubletten": 35,
  // Vorschläge der Bankliste markieren und gemeinsam bestätigen (#1440)
  "bank-bestaetigen": 37,
  // PayPal-Umsätze über die Transaction Search (#1512): nur dieser Server fragt die nachgebaute PayPal-API auf PAYPAL_PORT
  "paypal-abruf": 38,
  // Stripe (#1280): nur dieser Server fragt die nachgebaute Stripe-API auf STRIPE_PORT
  "stripe-abruf": 40,
  // Abschnitte von belege-steuern, jeder aus dem Abzug nach dessen Einrichtung (ABZUG_AUS)
  "belege-steuern-belege": 42,
  "belege-steuern-erklaerungen": 43,
  "belege-steuern-bank": 44,
  "belege-steuern-einstellungen": 45,
  // Abschnitte von rechnungen, ebenso aus dem Abzug nach dessen Einrichtung
  "rechnungen-kontakte": 46,
  "rechnungen-artikel": 47,
  "rechnungen-kasse": 48,
  "rechnungen-angebote": 49,
  // Warteschlange der KI-Auslesung (#1735): nur dieser Server liest Belege mit dem nachgebauten Dienst auf KI_PORT aus
  "ki-warteschlange": 50,
  // Amazon Datenabruf (#1947): nur dieser Server fragt die nachgebaute SP-API auf AMAZON_PORT; 53, weil KI_PORT belegt
  "amazon-abruf": 53,
  // 52 gehört der nachgebauten Amazon-API; der Abschlussserver muss auch im gemeinsamen lokalen Lauf getrennt bleiben.
  abschlusskontrollen: 54,
  // Steuersatz am Eingangsbeleg (#696), Abschnitt von belege-steuern
  "belege-steuern-steuersatz": 55,
  "vivid-abruf": 56,
  // 57 gehört der nachgebauten Vivid-API.
  gesellschafterbeschluss: 58,
  "ebay-abruf": 59,
  // Konten wählen beim Verbinden über Enable Banking (#2168): nur dieser Server fragt die nachgebaute API auf EB_KONTENWAHL_PORT
  "eb-kontenwahl": 61,
  // 60 und 62 gehören den nachgebauten eBay- und Enable-Banking-APIs.
  ek: 63,
  // Umsätze von Hand (#1867): eintragen, Fundstelle nachtragen, stornieren
  "bank-von-hand": 64,
  // Rückfrage beim Verlassen von Editor und Kontaktformular (#2550), Abschnitt von rechnungen
  "rechnungen-verlassen": 65,
  // Ort zur deutschen PLZ vorschlagen (#2393): das Kontaktformular, ohne Aufruf nach außen
  "kontakte-ort": 66,
  // Positionen eines Belegs am Handy (#1975): Knöpfe, Blatt und Zustände, Abschnitt von belege-steuern
  "belege-steuern-handy": 67,
  // Übermittlung an ELSTER im Hintergrund (#1300): nur dieser Server hat ein langsames simuliertes ERiC
  "elster-hintergrund": 68,
  // Rechnung nach § 19 UStG nach dem Wechsel zur Regelbesteuerung (#2014): Kleinunternehmer ausschalten geht nur in einer eigenen Firma
  "kleinunternehmer-wechsel": 69,
  // Überzahlung eines Kunden und ihre Rückzahlung (#2333)
  ueberzahlung: 70,
  // Geprüfter Bilanzbeginn für Einzelunternehmen (#418), ohne Daten der übrigen Durchläufe.
  gewinnermittlung: 71,
  // Konto eines verbundenen App Stores oder von Google Play (#2900): Status, Hinweis und Knopf zur Store-Verbindung
  "bank-store": 72,
  "rechnungen-positionen": 73,
  // Mehrere Betriebe eines Einzelunternehmers (#484): Rechtsform und Betriebe sind ab der ersten Buchung Sache der Firma, deshalb eigene Firma
  betriebe: 74,
  // Abschnitte aus belege-steuern-belege, belege-steuern-bank, rechnungen-angebote und gmbh (das nur noch einrichtet),
  // damit keiner allein seinen Teil bestimmt (e2e/dauern.ts)
  "belege-steuern-positionen": 75,
  "belege-steuern-vorsteuer": 76,
  "belege-steuern-anlagen": 77,
  "rechnungen-abrechnung": 78,
  "gmbh-buchhaltung": 79,
  "gmbh-lohn": 80,
  "belege-steuern-fremdwaehrung": 81,
} as const;
export type Durchlauf = keyof typeof DURCHLAEUFE;

/**
 * Abschnitte eines Durchlaufs (#1742): Der Durchlauf links beginnt mit einer Kopie der Datenbank, die der rechts nach
 * seiner Einrichtung gesichert hat (e2e/abzug.ts), mit eigenem Server, damit die Abschnitte parallel laufen, ohne sich
 * Daten zu teilen. Playwright startet ihn erst nach dem rechts (dependencies in playwright.config.ts).
 */
export const ABZUG_AUS: Partial<Record<Durchlauf, Durchlauf>> = {
  "belege-steuern-belege": "belege-steuern",
  "belege-steuern-erklaerungen": "belege-steuern",
  "belege-steuern-bank": "belege-steuern",
  "belege-steuern-einstellungen": "belege-steuern",
  "belege-steuern-steuersatz": "belege-steuern",
  "belege-steuern-handy": "belege-steuern",
  "belege-steuern-positionen": "belege-steuern",
  "belege-steuern-vorsteuer": "belege-steuern",
  "belege-steuern-anlagen": "belege-steuern",
  "belege-steuern-fremdwaehrung": "belege-steuern",
  "rechnungen-kontakte": "rechnungen",
  "rechnungen-artikel": "rechnungen",
  "rechnungen-kasse": "rechnungen",
  "rechnungen-angebote": "rechnungen",
  "rechnungen-verlassen": "rechnungen",
  "rechnungen-positionen": "rechnungen",
  "rechnungen-abrechnung": "rechnungen",
  "gmbh-buchhaltung": "gmbh",
  "gmbh-lohn": "gmbh",
};

/** Projekte in playwright.config.ts, die den Hauptserver auf PORT nutzen; „mit-daten“ in drei Gruppen (MIT_DATEN) */
export const HAUPTPROJEKTE = ["ablauf", "abzug", "mit-daten", "mit-daten-2", "mit-daten-3", "handy-webkit", "ohne-daten"] as const;
export type Projekt = (typeof HAUPTPROJEKTE)[number] | Durchlauf;

/** Die Projekte, die nach „ablauf“ mit dessen Daten aus dem Abzug laufen; jedes in einem eigenen Teil nach e2e-vorlauf */
export const MIT_DATEN = ["mit-daten", "mit-daten-2", "mit-daten-3"] as const satisfies readonly Projekt[];

/**
 * Feste Verteilung der Projekte auf die CI-Teile (Matrix in .github/workflows/ci.yml, E2E_TEIL), nach Dauer statt
 * nach Datei wie `--shard`. „vorlauf“ spielt nur „ablauf“ (app.spec.ts) durch und sichert den Abzug samt Build-Artefakt:
 * Die drei „mit-daten“-Teile warten darauf und spielen ihn direkt ein (`E2E_ABZUG=1`, ohne zweiten Build und ohne
 * zweites `app.spec.ts`), jeder weitere Durchlauf im Vorlauf verlängerte diese Kette. Die übrigen Teile laufen parallel
 * zum Vorlauf. Jedes Kernprojekt steht in genau einem Teil; mehrfach nur „abzug“ und die kurzen Durchläufe, aus deren
 * Abzug Abschnitte beginnen (ABZUG_AUS): So lassen sich die Abschnitte nach Dauer auf die Teile verteilen
 * (e2e-teile.test.ts). Playwright startet die Projekte eines Teils in dieser Reihenfolge (playwright.config.ts):
 * Quellen der Abschnitte zuerst, dann das längste zuerst, damit kein langes Projekt am Ende allein läuft. Ein neuer
 * Durchlauf kommt in den kürzesten Teil, aber nie in den Vorlauf.
 */
export const TEILE = {
  vorlauf: ["ablauf", "abzug"],
  // Abschnitte der Bank aus „belege-steuern“, Abrufe und kurze Durchläufe mit eigener Firma
  abrufe: [
    "belege-steuern",
    "belege-steuern-bank",
    "belege-steuern-vorsteuer",
    "belege-steuern-anlagen",
    "fints-abruf",
    "firmen",
    "belege-steuern-steuersatz",
    "ablage",
    "belege-steuern-fremdwaehrung",
    "kleinunternehmer-wechsel",
    "bank-von-hand",
    "sevdesk-export",
    "abschlusskontrollen",
    "bank-bestaetigen",
    "moco-import",
  ],
  "mit-daten": ["abzug", "mit-daten"],
  "mit-daten-2": ["abzug", "mit-daten-2"],
  "mit-daten-3": ["abzug", "mit-daten-3"],
  // Belege, Erklärungen und Einstellungen aus „belege-steuern“, dazu kurze Durchläufe
  "belege-steuern": [
    "belege-steuern",
    "belege-steuern-erklaerungen",
    "belege-steuern-einstellungen",
    "belege-steuern-belege",
    "belege-steuern-positionen",
    "belege-steuern-handy",
    "ek",
    "kontakte-ort",
    "zahlung-gebuehr",
    "paypal-abruf",
  ],
  // Die langen Abschnitte aus „rechnungen“, dazu kurze Durchläufe
  rechnungen: [
    "rechnungen",
    "rechnungen-kontakte",
    "rechnungen-angebote",
    "rechnungen-artikel",
    "rechnungen-abrechnung",
    "stripe-abruf",
    "eb-kontenwahl",
    "bank-dubletten",
    "rechnungen-verlassen",
    "vivid-abruf",
    "vorjahre",
    "accountable-ohne-beleg",
    "umstellung",
  ],
  // Die GmbH mit ihren Abschnitten, die kurzen Abschnitte aus „rechnungen“, dazu kurze Durchläufe
  gmbh: [
    "gmbh",
    "rechnungen",
    "gmbh-buchhaltung",
    "passwort",
    "rechnungen-kasse",
    "beleg-storno",
    "gmbh-lohn",
    "einrichtung",
    "amazon-abruf",
    "ebay-abruf",
    "elster-hintergrund",
    "betriebe",
    "etsy-abruf",
    "rechnungen-positionen",
  ],
  // Importe und Durchläufe ohne Abzug
  importe: [
    "rueckfragen",
    "steuerbefreiung",
    "bb-import",
    "fremdrechnung",
    "belegimport",
    "verrechnung",
    "dauerfrist-euer",
    "gbr",
    "gewinnermittlung",
    "ki-warteschlange",
    "sevdesk-anlagen",
    "wiso-import",
    "fremdrechnung-kleinunternehmer",
    "gesellschafterbeschluss",
    "bank-store",
    "fastbill-import",
    "ueberzahlung",
    // Nutzt den Hauptserver, aber nicht dessen Daten: nie in einem Teil mit „abzug“, das die Hauptdatenbank ersetzt
    "ohne-daten",
  ],
} as const satisfies Record<string, readonly Projekt[]>;
export type Teil = keyof typeof TEILE;

/**
 * Zusätzliche E2E-Teile für den Nacht- und Release-Workflow (ci-voll.yml) sowie gezielte PR-Filter (e2e-webkit):
 * starten nur den Hauptserver statt aller Durchläufe. „barrierefreiheit-voll“ nimmt auch screenshots.yml für die
 * Bilder der Doku (e2e-teile.test.ts).
 */
export const NACHTLAUF_TEILE = {
  "barrierefreiheit-voll": ["ablauf", "abzug", "mit-daten"],
  "handy-webkit": ["ablauf", "abzug", "handy-webkit"],
} as const satisfies Record<string, readonly Projekt[]>;
export type NachtlaufTeil = keyof typeof NACHTLAUF_TEILE;

/** Projekte des Teils aus E2E_TEIL; ohne Angabe alle (undefined), ein unbekannter Name bricht ab */
export function projekteFuerTeil(teil = process.env.E2E_TEIL): readonly Projekt[] | undefined {
  if (!teil) return undefined;
  if (teil in TEILE) return TEILE[teil as Teil];
  if (teil in NACHTLAUF_TEILE) return NACHTLAUF_TEILE[teil as NachtlaufTeil];
  throw new Error(`E2E_TEIL „${teil}“ unbekannt, erlaubt: ${[...Object.keys(TEILE), ...Object.keys(NACHTLAUF_TEILE)].join(", ")}`);
}

/**
 * Die Werte von `--project` im Aufruf von Playwright, wie Playwright sie liest (`--project=a`, `--project a b`, mehrfach);
 * ohne `--project` undefined. Damit startet playwright.config.ts nur die Server der gewählten Projekte, nicht alle Durchläufe.
 * Im UI-Modus (`--ui`, `--ui-host`, `--ui-port`) ist `--project` nur die erste Auswahl, dort lassen sich alle Projekte starten:
 * dann ebenfalls undefined.
 */
export function projekteAusAufruf(argv: readonly string[] = process.argv): string[] | undefined {
  if (argv.some((arg) => /^--ui(?:-host|-port)?(?:=|$)/.test(arg))) return undefined;
  const namen = argv.flatMap((arg, i) => {
    if (arg.startsWith("--project=")) return [arg.slice("--project=".length)];
    if (arg !== "--project") return [];
    const naechsteOption = argv.findIndex((weiter, j) => j > i && weiter.startsWith("-"));
    return argv.slice(i + 1, naechsteOption === -1 ? undefined : naechsteOption);
  });
  return namen.length > 0 ? namen : undefined;
}

/**
 * Die Projekte, deren Name auf eines der `muster` passt, samt ihren Abhängigkeiten. Wie Playwright (filterProjects in
 * playwright/lib/runner): ohne Groß- und Kleinschreibung, `*` als Platzhalter.
 */
export function mitAbhaengigkeiten(projekte: readonly { name: string; dependencies?: readonly string[] }[], muster: readonly string[]): Set<string> {
  const ausdruecke = muster.map(
    (wert) =>
      new RegExp(
        `^${wert
          .toLocaleLowerCase()
          .split("*")
          .map((teil) => teil.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join(".*")}$`,
      ),
  );
  const gewaehlt = new Set<string>();
  const hinzu = (name: string) => {
    if (gewaehlt.has(name)) return;
    gewaehlt.add(name);
    for (const abhaengig of projekte.find((projekt) => projekt.name === name)?.dependencies ?? []) hinzu(abhaengig);
  };
  for (const { name } of projekte) if (ausdruecke.some((ausdruck) => ausdruck.test(name.toLocaleLowerCase()))) hinzu(name);
  return gewaehlt;
}

/** Die nachgebaute Enable-Banking-API in belege-steuern-einstellungen.spec.ts; + 7 und + 8 belegen langsame-anfrage und beenden */
export const ENABLE_BANKING_PORT = PORT + 9;

/** Nachgebaute FinTS-Bank in fints-abruf.spec.ts (@haben/import/fints-testbank) */
export const FINTS_BANK_PORT = PORT + 31;

/** Nachgebaute Etsy-API mit Anmeldung in etsy-abruf.spec.ts (ETSY_API_URL, ETSY_TOKEN_URL, ETSY_AUTH_URL) */
export const ETSY_PORT = PORT + 33;

/** Nachgebaute Stripe-API in stripe-abruf.spec.ts (STRIPE_API_URL) */
export const STRIPE_PORT = PORT + 41;

/**
 * Nachgebauter Dienst des BZSt für die Bestätigung von USt-IdNrn. in belege-steuern-erklaerungen.spec.ts (EVATR_API_URL, #1385); jeder
 * Server zeigt dorthin, damit kein Test das echte BZSt fragt
 */
export const EVATR_PORT = PORT + 34;

/** Nachgebaute Transaction Search von PayPal in paypal-abruf.spec.ts (PAYPAL_API_URL) */
export const PAYPAL_PORT = PORT + 39;

/** Nachgebaute Vivid-API in vivid-abruf.spec.ts (VIVID_API_URL) */
export const VIVID_PORT = PORT + 57;

/** Nachgebauter OpenAI-kompatibler KI-Dienst in ki-warteschlange.spec.ts (EXTRACTION_BASE_URL) */
export const KI_PORT = PORT + 51;

/** Nachgebaute SP-API von Amazon mit LWA in amazon-abruf.spec.ts (AMAZON_SP_API_URL, AMAZON_LWA_TOKEN_URL) */
export const AMAZON_PORT = PORT + 52;

/** Platzhalter für FINTS_PRODUKT_ID im Durchlauf „fints-abruf“; eine echte Registrierungsnummer steht nie im Repository */
export const FINTS_PRODUKT_E2E = "HABENE2ETESTPRODUKT";

/** Nachgebaute Paketquelle für eigene Layouts in layouts.spec.ts (LAYOUTS_PACKAGES_URL) */
export const LAYOUT_PAKETE_PORT = PORT + 10;

/** Nachgebaute sevDesk-API in sevdesk-anlagen.spec.ts (SEVDESK_API_URL) */
export const SEVDESK_PORT = PORT + 20;

/** Zweiter Server in firmen.spec.ts auf derselben Datenbank, mit so vielen Firmen, dass der Wechsler ein Suchfeld hat */
export const FIRMEN_VIELE_PORT = PORT + 15;

export const portFuer = (durchlauf?: Durchlauf) => PORT + (durchlauf ? DURCHLAEUFE[durchlauf] : 0);

/** Neben der E2E-Datenbank, Name endet wie verlangt auf „e2e“: haben_e2e → haben_gmbh_e2e */
export const databaseUrlFuer = (durchlauf?: Durchlauf, basis = databaseUrl) =>
  durchlauf ? basis.replace(/e2e(\?.*)?$/i, `${durchlauf.replace(/-/g, "_")}_e2e$1`) : basis;

/** Echte Server nutzen optional die App-Anmeldung; direkte SQL-Fixtures behalten databaseUrlFuer. */
export function appDatabaseUrlFuer(durchlauf?: Durchlauf, server: string = durchlauf ?? "ablauf") {
  if (!process.env.E2E_APP_DATABASE_URL) return databaseUrlFuer(durchlauf);
  const url = new URL(databaseUrlFuer(durchlauf, process.env.E2E_APP_DATABASE_URL));
  // Die Identitätsprobe unterscheidet den Hauptserver von den zusätzlichen Servern gegen dieselbe Datenbank.
  url.searchParams.set("application_name", `haben-e2e-${server}`);
  return url.toString();
}

/** Die anderen Firmen im Durchlauf „firmen“ (#504); ihre Instanzen muss es nicht geben. Der zweite Name ist lang und ohne Trennstelle */
export const ANDERE_FIRMEN = [
  { name: "Werkstatt Süd", url: "https://werkstatt.example.de" },
  { name: "Gebäudereinigungsgesellschaft Nordfriesland", url: "https://reinigung.example.de" },
];

/** HABEN_BETREIBER_* im Durchlauf „firmen“ (#949): eine gehostete Instanz mit Name und den drei Links des Betreibers */
export const BETREIBER = {
  name: "Muster Hosting",
  support: "https://hilfe.muster-hosting.example/support",
  impressum: "https://muster-hosting.example/impressum",
  datenschutz: "https://muster-hosting.example/datenschutz",
};

/** HABEN_FIRMEN für einen Server unter `eigene`: er selbst als „Studio Nord“ und die anderen */
export const habenFirmen = (eigene: string, andere = ANDERE_FIRMEN) =>
  [{ name: "Studio Nord", url: eigene }, ...andere].map((firma) => `${firma.name}|${firma.url}`).join(";");

/** Nachgebaute eBay-API, neben dem eigenen Browserdurchlauf. */
export const EBAY_PORT = PORT + 60;

/** Nachgebaute Enable-Banking-API in eb-kontenwahl.spec.ts, mit Sitzungen und Umsätzen (ENABLE_BANKING_API_URL) */
export const EB_KONTENWAHL_PORT = PORT + 62;
