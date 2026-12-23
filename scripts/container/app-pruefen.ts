/**
 * Prüft die laufende App im Image per HTTP: statische Datei, Belegupload mit Seitenbild und Suchtext, PDF einer
 * festgeschriebenen Rechnung und Prüfung von PDF-Briefpapier. So läuft jeder Kindprozess der App einmal außer ERiC.
 * Nur in der Wegwerf-Installation aus rollen-start.sh, dort nacheinander gegen beide Arten des Servers (HABEN_AOT).
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout as warten } from "node:timers/promises";
import { textPdf } from "../../apps/web/src/server/modules/belege/test-text-pdf.ts";

const sql = new Bun.SQL(process.env.DATABASE_URL!);
const lauf = randomBytes(4).toString("hex");
const token = `hb_${randomBytes(32).toString("base64url")}`;
const TEXT = "Rechnung 4711 mit nicht eingebetteter Standardschrift Helvetica";
const HOST = "http://127.0.0.1:3000";
const OUTPUT = "/app/apps/web/.output";
const holen = (pfad: string, init?: RequestInit) => fetch(`${HOST}${pfad}`, { ...init, signal: AbortSignal.timeout(30_000) });
const api = (pfad: string, init?: RequestInit) => holen(`/api/${pfad}`, init);

/** Richtet beim ersten Aufruf das Konto ein, danach meldet es sich an. Das Passwort gilt nur in der Wegwerf-Installation */
async function anmelden() {
  const konto = { name: "PDF-Test", email: "pdf@example.org", password: "rollentest-nur-wegwerf-installation" };
  const [vorhanden] = await sql`select id from "user" where email = ${konto.email}`;
  const anmeldung = await api(`auth/${vorhanden ? "sign-in" : "sign-up"}/email`, {
    method: "POST",
    headers: { origin: process.env.BETTER_AUTH_URL!, "content-type": "application/json", "x-haben-setup-code": process.env.HABEN_SETUP_CODE ?? "" },
    body: JSON.stringify(konto),
  });
  assert.equal(anmeldung.status, 200, "Anmeldung");
  const cookie = anmeldung.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  assert.ok(cookie, "Sitzung fehlt");
  const { user } = (await anmeldung.json()) as { user: { id: string } };
  await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, kontenrahmen, kleinunternehmer, mcp_enabled)
    values (1, 'PDF-Test', 'Musterstraße 1', '93047', 'Regensburg', 'pdf@example.org', '198/113/10010', 'BY', 'DE89370400440532013000', 'SKR03', true, true)
    on conflict (id) do nothing`;
  await sql`insert into mcp_tokens (name, created_by, responsible_id, token_hash, prefix, scopes, finalize_source, expires_at)
    values (${`PDF-Test ${lauf}`}, ${user.id}, ${user.id}, ${createHash("sha256").update(token).digest("hex")}, 'hb_test',
      '{belege:anlegen,kontakte:schreiben,rechnungen:entwuerfe,rechnungen:festschreiben}', 'container', now() + interval '10 minutes')`;
  return cookie;
}

/** `status` ist 201, wenn dabei etwas Neues entsteht */
async function senden(pfad: string, status: number, body: BodyInit, art?: string) {
  const headers = { authorization: `Bearer ${token}`, ...(art ? { "content-type": art } : {}) };
  const response = await api(`v1/${pfad}`, { method: "POST", headers, body });
  assert.equal(response.status, status, `${pfad}: ${response.ok ? "" : await response.text()}`);
  return ((await response.json()) as { id: string }).id;
}
const sendenJson = (pfad: string, status: number, daten: unknown) => senden(pfad, status, JSON.stringify(daten), "application/json");

function hochladen(bytes: Uint8Array) {
  const body = new FormData();
  body.append("datei", new File([new Uint8Array(bytes)], "probe.pdf", { type: "application/pdf" }));
  return senden("belege", 201, body);
}

async function bild(id: string, nr: number, cookie: string) {
  const response = await api(`belegseite/${id}/${nr}?breite=600`, { headers: { cookie } });
  assert.equal(response.status, 200, "Seitenbild");
  assert.match(response.headers.get("content-type") ?? "", /^image\/(png|jpeg)$/);
  return Buffer.from(await response.arrayBuffer());
}

async function statischeDatei() {
  const response = await holen("/favicon.svg", { headers: { "accept-encoding": "identity" } });
  assert.equal(response.status, 200, "Statische Datei");
  assert.match(response.headers.get("content-type") ?? "", /^image\/svg\+xml/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(`${OUTPUT}/public/favicon.svg`));
}

async function belege(cookie: string) {
  // Die laufende Kennung macht die Dateien je Aufruf verschieden, sonst gäbe es sie beim zweiten schon
  const defekt = await hochladen(Buffer.from(`%PDF-1.4\nkaputt ${lauf}`));
  assert.equal((await api(`belegseite/${defekt}/1`, { headers: { cookie } })).status, 404);
  const text = `${TEXT} ${lauf}`;
  const id = await hochladen(textPdf([text, ""]));
  const seite = await bild(id, 1, cookie);
  const leer = await bild(id, 2, cookie);
  assert.ok(seite.length > leer.length, "Helvetica fehlt im Seitenbild");
  // Der Upload startet die Auslesung für die Suche im Hintergrund.
  const ende = AbortSignal.timeout(30_000);
  while (true) {
    ende.throwIfAborted();
    const [row] = await sql`select text from file_texts where document_id = ${id}`;
    if (row) {
      assert.equal(row.text, text);
      break;
    }
    await warten(200);
  }
}

async function rechnung() {
  const heute = new Date().toISOString().slice(0, 10);
  const contactId = await sendenJson("kontakte", 201, { name: "Erika Käuferin", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg" });
  const id = await sendenJson("rechnungen", 201, {
    contactId,
    issueDate: heute,
    serviceFrom: heute,
    paymentMethod: "bereits_bezahlt",
    paidVia: "bar",
    paidOn: heute,
    format: "zugferd",
    taxTreatment: "kleinunternehmer",
    lines: [{ description: "Prüfung des Images", quantity: 1000, unit: "Stk.", unitPrice: 1_990, taxRate: 0 }],
    externalSource: "container",
    externalId: lauf,
  });
  await sendenJson(`rechnungen/${id}/festschreiben`, 200, {});
  const response = await api(`v1/rechnungen/${id}/pdf`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200, "Rechnungs-PDF");
  const pdf = Buffer.from(await response.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.includes("factur-x.xml"), "E-Rechnung fehlt im PDF");
}

/** Für die Prüfung gibt es keine Adresse unter /api, nur die Serverfunktion der Einstellungen; ihre Kennung steht im Bundle */
async function briefpapier(cookie: string) {
  const bundle = readdirSync(`${OUTPUT}/server/_ssr`)
    .filter((datei) => /^logo-.*\.mjs$/.test(datei))
    .map((datei) => readFileSync(`${OUTPUT}/server/_ssr/${datei}`, "utf8"))
    .join("\n");
  const kennung = bundle.match(/id: "(\w+)",\s*name: "inspectBackground"/)?.[1];
  assert.ok(kennung, "Serverfunktion inspectBackground nicht gefunden");
  // Eingabe in der Schreibweise von seroval, wie sie der Browser schickt: { data: { base64 } }
  const base64 = Buffer.from(textPdf(["Briefkopf"])).toString("base64");
  const objekt = (nr: number, name: string, wert: unknown) => ({ t: 10, i: nr, p: { k: [name], v: [wert] }, o: 0 });
  const response = await holen(`/_serverFn/${kennung}`, {
    method: "POST",
    headers: { cookie, origin: process.env.BETTER_AUTH_URL!, "content-type": "application/json", "x-tsr-serverfn": "true" },
    body: JSON.stringify({ t: objekt(0, "data", objekt(1, "base64", { t: 1, s: base64 })), f: 63, m: [] }),
  });
  const antwort = await response.text();
  assert.equal(response.status, 200, `Briefpapier: ${antwort}`);
  assert.ok(antwort.includes("fallbackReasons"), `Briefpapier: ${antwort}`);
}

try {
  const cookie = await anmelden();
  await statischeDatei();
  await belege(cookie);
  await rechnung();
  await briefpapier(cookie);
  assert.equal((await api("health")).status, 200);
  console.log("Statische Datei, PDF-Upload, Seitenbild mit Helvetica, Suchtext, Rechnungs-PDF und Briefpapier geprüft");
} finally {
  await sql.close();
}
