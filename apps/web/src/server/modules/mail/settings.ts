import {
  MAIL_LANGUAGES,
  MAIL_TEMPLATE_KEYS,
  MAIL_TEMPLATE_KINDS,
  MAX_NAMED_MAIL_TEMPLATES,
  namedMailTemplateProblem,
  type MailLanguage,
  type MailNamedTemplate,
  type MailTemplateKind,
  type MailTemplates,
} from "@haben/core";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { MailError } from "./errors.ts";
import { readCertificate } from "./graph/certificate.ts";

/** Bekannte Anbieter zum Vorbelegen; Gmail und GMX brauchen ein App-Passwort bzw. freigeschaltetes SMTP */
export const SMTP_PRESETS = {
  gmail: { label: "Gmail", host: "smtp.gmail.com", port: 465, secure: true },
  gmx: { label: "GMX", host: "mail.gmx.net", port: 465, secure: true },
  webde: { label: "web.de", host: "smtp.web.de", port: 587, secure: false },
  posteo: { label: "Posteo", host: "posteo.de", port: 465, secure: true },
  mailbox: { label: "mailbox.org", host: "smtp.mailbox.org", port: 465, secure: true },
} as const;

const email = (feld: string) => z.string().trim().email(`${feld} ist ungültig.`);
const serverName = (feld: string) =>
  z
    .string()
    .trim()
    .max(253)
    .regex(/^[A-Za-z0-9.-]*$/, `${feld} darf nur den Servernamen enthalten.`);
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Was beide Versandwege teilen: Absender, Erinnerungen, Vorlagen */
/** Vorlagen je Art und Sprache („abschlag:en“); leere werden nicht gespeichert, dann gilt die allgemeine bzw. der Standardtext */
const templatesSchema = z
  .record(
    z.string().refine((key) => MAIL_TEMPLATE_KEYS.includes(key), "Unbekannte Vorlage"),
    z.object({ subject: z.string().trim().max(300).default(""), body: z.string().trim().max(5000).default("") }),
  )
  .transform((templates): MailTemplates => Object.fromEntries(Object.entries(templates).filter(([, t]) => t.subject || t.body)));

const namedTemplateSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1, "Name fehlt.").max(60, "Name darf höchstens 60 Zeichen lang sein."),
    kind: z.enum(Object.keys(MAIL_TEMPLATE_KINDS) as [MailTemplateKind, ...MailTemplateKind[]]),
    language: z.enum(Object.keys(MAIL_LANGUAGES) as [MailLanguage, ...MailLanguage[]]),
    subject: z.string().trim().max(300).default(""),
    body: z.string().trim().max(5000).default(""),
  })
  .refine((t) => (MAIL_TEMPLATE_KINDS[t.kind].languages as readonly MailLanguage[]).includes(t.language), {
    message: "Sprache der Vorlage muss bei Mahnungen Deutsch sein.",
    path: ["language"],
  });

/** Benannte Vorlagen (#2501); Namen wie in der Karte geprüft (namedMailTemplateProblem in @haben/core) */
const namedTemplatesSchema = z
  .array(namedTemplateSchema)
  .max(MAX_NAMED_MAIL_TEMPLATES, `Höchstens ${MAX_NAMED_MAIL_TEMPLATES} benannte Vorlagen sind möglich.`)
  .superRefine((list, ctx) => {
    const problem = list.map((t) => namedMailTemplateProblem(t, list)).find(Boolean);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
    if (new Set(list.map((t) => t.id)).size !== list.length) ctx.addIssue({ code: "custom", message: "Doppelte Kennung einer Vorlage" });
  })
  .transform((list): MailNamedTemplate[] => list);

/** Die Karte „E-Mail-Vorlagen“ (#2501) speichert für sich, ohne den Zugang */
export const mailTemplatesSchema = z.object({ templates: templatesSchema, namedTemplates: namedTemplatesSchema });
export type MailTemplatesInput = z.input<typeof mailTemplatesSchema>;

const common = {
  fromAddress: email("Absender"),
  /** leer: der Firmenname */
  fromName: z.string().trim().max(200).default(""),
  /** Antwortadresse (Reply-To), genau eine; leer: keine, Antworten gehen an den Absender */
  replyTo: z
    .string()
    .trim()
    .max(320)
    .refine((value) => value === "" || z.email().safeParse(value).success, "Antworten an ist ungültig.")
    .default(""),
  reminderTo: email("Erinnerungen an"),
  remindersEnabled: z.boolean(),
  reminderDays: z.array(z.number().int().min(0).max(60)).max(5),
  /** Vorlagen je Art und Sprache; fehlt das Feld, bleiben die gespeicherten (die Vorlagen haben eine eigene Karte, #2501) */
  templates: z.optional(templatesSchema),
  /** Benannte Vorlagen (#2501); fehlt das Feld, bleiben die gespeicherten, etwa bei einer Übernahme aus einer älteren Datei */
  namedTemplates: z.optional(namedTemplatesSchema),
  pruefwertMail: z.boolean().default(true),
};

