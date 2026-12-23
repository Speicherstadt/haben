import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ContactInput } from "./contact-input.ts";

/* Zahlungsziel als Vorgabe am Kontakt (#2585): speichern, leeren und gegen das eigene Skonto prüfen. Alle Daten sind erfunden. */

const kunde: ContactInput = {
  kundennummer: "",
  name: "Zimmerei Beispiel",
  strasse: "Hauptstraße 1",
  plz: "72072",
  ort: "Tübingen",
  land: "DE",
  ustId: "",
  iban: "",
  leitwegId: "",
  defaultFormat: null,
};

describe.skipIf(!testDatabaseUrl)("Zahlungsziel am Kontakt (Postgres, #2585)", () => {
  let sql: Awaited<ReturnType<typeof setupTestDb>>;
  let contacts: typeof import("./contacts.ts");
  beforeAll(async () => {
    sql = await setupTestDb();
    contacts = await import("./contacts.ts");
  });
  afterAll(() => sql.end());

  it("wird gespeichert, bleibt ohne Angabe stehen und lässt sich leeren; 0 ist ein eigenes Ziel", async () => {
    const { createContact, updateContact } = contacts;
    expect(await createContact("test", kunde)).toMatchObject({ paymentTermDays: null });
    const neu = await createContact("test", { ...kunde, paymentTermDays: 30 });
    expect(neu).toMatchObject({ paymentTermDays: 30 });
    expect(await updateContact("test", neu.id, { ...kunde, name: "Zimmerei Beispiel GmbH" })).toMatchObject({ paymentTermDays: 30 });
    expect(await updateContact("test", neu.id, { ...kunde, paymentTermDays: 0 })).toMatchObject({ paymentTermDays: 0 });
    expect(await updateContact("test", neu.id, { ...kunde, paymentTermDays: null })).toMatchObject({ paymentTermDays: null });
  });

  it("behält drei Stufen innerhalb des eigenen Ziels", async () => {
    const skonto = [
      { days: 14, percent: 300 },
      { days: 30, percent: 200 },
      { days: 45, percent: 100 },
    ];
    expect(await contacts.createContact("test", { ...kunde, paymentTermDays: 60, skonto })).toMatchObject({ paymentTermDays: 60, skonto });
  });

  it("lehnt eine Stufe über dem eigenen Ziel ab und nennt sie, auch wenn nur eins von beiden geändert wird", async () => {
    const { createContact, updateContact } = contacts;
    const meldung = "Die Skontofrist von 30 Tagen ist länger als das Zahlungsziel von 20 Tagen.";
    const skonto = [{ days: 30, percent: 200 }];
    await expect(createContact("test", { ...kunde, paymentTermDays: 20, skonto })).rejects.toThrow(meldung);

    const nurSkonto = await createContact("test", { ...kunde, skonto });
    await expect(updateContact("test", nurSkonto.id, { ...kunde, paymentTermDays: 20 })).rejects.toThrow(meldung);
    const nurZiel = await createContact("test", { ...kunde, paymentTermDays: 20 });
    await expect(updateContact("test", nurZiel.id, { ...kunde, skonto })).rejects.toThrow(meldung);
    expect(await sql`select skonto, payment_term_days from contacts where id in (${nurSkonto.id}, ${nurZiel.id}) order by payment_term_days`).toEqual([
      { skonto: null, payment_term_days: 20 },
      { skonto, payment_term_days: null },
    ]);

    // Beides zusammen geändert zählt der neue Stand, nicht der gespeicherte
    expect(await updateContact("test", nurSkonto.id, { ...kunde, paymentTermDays: 20, skonto: [] })).toMatchObject({ paymentTermDays: 20, skonto: [] });
    expect(await updateContact("test", nurZiel.id, { ...kunde, paymentTermDays: null, skonto })).toMatchObject({ paymentTermDays: null, skonto });
  });

  it("die Ablehnung nennt das Feld, damit die Seite „Weitere Angaben“ aufklappt", async () => {
    await expect(contacts.createContact("test", { ...kunde, paymentTermDays: 0, skonto: [{ days: 7, percent: 200 }] })).rejects.toMatchObject({
      felder: ["skonto"],
    });
  });

  it("verhindert bei parallelem Speichern von Zahlungsziel und längerem Skonto einen ungültigen Stand", async () => {
    const { createContact, updateContact } = contacts;
    const eintrag = await createContact("test", kunde);
    const [a, b] = await Promise.allSettled([
      updateContact("test", eintrag.id, { ...kunde, paymentTermDays: 10 }),
      updateContact("test", eintrag.id, { ...kunde, skonto: [{ days: 20, percent: 200 }] }),
    ]);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    const [row] = await sql`select payment_term_days, skonto from contacts where id = ${eintrag.id}`;
    expect(row?.payment_term_days === 10 && Array.isArray(row?.skonto) && row.skonto.length > 0).toBe(false);
  });
});

it("nimmt ganze Tage von 0 bis 120, sonst nichts (#2585)", async () => {
  const { contactSchema } = await import("./contact-input.ts");
  const ok = (paymentTermDays: unknown) => contactSchema.safeParse({ ...kunde, paymentTermDays }).success;
  expect([0, 30, 120, null, undefined].map(ok)).toEqual([true, true, true, true, true]);
  expect([-1, 121, 14.5, "30"].map(ok)).toEqual([false, false, false, false]);
});
