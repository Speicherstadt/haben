import { i18nLoader } from "@astrojs/starlight/loaders";
import { i18nSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";
import { docsLoader, pageSchema } from "@speicherstadt/docs/content";
import { titles } from "./nav.ts";

export const collections = {
  // Starlight nennt den ersten Eintrag des Inhaltsverzeichnisses „Überblick“, so heißen hier auch Abschnitte
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
  docs: defineCollection({ loader: docsLoader({ titles, pattern: ["*.md", "adr/*.md"] }), schema: pageSchema }),
};