/** Absender, Erinnerungen und Vorlagen ohne Versandweg, für die Übernahme aus einer anderen Instanz */
export const mailCommonSchema = z.object(common);

const smtpSchema = z.object({
  transport: z.literal("smtp"),
  host: serverName("SMTP-Server").min(1, "SMTP-Server fehlt."),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().trim().min(1, "Benutzername fehlt.").max(320),
  /** leer: das gespeicherte Passwort behalten */
  password: z.string().max(500).optional(),
  /** Ordner im eigenen Postfach für gesendete Mails (#2326); leer: keine Ablage. Steuerzeichen und „"“ verträgt IMAP nicht im Namen */
  sentFolder: z
    .string()
    .trim()
    .max(200)
    .regex(/^[^\p{Cc}"\\]*$/u, "Ordnername darf keine Anführungszeichen, Backslashes oder Steuerzeichen enthalten.")
    .default(""),
  /** leer: aus dem SMTP-Server abgeleitet (imapHostFor in ablage.ts) */
  imapHost: serverName("IMAP-Server").default(""),
  ...common,
});

const graphSchema = z.object({
  transport: z.literal("graph"),
  /** Verzeichnis-ID (GUID) oder Domäne des Tenants, z. B. firma.onmicrosoft.com */
  graphTenantId: z
    .string()
    .trim()
    .refine((v) => guid.test(v) || /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(v), "Verzeichnis-ID fehlt oder ist ungültig."),
  graphClientId: z.string().trim().regex(guid, "Anwendungs-ID muss eine GUID sein."),
  graphAuth: z.enum(["secret", "certificate"]),
  /** Postfach, aus dem gesendet wird (UPN oder Objekt-ID), wenn es von der Absenderadresse abweicht */
  graphMailbox: z.string().trim().max(320).default(""),
  /** Client Secret; leer: das gespeicherte behalten */
  clientSecret: z.string().max(500).optional(),
  /** Zertifikat und privater Schlüssel (PEM); beide leer: die gespeicherten behalten */
  certificatePem: z.string().max(20_000).optional(),
  privateKeyPem: z.string().max(20_000).optional(),
  ...common,
});

/** Eingaben ohne `transport` gelten als SMTP, wie vor dem zweiten Versandweg */
export const mailSettingsSchema = z.preprocess(
  (value) => (value && typeof value === "object" && !("transport" in value) ? { ...value, transport: "smtp" } : value),
  z.discriminatedUnion("transport", [smtpSchema, graphSchema]),
);

export type MailSettingsInput = (Omit<z.input<typeof smtpSchema>, "transport"> & { transport?: "smtp" }) | z.input<typeof graphSchema>;

export async function loadMailSettings() {
  const [row] = await db.select().from(schema.mailSettings).where(eq(schema.mailSettings.id, 1));
  return row ?? null;
}

/** Was die Oberfläche sehen darf: alles außer dem Geheimnis; `hasSecret` sagt nur, dass eines gespeichert ist */
export async function mailSettingsSummary() {
  const row = await loadMailSettings();
  if (!row) return null;
  const { ciphertext, ...rest } = row;
  return { ...rest, hasSecret: ciphertext !== null, reminderDays: [...rest.reminderDays].sort((a, b) => b - a) };
}

const NO_SMTP = { host: null, port: null, secure: null, username: null, sentFolder: "", imapHost: "" } as const;
const NO_GRAPH = { graphTenantId: null, graphClientId: null, graphAuth: null, graphThumbprint: null, graphMailbox: null } as const;

/** Die Spalten des gewählten Versandwegs samt Geheimnis; ein leeres Geheimnis behält das gespeicherte, wenn es zum selben Weg gehört */
function credentials(data: z.output<typeof mailSettingsSchema>, existing: Awaited<ReturnType<typeof loadMailSettings>>) {
  if (data.transport === "smtp") {
    const keep = existing?.transport === "smtp" ? existing.ciphertext : null;
    if (!data.password && !keep) throw new MailError("Das Passwort fehlt.");
    return {
      ...NO_GRAPH,
      transport: "smtp" as const,
      host: data.host,
      port: data.port,
      secure: data.secure,
      username: data.username,
      sentFolder: data.sentFolder,
      imapHost: data.imapHost,
      ciphertext: data.password ? encrypt(new TextEncoder().encode(data.password)) : keep,
    };
  }
  const base = {
    ...NO_SMTP,
    transport: "graph" as const,
    graphTenantId: data.graphTenantId,
    graphClientId: data.graphClientId,
    graphAuth: data.graphAuth,
    graphMailbox: data.graphMailbox || null,
  };
  const kept = existing?.transport === "graph" && existing.graphAuth === data.graphAuth;
  if (data.graphAuth === "secret") {
    if (!data.clientSecret && !(kept && existing.ciphertext)) throw new MailError("Das Client Secret fehlt.");
    return {
      ...base,
      graphThumbprint: null,
      ciphertext: data.clientSecret ? encrypt(new TextEncoder().encode(data.clientSecret.trim())) : existing!.ciphertext,
    };
  }
  const { certificatePem, privateKeyPem } = data;
  if (!certificatePem?.trim() && !privateKeyPem?.trim()) {
    if (!(kept && existing.ciphertext && existing.graphThumbprint)) throw new MailError("Zertifikat und privater Schlüssel fehlen.");
    return { ...base, graphThumbprint: existing.graphThumbprint, ciphertext: existing.ciphertext };
  }
  if (!certificatePem?.trim() || !privateKeyPem?.trim()) throw new MailError("Zertifikat und privater Schlüssel gehören zusammen: Beide Dateien angeben.");
  const certificate = readCertificate(certificatePem, privateKeyPem);
  return { ...base, graphThumbprint: certificate.thumbprint, ciphertext: encrypt(new TextEncoder().encode(certificate.privateKeyPem)) };
}

export async function saveMailSettings(actor: string, input: MailSettingsInput): Promise<void> {
  const data = mailSettingsSchema.parse(input);
  const existing = await loadMailSettings();
  const values = {
    fromAddress: data.fromAddress,
    fromName: data.fromName,
    replyTo: data.replyTo,
    reminderTo: data.reminderTo,
    remindersEnabled: data.remindersEnabled,
    reminderDays: [...new Set(data.reminderDays)].sort((a, b) => b - a),
    ...(data.templates ? { templates: data.templates } : {}),
    ...(data.namedTemplates ? { namedTemplates: data.namedTemplates } : {}),
    pruefwertMail: data.pruefwertMail,
    ...credentials(data, existing),
    updatedAt: new Date(),
  };
  await withActor(actor, (tx) =>
    tx
      .insert(schema.mailSettings)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: schema.mailSettings.id, set: values }),
  );
}

