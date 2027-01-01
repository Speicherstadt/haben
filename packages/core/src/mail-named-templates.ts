import type { Belegart } from "./belegart.ts";
import { MAIL_TEMPLATE_KINDS, type MailLanguage, type MailTemplate, type MailTemplateKind, type MailTemplates, resolveMailTemplate } from "./mail-templates.ts";

/**
 * Weitere Vorlage mit eigenem Namen (#2501), etwa je Leistung mit eigenen Hinweisen. Sie gilt für ihre Art und, wenn sie
 * zur allgemeinen Vorlage gehört, auch für deren Arten (eine Vorlage zu „Rechnung“ auch für Abschlagsrechnungen). Leerer
 * Betreff oder Text: der der Vorgabe (resolveMailTemplate).
 */
export interface MailNamedTemplate {
  id: string;
  name: string;
  kind: MailTemplateKind;
  language: MailLanguage;
  subject: string;
  body: string;
}

/** Vorlage zur Wahl im Versandformular; id null ist die Vorgabe */
export interface MailTemplateChoice extends MailTemplate {
  id: string | null;
  name: string;
}

export const MAIL_DEFAULT_CHOICE_NAME = "Standard";

/** Höchstzahl benannter Vorlagen; eine Liste für die Auswahl, kein Textarchiv */
export const MAX_NAMED_MAIL_TEMPLATES = 50;

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("de") === b.trim().toLocaleLowerCase("de");

/**
 * Fehler am Namen einer benannten Vorlage, null wenn er passt. Je Gruppe (Rechnungen, Angebote, Nachfassen, Auftragsbestätigungen,
 * Mahnungen, Übersicht, Ratenzahlungen) und Sprache gibt es jeden Namen einmal, denn beim Versand einer Abschlagsrechnung stehen auch
 * die Vorlagen zu „Rechnung“ zur Wahl; und keine heißt wie die Vorgabe.
 */
export function namedMailTemplateProblem(template: MailNamedTemplate, all: readonly MailNamedTemplate[]): string | null {
  const name = template.name.trim();
  if (!name) return "Gib der Vorlage einen Namen.";
  if (name.length > 60) return "Name der Vorlage: höchstens 60 Zeichen.";
  if (sameName(name, MAIL_DEFAULT_CHOICE_NAME)) return `„${MAIL_DEFAULT_CHOICE_NAME}“ heißt schon die Vorgabe; wähle einen anderen Namen.`;
  const group = MAIL_TEMPLATE_KINDS[template.kind].group;
  const taken = all.some(
    (other) =>
      other.id !== template.id && other.language === template.language && MAIL_TEMPLATE_KINDS[other.kind].group === group && sameName(other.name, name),
  );
  return taken ? `Eine Vorlage „${name}“ gibt es für diese Belege schon.` : null;
}

/** Die Vorgabe und die benannten Vorlagen für Art und Sprache des Belegs, nach Name; `marke` wie bei resolveMailTemplate */
export function mailTemplateChoices(
  templates: MailTemplates | null | undefined,
  named: readonly MailNamedTemplate[] | null | undefined,
  kind: MailTemplateKind,
  language: MailLanguage,
  marke?: MailTemplates | null,
  art?: Belegart,
): MailTemplateChoice[] {
  const entry = MAIL_TEMPLATE_KINDS[kind];
  const lang: MailLanguage = (entry.languages as readonly MailLanguage[]).includes(language) ? language : "de";
  const standard = resolveMailTemplate(templates, kind, lang, marke, art);
  const kinds: MailTemplateKind[] = entry.general ? [kind, entry.general] : [kind];
  const own = (named ?? [])
    .filter((t) => t.language === lang && kinds.includes(t.kind))
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((t) => ({ id: t.id, name: t.name, subject: t.subject.trim() || standard.subject, body: t.body.trim() || standard.body }));
  return [{ id: null, name: MAIL_DEFAULT_CHOICE_NAME, ...standard }, ...own];
}
