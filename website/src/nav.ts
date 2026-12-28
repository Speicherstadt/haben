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
          ["rechnungen-positionen", "Positionen und Kaution"],
          ["rechnungen-gliederung", "Gliedern und Rabatte"],
          ["rechnungen-angaben", "Referenz und Lieferanschrift"],
          ["rechnungen-entwurf", "Entwurf und Vorschau"],
          ["rechnungen-festschreiben", "Festschreiben"],
          ["rechnungen-versenden", "Versenden und Anhänge"],
          ["rechnungen-liste", "Liste und Status"],
          ["rechnungen-korrigieren", "Stornieren und korrigieren"],
          ["rechnungen-wiederkehrend", "Wiederkehrende Rechnungen"],
        ],
      },
      {
        label: "Bezahlt werden",
        collapsed: true,
        items: [
          ["rechnungen-zahlung", "Fälligkeit und Skonto"],
          ["rechnungen-zahlungswege", "Konto, GiroCode, Link"],
          ["rechnungen-lastschrift", "Lastschrift"],
          ["rechnungen-raten", "Offene Posten und Raten"],
          ["rechnungen-mahnen", "Mahnen"],
          ["rechnungen-ausbuchen", "Ausbuchen"],
          ["rechnungen-verrechnen", "Verrechnen"],
        ],
      },
      {
        label: "Angebote und Lieferung",
        collapsed: true,
        items: [
          ["angebote", "Angebot schreiben"],
          ["angebote-positionen", "Varianten und Zahlungsplan"],
          ["angebote-versenden", "Festschreiben und senden"],
          ["angebote-abrechnen", "Abrechnen"],
          ["auftragsbestaetigungen", "Auftragsbestätigungen"],
          ["lieferscheine", "Lieferscheine"],
        ],
      },
      {
        label: "Kontakte",
        collapsed: true,
        items: [
          ["kontakte", "Überblick"],
          ["kontakte-felder", "Alle Felder"],
          ["kontakte-ansprechpartner", "Personen und Anschriften"],
          ["kontakte-bankdaten", "Bankdaten und Mandate"],
          ["kontakte-notizen", "Notizen und Unterlagen"],
          ["kontakte-ust-idnr", "USt-IdNr. bestätigen"],
          ["kontakte-rechnungen", "Rechnungen am Kontakt"],
          ["adressbuch", "Adressbuch am Handy"],
        ],
      },
      {
        label: "Zeit, Artikel und Vorlagen",
        collapsed: true,
        items: [
          ["leistungen", "Zeiteinträge"],
          ["leistungen-abrechnen", "Zeit abrechnen"],
          ["rechnungen-artikel", "Artikel und Einheiten"],
          ["rechnungen-texte", "Textbausteine"],
          ["rechnungen-platzhalter", "Platzhalter"],
          ["belegvorlagen", "Eigene Belegvorlagen"],
        ],
      },
      {
        label: "Sonderfälle und Umsatzsteuer",
        collapsed: true,
        items: [
          ["rechnungen-umsatzsteuer", "Behandlung wählen"],
          ["rechnungen-steuerbehandlungen", "Behandlungen im Einzelnen"],
          ["rechnungen-kleinunternehmer", "Kleinunternehmer"],
          ["rechnungen-eu-privatkunden", "Privatkunden in der EU"],
          ["rechnungen-steuerhinweise", "§ 35a und Grundstück"],
          ["rechnungen-buchungen", "Buchungen"],
          ["rechnungen-abschlaege", "Abschläge und Vorauszahlung"],
          ["rechnungen-ausland", "Fremdwährung und Englisch"],
          ["rechnungen-gutschrift", "Gutschrift an Lieferanten"],
          ["rechnungen-fremdsystem", "Aus anderen Programmen"],
          ["rechnungen-fremdsystem-kunden", "Sammelkontakt und Gutschrift"],
          ["rechnungen-fremdsystem-storno", "Fremdes Storno übernehmen"],
          ["rechnungen-freigeben", "Entwürfe freigeben"],
          ["rechnungen-grenzen", "Grenzen"],
        ],
      },
    ],
  },
  {
    label: "Belege",
    items: [
      ["belege", "Überblick"],
      {
        label: "Erfassen",
        collapsed: true,
        items: [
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
          ["belege-abrechnung", "Abrechnungen"],
          ["belege-bewirtung", "Bewirtung"],
          ["belege-weiterberechnen", "Weiterberechnen"],
        ],
      },
    ],
  },
  {
    label: "Ausgaben",
    items: [
      {
        label: "Pauschalen",
        collapsed: true,
        items: [
          ["pauschalen", "Überblick"],
          ["pauschalen-homeoffice", "Homeoffice"],
          ["pauschalen-arbeitszimmer", "Arbeitszimmer"],
          ["pauschalen-arbeitszimmer-belege", "Belege daneben"],
          ["pauschalen-fahrten", "Fahrten"],
          ["pauschalen-wege", "Wege zur Betriebsstätte"],
          ["pauschalen-verpflegung", "Verpflegung"],
          ["pauschalen-ausland", "Ausland"],
        ],
      },
      {
        label: "Arbeitszimmer-Aufstellung",
        collapsed: true,
        items: [
          ["pauschalen-aufstellung", "Jahresaufstellung"],
          ["pauschalen-aufstellung-zahlen", "Zahlen, Spalten"],
          ["pauschalen-aufstellung-belege", "Belegverzeichnis"],
          ["pauschalen-aufstellung-bezeichnung", "Bezeichnungen"],
        ],
      },
      ["fahrtenbuch", "Fahrtenbuch"],
      {
        label: "Kassenbuch",
        collapsed: true,
        items: [
          ["kasse", "Überblick"],
          ["kasse-rechnung", "Rechnung bar bezahlt"],
          ["kasse-bareinnahme", "Ohne Rechnung"],
          ["kasse-belege", "Belege"],
          ["kasse-zaehlen", "Kasse zählen"],
          ["kasse-auswertungen", "Auswertungen"],
        ],
      },
      {
        label: "Anlagen und AfA",
        collapsed: true,
        items: [
          ["anlagen", "Überblick"],
          ["anlagen-abschreibung", "Abschreibung"],
          ["anlagen-gwg", "GWG, Sammelposten"],
          ["anlagen-degressiv", "Degressiv und Elektro"],
          ["anlagen-iab", "IAB und Sonder-AfA"],
          ["anlagen-buchen", "AfA buchen"],
        ],
      },
      {
        label: "Zugang und Fahrzeuge",
        collapsed: true,
        items: [
          ["anlagen-beleg", "Kauf per Beleg"],
          ["anlagen-uebernehmen", "Übernehmen"],
          ["anlagen-abgang", "Abgang"],
          ["anlagen-firmenwagen", "Firmenwagen"],
          ["anlagen-leasing", "Leasing und Miete"],
          ["anlagen-fahrrad", "Fahrrad privat"],
        ],
      },
    ],
  },
  {
    label: "Bank",
    items: [
      {
        label: "Überblick",
        collapsed: true,
        items: [
          ["bank", "Bankimport und Abgleich"],
          ["bank-konten", "Konten und Status"],
          ["bank-umsatzliste", "Umsatzliste"],
        ],
      },
      {
        label: "Umsätze holen",
        collapsed: true,
        items: [
          ["bank-verbinden", "Bank verbinden"],
          ["bank-abruf", "Abruf und Konflikte"],
          ["bank-import", "Datei importieren"],
          ["bank-spaltenzuordnung", "Andere Banken"],
          ["bank-vorzeichen", "Richtung und Vorzeichen"],
          ["bank-von-hand", "Umsätze von Hand"],
          ["bank-dubletten", "Dubletten und Salden"],
          ["bank-kontoauszuege", "Kontoauszüge als Datei"],
        ],
      },
      {
        label: "Konten einrichten",
        collapsed: true,
        items: [
          ["bank-konto-einstellungen", "Zweck und Sachkonto"],
          ["bank-kreditkarte", "Kreditkarte"],
          ["bank-privatkonto", "Privates Konto"],
          ["bank-konto-entfernen", "Ausschließen und stilllegen"],
        ],
      },
      {
        label: "Zuordnen",
        collapsed: true,
        items: [
          ["bank-zuordnen", "Zuordnen und aufteilen"],
          ["bank-skonto", "Skonto und Restbeträge"],
          ["bank-vorschlaege", "Vorschläge"],
          ["bank-vorschlaege-ohne-rechnung", "Ohne Rechnung"],
          ["bank-automatik", "Automatisch zuordnen"],
          ["bank-dauerbelege", "Dauerbelege und Abos"],
          ["bank-lastschriften", "Lastschriften"],
          ["bank-aufheben", "Aufheben und verrechnen"],
        ],
      },
      {
        label: "Direkt buchen",
        collapsed: true,
        items: [
          ["bank-direkt-buchen", "Buchungsarten"],
          ["bank-kategorie", "Auf eine Kategorie"],
          ["bank-ueberzahlung", "Überzahlung und Aufladung"],
          ["bank-steuern-darlehen", "Steuerzahlungen"],
          ["bank-darlehen", "Darlehen"],
        ],
      },
      {
        label: "Zahlungsdienstleister",
        collapsed: true,
        items: [
          ["bank-zahlungsdienstleister", "Alle Anbieter"],
          ["bank-paypal", "PayPal"],
          ["bank-stripe", "Stripe"],
          ["bank-shopify", "Shopify Payments"],
          ["bank-ebay", "eBay"],
          ["bank-ebay-kontoloeschungen", "eBay-Kontolöschungen"],
          ["bank-etsy", "Etsy"],
          ["bank-amazon", "Amazon"],
          ["bank-app-stores", "Google Play und App Store"],
        ],
      },
      {
        label: "Abrechnen und verbinden",
        collapsed: true,
        items: [
          ["bank-gebuehren", "Zahlungen und Gebühren"],
          ["bank-auszahlungen", "Auszahlungen und Saldo"],
          ["bank-verbindungen-api", "Verbindungen über die API"],
          ["bank-dienstleister-privat", "Privat genutztes Konto"],
        ],
      },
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
      {
        label: "Jahreserklärungen",
        collapsed: true,
        items: [
          ["jahreserklaerung", "Überblick"],
          ["jahreserklaerung-umsatzsteuer", "Umsatzsteuer"],
          ["jahreserklaerung-euer", "Anlage EÜR"],
          ["jahreserklaerung-betriebe", "Mehrere Betriebe"],
          ["jahreserklaerung-gewerbesteuer", "Gewerbesteuer"],
          ["jahreserklaerung-einkommensteuer", "Einkommensteuer"],
          ["jahreserklaerung-gmbh", "GmbH und UG"],
          ["jahreserklaerung-vermerken", "Vermerken"],
        ],
      },
      {
        label: "Abgabe an ELSTER",
        collapsed: true,
        items: [
          ["elster-abgabe", "Überblick"],
          ["elster-direkt", "Direkt aus Haben"],
          ["elster-mein-elster", "Über Mein ELSTER"],
          ["elster-vermerken", "Abgabe vermerken"],
          ["elster-fehler", "Wenn etwas schiefgeht"],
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
      {
        label: "Auswertungen und EÜR",
        collapsed: true,
        items: [
          ["auswertungen", "Überblick"],
          ["auswertungen-euer", "EÜR"],
          ["auswertungen-jahreswechsel", "Jahreswechsel"],
          ["auswertungen-korrektur", "Korrektur, Skonto"],
          ["auswertungen-uebernahme", "Übernommenes Journal"],
          ["auswertungen-gesamtumsatz", "Gesamtumsatz"],
        ],
      },
      {
        label: "Posten und Kunden",
        collapsed: true,
        items: [
          ["auswertungen-offene-posten", "Offene Posten"],
          ["auswertungen-kunden", "Kunden"],
          ["auswertungen-vertraege", "Verträge"],
        ],
      },
      {
        label: "Export und Jahresarchiv",
        collapsed: true,
        items: [
          ["exporte", "Überblick"],
          ["exporte-datev", "DATEV-Export"],
          ["exporte-datev-aufbau", "Aufbau des Stapels"],
          ["exporte-datev-kostenstellen", "Kostenstellen"],
          ["exporte-personenkonten", "Personenkonten"],
          ["exporte-jahresarchiv", "Jahresarchiv laden"],
          ["exporte-inhalt", "Dokumente, Kasse"],
          ["exporte-inhalt-buchungen", "Buchungen, Bank"],
          ["exporte-aufbewahrung", "Aufbewahren, prüfen"],
        ],
      },
      {
        label: "BWA und Planung",
        collapsed: true,
        items: [
          ["bwa", "Überblick"],
          ["bwa-hinweise", "Kennzahlen, Hinweise"],
          ["bwa-zeilen", "Zeilen, Export"],
          ["bwa-abschreibungen", "Abschreibungen"],
          ["bwa-planung", "Planung"],
          ["bwa-bilanz", "Bilanzierende"],
        ],
      },
      {
        label: "Liquiditätsvorschau",
        collapsed: true,
        items: [
          ["liquiditaet", "Überblick"],
          ["liquiditaet-posten", "Posten"],
          ["liquiditaet-planposten", "Planposten"],
          ["liquiditaet-planrest", "Rest des Plans"],
          ["liquiditaet-szenarien", "Szenarien"],
          ["liquiditaet-abschlaege", "Abschläge, Skonto"],
          ["liquiditaet-mindestbestand", "Mindestbestand"],
        ],
      },
      {
        label: "Steuern, Löhne, Rückblick",
        collapsed: true,
        items: [
          ["liquiditaet-steuern", "Steuern"],
          ["liquiditaet-nachzahlung", "Nachzahlungen"],
          ["liquiditaet-loehne", "Darlehen, Löhne"],
          ["liquiditaet-ruecklage", "Steuer-Rücklage"],
          ["liquiditaet-rueckblick", "Rückblick"],
          ["liquiditaet-grenzen", "Grenzen"],
        ],
      },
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
          ["gmbh-abschluss-eroeffnung", "Eröffnung"],
          ["gmbh-abschluss-bilanz", "Bilanz und GuV"],
          ["gmbh-abschluss-abschliessen", "Jahr abschließen"],
          ["gmbh-abschluss-protokoll", "Protokoll"],
        ],
      },
      {
        label: "GmbH: Steuern, Meldungen",
        collapsed: true,
        items: [
          ["gmbh-abschluss-steuern", "Steuern"],
          ["gmbh-abschluss-ausschuettung", "Ausschüttung"],
          ["gmbh-abschluss-ebilanz", "E-Bilanz"],
          ["gmbh-abschluss-hinterlegung", "Hinterlegung"],
        ],
      },
    ],
  },
  {
    label: "Buchhaltung und GoBD",
    items: [
      ["buchhaltung", "Buchungslogik"],
      {
        label: "Buchen",
        collapsed: true,
        items: [
          ["buchhaltung-buchungssaetze", "Buchungssätze"],
          ["buchhaltung-buchungssaetze-belege", "Sätze für Belege"],
          ["buchhaltung-buchungssaetze-bank", "Sätze für Bankumsätze"],
          ["buchhaltung-buchungssaetze-lohn", "Sätze für Lohn"],
          ["buchhaltung-buchungssaetze-umzug", "Sätze beim Umzug"],
          ["buchhaltung-buchungen", "Seite „Buchungen“"],
          ["buchhaltung-manuell", "Manuell buchen"],
          ["buchhaltung-versteuerung", "Ist und Soll"],
          ["buchhaltung-anzahlungen", "Anzahlungen"],
        ],
      },
      {
        label: "Konten",
        collapsed: true,
        items: [
          ["buchhaltung-konten", "Seite „Konten“"],
          ["buchhaltung-kontenrahmen", "Kontenrahmen"],
          ["buchhaltung-aufwandskonten", "Aufwandskonten"],
          ["buchhaltung-eigene-konten", "Eigene Konten"],
          ["buchhaltung-steuerschluessel", "Steuerschlüssel"],
        ],
      },
      {
        label: "Aufteilen",
        collapsed: true,
        items: [
          ["buchhaltung-kostenstellen", "Kostenstellen"],
          ["buchhaltung-kostenstellen-steuer", "Kostenstellen und Steuer"],
          ["buchhaltung-sphaeren", "Sphären"],
          ["buchhaltung-betriebe", "Mehrere Betriebe"],
          ["buchhaltung-betriebe-steuer", "Steuern je Betrieb"],
        ],
      },
      {
        label: "Unveränderbarkeit",
        collapsed: true,
        items: [
          ["buchhaltung-unveraenderbar", "Sperren"],
          ["buchhaltung-siegel", "Hash-Kette und Siegel"],
          ["buchhaltung-abgleich", "Abgleich"],
          ["verfahrensdokumentation", "Verfahrensdokumentation"],
        ],
      },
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
