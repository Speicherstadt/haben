import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Eigene Datei: Der Ersatz für die fälligen Zahlungen gilt für das ganze Modul
vi.mock("../bank/index.ts", async (orig) => ({ ...(await orig<object>()), faelligeZahlungen: () => Promise.reject(new Error("kaputt")) }));

describe.skipIf(!testDatabaseUrl)("Fristen-Mail, wenn die fälligen Zahlungen nicht zu lesen sind (Postgres, #4377)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("schickt die Fristen trotzdem", async () => {
    const mail = await import("../mail/mail.ts");
    const { runDueFristenMails } = await import("./index.ts");
    const sent: { text: string }[] = [];
    mail.setMailTransportForTests(
      () =>
        ({
          sendMail: async (m: { text: string }) => {
            sent.push(m);
            return {};
          },
        }) as never,
    );
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, versteuerung, kontenrahmen, erste_voranmeldung)
      values (1, 'Max Mustermann', 'Musterstraße 1', '93047', 'Regensburg', 'a@example.com', '198/113/10010', 'BY', 'DE89370400440532013000',
        'COBADEFFXXX', 'ist', 'SKR03', '2026-08')`;
    await mail.saveMailSettings("t", {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "haben@example.com",
      reminderTo: "max@example.com",
      remindersEnabled: true,
      reminderDays: [7, 1],
    } as never);
    await runDueFristenMails("2026-09-09", new Date("2026-09-09T07:00:00Z"));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Alle Fristen");
  });
});
