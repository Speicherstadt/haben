import { TESTZUGANG } from "./zugang.ts";

/*
 * `bun run dev:lasttest [Adresse]`: misst die großen Seiten der laufenden App mit dem Bestand aus `bun run dev:daten --last`
 * (docs/entwicklung.md, Lasttest). Jede Seite zweimal, gezählt wird der schnellere Aufruf; eine nach der anderen, weil
 * eine langsame Seite die übrigen aufhält.
 */

const adresse = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");

/** Der Vormonat als `JJJJ-MM`: Dort liegen Zahlungen und die nächste Voranmeldung */
const heute = new Date();
const vormonat = new Date(Date.UTC(heute.getUTCFullYear(), heute.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
const [jahr, monat] = vormonat.split("-").map(Number);

const SEITEN = [
  "/",
  "/rechnungen",
  "/belege?status=alle",
  "/bank",
  `/buchungen?jahr=${jahr}&monat=${monat}`,
  "/konten",
  "/umsatzsteuer",
  `/umsatzsteuer/${vormonat}`,
  "/auswertungen",
  "/kontakte",
];

async function anmelden(): Promise<string> {
  const antwort = await fetch(`${adresse}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: adresse },
    body: JSON.stringify({ email: TESTZUGANG.email, password: TESTZUGANG.password }),
  });
  if (!antwort.ok) throw new Error(`Anmelden an ${adresse} ging nicht (${antwort.status}). Läuft die App mit den Testdaten?`);
  return antwort.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function messen(seite: string, cookie: string) {
  const start = performance.now();
  const antwort = await fetch(adresse + seite, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(60_000) });
  const { byteLength } = await antwort.arrayBuffer();
  if (antwort.status !== 200) throw new Error(`${seite} antwortet mit ${antwort.status}`);
  return { ms: performance.now() - start, kb: byteLength / 1024 };
}

const cookie = await anmelden();
for (const seite of SEITEN) {
  const erster = await messen(seite, cookie);
  const zweiter = await messen(seite, cookie);
  const zeit = Math.round(Math.min(erster.ms, zweiter.ms));
  console.log(`${seite.padEnd(34)}${String(zeit).padStart(7)} ms${String(Math.round(zweiter.kb)).padStart(8)} KB`);
}
