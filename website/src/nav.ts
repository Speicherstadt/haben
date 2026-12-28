import { type Nav, titles as titlesOf } from "@speicherstadt/docs";
import { LANGUAGES } from "./site.ts";

/**
 * Die Seitenleiste: Datei ohne .md, dann ihr Name, auch Titel der Seite ohne eigenes `title:`. Eine neue Seite kommt
 * hier dazu; ohne Eintrag bleiben die Entscheidungen unter adr/ und die Weiterleitungen alter Adressen.
 */
export const nav: Nav = [
  ["index", "Start"],
  ["ueberblick", "Übersicht"],
  ["gehostet", "Ohne eigenen Server"],
  {
    label: "Installation",
    items: [
      ["installation", "Anleitung"],
      ["compose-generator", "Compose-Generator"],
      {
        label: "Plattformen",
        collapsed: true,
        items: [
          ["synology", "Synology"],
          ["truenas", "TrueNAS SCALE"],
          ["unraid", "Unraid"],
          ["coolify", "Coolify"],
          ["plesk", "Plesk"],
          ["kubernetes", "Kubernetes"],
        ],
      },
      {
        label: "Server einstellen",
        collapsed: true,
        items: [
          ["installation-konfiguration", "Konfiguration"],
          ["installation-anbindungen", "Anbindungen"],
          ["installation-sso", "Single Sign-on"],
        ],
      },
      ["installation-instanzen", "Mehrere Instanzen"],
    ],
  },
  {
    label: "Erste Schritte",
    items: [
      ["einrichtung", "Einrichten"],
      ["einrichtung-elster", "ELSTER einrichten"],
      ["einrichtung-email", "E-Mail-Versand"],
      ["beleggestaltung", "Beleggestaltung"],
      ["steuerberatung", "Zugang für die Steuerberatung"],
      ["einrichtung-echtbetrieb", "Von der Testinstanz in den Echtbetrieb"],
      {
        label: "Bedienung",
        collapsed: true,
        items: [
          ["suche", "Suchen"],
          ["barrierefreiheit", "Tastatur und Barrierefreiheit"],
        ],
      },
    ],
  },
  {
    label: "Umzug und Import",
    items: [
      ["umzug", "Ablauf"],
      {
        label: "Aus anderen Programmen",
        collapsed: true,
        items: [
          ["lexoffice", "Lexoffice"],
          ["sevdesk", "sevDesk"],
          ["fastbill", "FastBill"],
          ["moco", "MOCO"],
          ["buchhaltungsbutler", "BuchhaltungsButler"],
          ["accountable", "Accountable"],
          ["wiso", "WISO EÜR & Kasse"],
          ["papierkram", "Papierkram"],
        ],
      },
      ["csv-import", "CSV-Import"],
      ["belegimport", "JSON-Eingang für Umzüge"],
    ],
  },
  {
    label: "Verkauf",
    items: [
      {
        label: "Rechnungen",
        collapsed: true,
        items: [
          ["rechnungen", "Schreiben und E-Rechnung"],
          ["rechnungen-umsatzsteuer", "Umsatzsteuer und Buchung"],
          ["rechnungen-zahlung", "Zahlung und Mahnung"],
          ["rechnungen-korrigieren", "Stornieren und korrigieren"],
          ["rechnungen-texte", "Artikel und Textbausteine"],
        ],
      },
      ["angebote", "Angebote"],
      ["kontakte", "Kontakte"],
      ["leistungen", "Zeiteinträge"],
      ["belegvorlagen", "Eigene Belegvorlagen"],
    ],
  },
  {
    label: "Belege",
    items: [
      {
        label: "Erfassen",
        collapsed: true,
        items: [
          ["belege", "Überblick"],
          ["belege-hochladen", "Hochladen und REST-API"],
          ["belege-email", "Per E-Mail"],
          ["belege-e-rechnung", "E-Rechnung und GiroCode"],
          ["belege-ki", "KI-Auslesung"],
          ["belege-vertraege", "Anhänge ohne Beleg"],
          ["belege-liste", "Liste und Status"],
        ],
      },
      {
        label: "Prüfen und buchen",
        collapsed: true,
        items: [
          ["belege-pruefen", "Beleg prüfen"],
          ["belege-betraege", "Beträge und Steuersätze"],
          ["belege-kategorien", "Kategorien"],
          ["belege-privatanteil", "Privatanteil"],
          ["belege-abrechnung", "Abrechnungen"],
          ["belege-buchen", "Buchen"],
          ["belege-stornieren", "Stornieren und löschen"],
        ],
      },
      {
        label: "Bezahlen",
        collapsed: true,
        items: [
          ["belege-bezahlen", "Bezahlung festlegen"],
          ["belege-ueberweisen", "Überweisen"],
          ["belege-iban", "Abweichende IBAN"],
          ["belege-verrechnen", "Verrechnen"],
        ],
      },
      {
        label: "Aus dem Ausland",
        collapsed: true,
        items: [
          ["belege-ausland", "Reverse Charge (§ 13b)"],
          ["belege-erwerb", "Erwerb aus der EU"],
          ["belege-einfuhr", "Einfuhrumsatzsteuer"],
          ["belege-fremdwaehrung", "Fremdwährung"],
        ],
      },
      {
        label: "Besondere Belege",
        collapsed: true,
        items: [
          ["belege-dauerbelege", "Dauerbelege"],
          ["belege-bewirtung", "Bewirtung"],
          ["belege-weiterberechnen", "Weiterberechnen"],
        ],
      },
    ],
  },
  {
    label: "Ausgaben",
    items: [
      ["pauschalen", "Pauschalen"],
      ["fahrtenbuch", "Fahrtenbuch"],
      ["kasse", "Kassenbuch"],
      ["anlagen", "Anlagen und AfA"],
    ],
  },
  {
    label: "Bank",
    items: [
      ["bank", "Bankimport und Abgleich"],
      ["bank-kontoauszuege", "Kontoauszüge als Datei"],
      {
        label: "Zahlungsdienstleister",
        collapsed: true,
        items: [
          ["bank-zahlungsdienstleister", "Alle Anbieter"],
          ["bank-ebay-kontoloeschungen", "eBay-Kontolöschungen"],
        ],
      },
      {
        label: "Ohne Abruf",
        collapsed: true,
        items: [
          ["bank-spaltenzuordnung", "Andere Banken"],
          ["bank-von-hand", "Umsätze von Hand"],
        ],
      },
      ["bank-steuern-darlehen", "Steuerzahlungen und Darlehen"],
    ],
  },
  {
    label: "Steuern",
    items: [
      {
        label: "Umsatzsteuer",
        collapsed: true,
        items: [
          ["umsatzsteuer", "Voranmeldung"],
          ["umsatzsteuer-sondergebiete", "Sondergebiete"],
        ],
      },
      ["jahreserklaerung", "Jahreserklärungen"],
      {
        label: "Abgabe an ELSTER",
        collapsed: true,
        items: [
          ["elster-abgabe", "Alle Wege"],
          ["elster-mit-erweiterung", "Mit der Erweiterung"],
          ["elster-erweiterung-datenschutz", "Datenschutz der Erweiterung"],
          ["elster-mit-assistent", "Mit dem KI-Assistenten"],
        ],
      },
      ["fristen", "Fristen"],
      ["finanzamt", "Finanzamt"],
    ],
  },
  {
    label: "Auswertungen",
    items: [
      ["auswertungen", "EÜR und offene Posten"],
      ["exporte", "DATEV-Export und Jahresarchiv"],
      ["bwa", "BWA"],
      ["liquiditaet", "Liquiditätsvorschau"],
    ],
  },
  {
    label: "Lohn",
    items: [
      ["lohn", "Lohn und Gehalt"],
      ["lohn-plan", "Plan und offene Punkte"],
    ],
  },
  {
    label: "Rechtsformen",
    items: [
      ["einzelunternehmen-bilanz", "Bilanzierung im Einzelunternehmen"],
      ["gbr-kapitalkonten", "GbR: Feststellung und Kapitalkonten"],
      ["gbr-sonderbetrieb", "GbR: Sonderbetrieb"],
      ["gbr-gewerbesteuer", "GbR: Gewerbesteuer"],
      {
        label: "GmbH und UG",
        collapsed: true,
        items: [
          ["gmbh", "Ablauf eines Jahres"],
          ["gmbh-abschluss", "Abschluss"],
        ],
      },
    ],
  },
  {
    label: "Buchhaltung und GoBD",
    items: [
      ["buchhaltung", "Buchungslogik"],
      ["buchhaltung-buchungssaetze", "Buchungssätze"],
      ["verfahrensdokumentation", "Verfahrensdokumentation"],
    ],
  },
  {
    label: "Schnittstellen",
    items: [
      ["ki-assistenten", "KI-Assistenten (MCP)"],
      ["api", "REST-API"],
      ["api-uebersicht", "REST-API, Übersicht"],
      ["api-bankumsaetze", "REST-API, Bankumsätze"],
      ["api-buchen", "REST-API, Belege buchen"],
      ["api-mahnen", "REST-API, Mahnen"],
      ["webhooks", "Webhooks"],
      ["dokumentenarchiv", "Dokumentenarchiv"],
      ["eigene-seiten", "Eigene Seiten"],
    ],
  },
  {
    label: "Betrieb",
    items: [
      ["installation-backup", "Backup und Updates"],
      ["installation-ueberwachung", "Überwachung"],
      ["installation-probleme", "Häufige Probleme"],
    ],
  },
  {
    label: "Projekt",
    items: [
      ["roadmap", "Roadmap"],
      ["releases", "Releases"],
      ["mitwirken", "Mitwirken"],
      ["regeln-skripte", "Regeln, die ein Skript prüft"],
      ["agentic-engineering", "Agentic Engineering"],
    ],
  },
  {
    label: "Entwicklung",
    items: [
      ["entwicklung", "Umgebung und Regeln"],
      {
        label: "Architektur",
        collapsed: true,
        items: [
          ["architektur", "Überblick"],
          ["architektur-datenmodell", "Datenmodell"],
          ["architektur-anmeldung", "Anmeldung und SSO-Modus"],
        ],
      },
    ],
  },
];

export const titles = titlesOf(nav, Object.keys(LANGUAGES));
