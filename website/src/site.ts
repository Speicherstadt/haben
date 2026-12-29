/** Was mehrere Dateien der Website brauchen: Adresse, Repository, Sprache, Angaben für Suchmaschinen. */

/**
 * Adresse der Website, ohne / am Ende. Haben AT baut dieselbe Doku unter eigener Adresse: Repo-Variable `DOKU_URL`
 * (.github/workflows/docs.yml), mit / am Ende, auch mit Unterpfad.
 */
export const SITE = (process.env.DOKU_URL || "https://haben.app/").replace(/\/$/, "");
export const REPO = "https://github.com/Speicherstadt/haben";
export const DOCKER_HUB = "https://hub.docker.com/r/tristanteu/haben";
export const DESCRIPTION =
  "Haben, die Open-Source-Buchhaltung für Freiberufler, Selbstständige, Kleinunternehmer, GmbH und UG, selbst gehostet: E-Rechnung (ZUGFeRD, XRechnung), Bankabgleich, EÜR oder Bilanz mit E-Bilanz, Umsatzsteuer-Voranmeldung und Jahreserklärungen per ELSTER. Alternative zu Lexware Office und sevDesk.";
export const LANGUAGES = { de: "Deutsch" };

const home = `${SITE}/`;

/** Suchmaschinen erkennen Haben als kostenlose Geschäftsanwendung und die Seite als ihre Website (schema.org) */
export const structuredData = {
  de: {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${home}#website`, name: "Haben", url: home, inLanguage: "de", description: DESCRIPTION },
      {
        "@type": "SoftwareApplication",
        "@id": `${home}#software`,
        name: "Haben",
        url: home,
        description: DESCRIPTION,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Buchhaltung",
        operatingSystem: "Linux, Docker, Podman",
        inLanguage: "de",
        isAccessibleForFree: true,
        license: "https://www.gnu.org/licenses/agpl-3.0.html",
        image: `${home}social-preview.png`,
        screenshot: `${home}screenshot-uebersicht.png`,
        downloadUrl: DOCKER_HUB,
        installUrl: `${home}installation.html`,
        softwareHelp: `${home}ueberblick.html`,
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        featureList: [
          "E-Rechnung (ZUGFeRD, XRechnung)",
          "Belege und Eingangsrechnungen",
          "Bankabgleich",
          "EÜR oder Bilanz mit E-Bilanz",
          "Umsatzsteuer-Voranmeldung per ELSTER",
          "Jahreserklärungen per ELSTER",
          "Lohnabrechnung",
          "Umzug aus Lexware Office und sevDesk",
        ],
        sameAs: [REPO],
      },
    ],
  },
};
