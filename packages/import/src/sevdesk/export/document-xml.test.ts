import { laufzeitVerhaeltnis, UNGEWOEHNLICHES_XML } from "@haben/core/laufzeit-vergleich";
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { parseDocumentXml } from "./document-xml.ts";

/* Aufbau wie in test-fixtures/sevdesk; Werte erfunden */
const datei = (zusatz = "") =>
  `<archive xmlns="http://xml.datev.de/bedi/tps/document/v06.0" version="6.0" generatingSystem="sevDesk"><content><document guid="g1" type="1" processID="1"><extension xsi:type="File" name="a.pdf"/>${zusatz}</document></content></archive>`;
const lesen = (xml: string) => parseDocumentXml(strToU8(xml), "DATEV_Rechnungseingang.zip");

describe("ungewöhnlich aufgebaute document.xml", () => {
  it.each(UNGEWOEHNLICHES_XML)("liest sie mit %s nicht viel langsamer und mit denselben Belegen", (_, ungewoehnlich, gewoehnlich) => {
    expect(lesen(datei(ungewoehnlich))).toMatchObject({ ok: true, hints: [], documents: [{ guid: "g1", direction: "eingang", fileName: "a.pdf" }] });
    expect(laufzeitVerhaeltnis(lesen, datei(ungewoehnlich), datei(gewoehnlich))).toBeLessThan(10);
  });
});
