// docs/ als Website, unter DOKU_URL oder https://haben.app/; das meiste kommt aus @speicherstadt/docs
// (Speicherstadt/bausteine). .github/workflows/docs.yml veröffentlicht.
import { docsConfig } from "@speicherstadt/docs";
import { defineConfig } from "astro/config";
import { version } from "../package.json";
import { footer } from "./src/footer.ts";
import { movedAnchors } from "./src/moved-anchors.ts";
import { nav } from "./src/nav.ts";
import { DESCRIPTION, DOCKER_HUB, LANGUAGES, REPO, SITE, structuredData } from "./src/site.ts";
import { symbols } from "./src/symbols.ts";

export default defineConfig(
  docsConfig({
    site: SITE,
    title: "Haben",
    description: DESCRIPTION,
    languages: LANGUAGES,
    // Grün wie die Badges und das Zeichen, auch am Hauptknopf; als Text auf Weiß 6,0:1, auf dem dunklen Grund 6,4:1
    accent: { light: "#1f6f5c", dark: "#3fa284", button: true },
    version,
    repo: REPO,
    nav,
    movedAnchors,
    footer,
    symbols,
    // Wie bisher: Umlaute bleiben, #umsatzsteuer-voranmeldung-prüfen wie auf GitHub
    anchors: "unicode",
    files: ["*.png", "assets/**"],
    pictures: "*.png",
    shortLinks: true,
    llms: {
      intro:
        "Haben ist eine Open-Source-Buchhaltung zum Selbsthosten. Die Doku ist auf Deutsch. Jede Seite gibt es auch als Markdown: dieselbe Adresse mit .md statt .html.",
    },
    previewImage: "social-preview.png",
    structuredData,
    starlight: {
      logo: { src: "../docs/assets/icon.svg" },
      favicon: "/assets/favicon.png",
      // Im Kopf steht nur das Repository, die übrigen in der Fußleiste
      social: [
        { icon: "github", label: "Quellcode auf GitHub", href: REPO },
        { icon: "seti:docker", label: "Image auf Docker Hub", href: DOCKER_HUB },
        { icon: "discord", label: "Fragen und Austausch auf Discord", href: "https://discord.gg/CT2GQytSYH" },
      ],
      head: [
        { tag: "meta", attrs: { property: "og:image:width", content: "1280" } },
        { tag: "meta", attrs: { property: "og:image:height", content: "640" } },
        { tag: "meta", attrs: { property: "og:image:alt", content: "Haben: Open-Source-Buchhaltung, selbst gehostet" } },
      ],
      // Shiki kennt Caddyfiles nicht; die Blöcke sehen mit der Grammatik von nginx am ähnlichsten aus
      expressiveCode: { shiki: { langAlias: { caddy: "nginx" } } },
      customCss: ["./src/styles/startseite.css"],
    },
  }),
);