/**
 * Absender, Erinnerungen und Vorlagen aus der Einstellungsdatei einer anderen Instanz (#488), ohne Zugang. Nur, wenn der
 * Versand hier schon eingerichtet ist; eine Zeile ohne Zugang gibt es nicht. Liefert, ob etwas übernommen wurde.
 */
export async function putMailTemplates(tx: Tx, input: z.input<typeof mailCommonSchema>): Promise<boolean> {
  const data = mailCommonSchema.parse(input);
  const m = schema.mailSettings;
  const [vorher] = await tx
    .select({ transport: m.transport, graphMailbox: m.graphMailbox, fromAddress: m.fromAddress })
    .from(m)
    .where(eq(m.id, 1))
    .for("update");
  if (!vorher) return false;
  // Graph ohne eigenes Postfach sendet aus dem Postfach der Absenderadresse (transport-graph.ts): Sie gehört dann zum Zugang
  const fromAddress = vorher.transport === "graph" && !vorher.graphMailbox ? vorher.fromAddress : data.fromAddress;
  await tx
    .update(m)
    .set({ ...data, fromAddress, reminderDays: [...new Set(data.reminderDays)].sort((a, b) => b - a), updatedAt: new Date() })
    .where(eq(m.id, 1));
  return true;
}

/** Vorlagen und benannte Vorlagen; nur bei eingerichtetem Zugang, denn ohne ihn gibt es keinen Versand */
export async function saveMailTemplates(actor: string, input: MailTemplatesInput): Promise<void> {
  const data = mailTemplatesSchema.parse(input);
  const updated = await withActor(actor, (tx) =>
    tx
      .update(schema.mailSettings)
      .set({ templates: data.templates, namedTemplates: data.namedTemplates, updatedAt: new Date() })
      .where(eq(schema.mailSettings.id, 1))
      .returning({ id: schema.mailSettings.id }),
  );
  if (updated.length === 0) throw new MailError("Richte zuerst den E-Mail-Zugang ein, dann lassen sich Vorlagen speichern.");
}

export async function deleteMailSettings(actor: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(schema.mailSettings).where(eq(schema.mailSettings.id, 1)));
}
