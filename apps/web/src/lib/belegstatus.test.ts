import { FB_PARTLY_CANCELED, MOCO_WRITTEN_OFF } from "@haben/import";
import { describe, expect, it } from "vitest";
import { externalInvoiceSchema } from "../server/modules/datenimport/external-schema.ts";
import { belegStatus, zahlungsStatus } from "./belegstatus.ts";

describe("belegStatus", () => {
  it.each([
    // Lexware Office (voucherStatus)
    ["draft", "Entwurf"],
    ["open", "Offen"],
    ["overdue", "Überfällig"],
    ["paid", "Bezahlt"],
    ["paidoff", "Bezahlt"],
    ["voided", "Storniert"],
    ["transferred", "Überweisung beauftragt"],
    ["sepadebit", "Einzug per Lastschrift"],
    ["unchecked", "Ungeprüft"],
    ["blank", "Noch nicht erfasst"],
    // FastBill, MOCO, Papierkram
    ["unpaid", "Offen"],
    ["issued", "Erstellt"],
    ["created", "Erstellt"],
    ["sent", "Versendet"],
    ["partially_paid", "Teilweise bezahlt"],
    ["unknown", "Unbekannt"],
    [MOCO_WRITTEN_OFF, "Ausgebucht"],
    [FB_PARTLY_CANCELED, "Teilstorniert"],
    // BuchhaltungsButler, WISO
    ["archiviert", "Archiviert"],
  ])("übersetzt %s", (status, deutsch) => {
    expect(belegStatus(status)).toBe(deutsch);
  });

  it("zeigt einen unbekannten Wert unverändert, auch einen Namen aus Object.prototype", () => {
    expect(belegStatus("999")).toBe("999");
    expect(belegStatus("In Prüfung")).toBe("In Prüfung");
    expect(belegStatus("constructor")).toBe("constructor");
  });

  it("zeigt ohne Status einen Strich", () => {
    expect(belegStatus("")).toBe("–");
  });
});

it("übersetzt jeden Status, den der JSON-Import zulässt", () => {
  for (const status of externalInvoiceSchema.shape.status.options) expect(belegStatus(status)).not.toBe(status);
});

describe("zahlungsStatus", () => {
  // Alle Werte, die die Importe in payment.status schreiben
  it.each(["balanced", "cancelled", "openRevenue", "openExpense", "open", "partlyPaid", "paid", "unknown"])("übersetzt %s", (status) => {
    expect(zahlungsStatus(status)).not.toBe(status);
  });
});
