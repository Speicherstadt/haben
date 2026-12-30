import { type OutgoingTaxDetails, TAX_TREATMENTS } from "@haben/core";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SelectGroup, SelectOption } from "./Select.tsx";

// Die Liste steht erst nach dem Öffnen im Dokument; hier zählt, was sie bekommt
const listen: { name?: string; groups?: SelectGroup[]; options?: SelectOption[] }[] = [];
vi.mock("./Select.tsx", () => ({
  Select: (props: (typeof listen)[number] & { "aria-invalid"?: boolean }) => {
    listen.push(props);
    return createElement("button", { type: "button", name: props.name, "aria-invalid": props["aria-invalid"] });
  },
}));

import { EMPTY_DETAILS, OutgoingTaxFields } from "./OutgoingTaxFields.tsx";

const GRUND = "Trag zuerst die Teilnahme ein";
const WIEN = { land: "AT", plz: "1010", ustId: null };
const offen = { gesperrt: null, fehler: null, verzicht: false, leistungstag: "2026-09-20" };
const ort = (country: string): OutgoingTaxDetails => ({ ...EMPTY_DETAILS, foreignPlace: { country, noForeignVat: false } });

function felder(props: Partial<ComponentProps<typeof OutgoingTaxFields>>) {
  listen.length = 0;
  const html = renderToStaticMarkup(
    createElement(OutgoingTaxFields, {
      treatment: "regulaer",
      details: null,
      exemptionReason: "",
      kleinunternehmer: false,
      onTreatmentChange: () => {},
      onDetailsChange: () => {},
      onReasonChange: () => {},
      ...props,
    }),
  );
  const liste = (name: string) => listen.find((l) => l.name === name);
  const oss = liste("taxTreatment")!.groups!.flatMap((g) => g.options.filter((o) => o.value.startsWith("oss_")));
  const feld = (name: string) => html.match(new RegExp(`<button[^>]*name="${name}"[^>]*>`))?.[0];
  return { html, oss, laender: liste("verbrauchsland")?.options, feld };
}

describe("One-Stop-Shop in den Steuerfeldern (#3657)", () => {
  it("steht bei einem Kunden im EU-Ausland gesperrt mit Grund in der Liste, sonst gar nicht", () => {
    const gesperrt = { ...offen, gesperrt: GRUND, fehler: GRUND };
    const { oss, html } = felder({ oss: gesperrt, kunde: WIEN });
    expect(oss.map((o) => [o.label, o.disabledReason])).toEqual([
      [TAX_TREATMENTS.oss_lieferung.label, GRUND],
      [TAX_TREATMENTS.oss_leistung.label, GRUND],
    ]);
    // Solange er nicht gewählt ist, ist das kein Fehler
    expect(html).not.toContain(GRUND);
    for (const kunde of [null, { ...WIEN, land: "DE" }, { ...WIEN, land: "CH" }, { ...WIEN, ustId: "ATU12345675" }]) {
      expect(felder({ oss: gesperrt, kunde }).oss).toEqual([]);
    }
    expect(felder({ kunde: WIEN }).oss).toEqual([]);
  });

  it("steht wählbar ohne Grund da", () => {
    expect(felder({ oss: offen }).oss.map((o) => o.disabledReason)).toEqual([undefined, undefined]);
  });

  it("zeigt eine gewählte Behandlung, die nicht mehr passt, schon geschlossen als Fehler", () => {
    const { html, feld } = felder({ treatment: "oss_lieferung", details: ort("AT"), oss: { ...offen, gesperrt: GRUND, fehler: GRUND } });
    expect(feld("taxTreatment")).toContain('aria-invalid="true"');
    expect(html).toContain(GRUND);
    expect(felder({ treatment: "oss_lieferung", details: ort("AT"), oss: { ...offen, gesperrt: GRUND } }).html).not.toContain(GRUND);
  });

  it("nennt das Land des Verbrauchs mit Namen und dem Normalsatz", () => {
    const { html, laender, feld } = felder({ treatment: "oss_lieferung", details: ort("SK"), oss: offen });
    expect(laender).toHaveLength(26);
    expect(laender).toContainEqual({ value: "AT", label: "Österreich" });
    expect(html.replace(/\s/g, " ")).toContain("Normalsatz 23 %, einen ermäßigten wählst du je Position.");
    expect(feld("verbrauchsland")).not.toContain("aria-invalid");
  });

  it.each([
    ["", "bitte das Land angeben"],
    ["DE", "sonst unter „Umsatzsteuer“ eine andere Behandlung wählen"],
  ])("meldet „%s“ am Land des Verbrauchs", (land, meldung) => {
    const { html, laender, feld } = felder({ treatment: "oss_lieferung", details: land ? ort(land) : null, oss: offen });
    expect(feld("verbrauchsland")).toContain('aria-invalid="true"');
    expect(html).toContain(meldung);
    expect(laender?.[0]?.value).toBe(land);
  });

  it("verlangt im Sondergebiet keine Bestätigung, die es im One-Stop-Shop nicht gibt", () => {
    const { html } = felder({ treatment: "oss_lieferung", details: ort("ES"), oss: offen });
    expect(html).toContain("PLZ am Ort des Verbrauchs (optional)");
    expect(html).not.toMatch(/Leistungsort|erneut bestätigen/);
  });

  it("nennt nach einem Verzicht bei Digitalem und Versand nicht mehr die deutsche Steuer", () => {
    const details: OutgoingTaxDetails = { ...EMPTY_DETAILS, euConsumer: { isPrivateCustomer: true, supplyKind: "electronic_or_distance" } };
    const { html } = felder({ details, euLand: "AT", kunde: WIEN, oss: { ...offen, verzicht: true } });
    expect(html).toContain("Du hast auf die Schwelle verzichtet: Es gilt die Umsatzsteuer im Land des Kunden.");
    expect(html).not.toContain("deutsche Umsatzsteuer, darüber");
  });
});
