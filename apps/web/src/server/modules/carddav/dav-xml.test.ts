import { laufzeitVerhaeltnis } from "@haben/core/laufzeit-vergleich";
import { describe, expect, it } from "vitest";
import { DavXmlFehler, leseXml, multistatus } from "./dav-xml.ts";

describe("XML von WebDAV", () => {
  it("liest Elemente mit Präfix und Standard-Namensraum", () => {
    const wurzel = leseXml(`<?xml version="1.0" encoding="UTF-8"?>
      <A:propfind xmlns:A="DAV:" xmlns="urn:ietf:params:xml:ns:carddav"><!-- Kommentar --><A:prop><A:getetag/><address-data /></A:prop></A:propfind>`);
    expect(wurzel).toMatchObject({ ns: "DAV:", name: "propfind" });
    expect(wurzel?.children[0]?.children.map((e) => `${e.ns} ${e.name}`)).toEqual(["DAV: getetag", "urn:ietf:params:xml:ns:carddav address-data"]);
  });

  it.each([
    ["einfachen Anführungszeichen", "<a xmlns='DAV:'/>"],
    ["Leerraum und Zeilenumbrüchen", '<a\r\n\t b = "1"\n xmlns\t=\n"DAV:"\n/>'],
    ["Attributen davor, die „>“ oder „xmlns=“ enthalten", `<a b="/>" c=' xmlns="x"' xmlns="DAV:"/>`],
    ["Kommentar und CDATA davor, die wie ein Tag aussehen", '<!-- <a xmlns="x"> --><a xmlns="DAV:"><![CDATA[<a xmlns="x">]]></a>'],
    ["Entität im Namensraum", '<a xmlns="D&#65;V&#58;"/>'],
    ["Zeilenumbrüchen und Umlauten davor", '<?xml version="1.0"?>\r\n<!-- Ä😀 -->\r\n<a xmlns="DAV:"/>'],
  ])("liest einen Namensraum mit %s", (_, body) => {
    expect(leseXml(body)).toMatchObject({ ns: "DAV:", name: "a" });
  });

  it("nimmt für jedes Element den Namensraum, der ihm am nächsten steht", () => {
    const wurzel = leseXml('<p:a xmlns:p="1" xmlns="2"><p:b xmlns:p="3"><p:c/><d/></p:b><p:e/><f xmlns=""/></p:a>');
    const namen = (e: NonNullable<typeof wurzel>): string[] => [`${e.name}=${e.ns}`, ...e.children.flatMap(namen)];
    expect(namen(wurzel!)).toEqual(["a=1", "b=3", "c=3", "d=2", "e=1", "f="]);
  });

  it("löst Entitäten und CDATA im Text auf", () => {
    const wurzel = leseXml('<d:href xmlns:d="DAV:">/a&amp;b&#x2F;<![CDATA[<c>]]></d:href>');
    expect(wurzel?.text).toBe("/a&b/<c>");
  });

  it("gibt auch Namensräumen wie „constructor“ ein eigenes Präfix, damit die Antwort gültiges XML bleibt", () => {
    const antwort = multistatus([{ href: "/", gefunden: [], fehlend: ["{constructor}a", "{toString}b"] }]);
    expect(antwort).toContain('xmlns:x0="constructor"');
    expect(() => leseXml(antwort)).not.toThrow();
  });

  it("gibt null bei leerem Body", () => {
    expect(leseXml("  \n")).toBeNull();
  });

  it.each([
    ["eine DTD", '<!DOCTYPE x [<!ENTITY a "b">]><x/>'],
    ["ein falsches Ende", "<a><b></a></b>"],
    ["ein offenes Element", "<a><b/>"],
    ["einen unbekannten Präfix", "<x:a/>"],
    ["eine unbekannte Entität", "<a>&foo;</a>"],
    ["eine unbekannte Entität mit Unterstrich", "<a>&_foo;</a>"],
    ["einen leeren Namensraum am Präfix", '<p:a xmlns:p=""/>'],
    ["zwei Wurzeln", "<a/><b/>"],
  ])("lehnt %s ab", (_, body) => {
    expect(() => leseXml(body)).toThrow(DavXmlFehler);
  });

  it("löst Zeichenreferenzen auch mit führenden Nullen auf", () => {
    expect(leseXml("<a>&#x00000041;&#00000066;</a>")?.text).toBe("AB");
  });

  // Ein Token reicht für eine Anfrage; ein Leser mit quadratischer Laufzeit hielte damit den ganzen Server an
  it.each([
    ["lauter „<“", "<".repeat(200_000)],
    ["ein Tag ohne Ende", `<a${" ".repeat(200_000)}x`],
    ["ein Attribut ohne „=“", `<a ${"b".repeat(200_000)}>`],
    ["lauter offene Kommentare", "<!--".repeat(50_000)],
    ["lauter offene CDATA", "<a><![CDATA[".repeat(20_000)],
  ])("liest %s in linearer Zeit", (_, body) => {
    const start = performance.now();
    expect(() => leseXml(body)).toThrow(DavXmlFehler);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("kopiert bei vielen Namensräumen und vielen Kindern mit xmlns nicht quadratisch", () => {
    const wurzelNs = Array.from({ length: 5_000 }, (_, i) => `xmlns:n${i}="x"`).join(" ");
    const kinder = `<b xmlns:k="y"/>`.repeat(5_000);
    const start = performance.now();
    expect(leseXml(`<a ${wurzelNs}>${kinder}</a>`)?.children).toHaveLength(5_000);
    expect(performance.now() - start).toBeLessThan(500);
  });

  const zaehlt = (anzahl: number, attribut: (i: number) => string) => Array.from({ length: anzahl }, (_, i) => ` ${attribut(i)}`).join("");

  it.each([
    ["langen Elementnamen", "x".repeat(500_000), "<c/>".repeat(20_000), "x"],
    ["vielen Attributen", `x${zaehlt(5000, (i) => `a${i}="1"`)}`, "b<c/>".repeat(10_000), "x"],
    ["vielen Namensräumen", `x${zaehlt(5000, (i) => `xmlns:a${i}="n"`)}`, "b<c/>".repeat(10_000), "x"],
  ])("liest eine Anfrage mit %s nicht viel langsamer und mit demselben Inhalt", (_, start, inhalt, gewoehnlich) => {
    const anfrage = (tag: string) => `<D:a xmlns:D="DAV:"><${tag}>${inhalt}</${tag.split(" ")[0]}><D:href>/b</D:href></D:a>`;
    const [erstes, href] = leseXml(anfrage(start))!.children;
    expect(erstes!.children).toEqual(leseXml(anfrage(gewoehnlich))!.children[0]!.children);
    expect(href).toEqual({ ns: "DAV:", name: "href", children: [], text: "/b" });
    expect(laufzeitVerhaeltnis(leseXml, anfrage(start), anfrage(gewoehnlich))).toBeLessThan(10);
  });

  it.each([
    ["mit einem Namen, den der Parser umbenennt", '<toString xmlns="urn:b"/>', "urn:b"],
    ["hinter einem einzelnen Gleichheitszeichen", '<b = xmlns="urn:b"/>', "urn:b"],
    ["mit Zeilenumbruch im Wert", '<b xmlns="urn:\r\nb"/>', "urn:\nb"],
  ])("liest den Namensraum an einem Element %s", (_, element, ns) => {
    expect(leseXml(`<a xmlns="urn:a">${element}</a>`)!.children[0]!.ns).toBe(ns);
  });

  it("lehnt zu tief verschachtelte Elemente in linearer Zeit ab", () => {
    const tiefe = 25_000;
    const start = performance.now();
    expect(() => leseXml(`${"<a>".repeat(tiefe)}${"</a>".repeat(tiefe)}`)).toThrow(DavXmlFehler);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("schreibt Multistatus mit 200 und 404 je Eigenschaft und maskiert Werte", () => {
    const xml = multistatus(
      [
        {
          href: "/api/carddav/kontakte/a.vcf",
          gefunden: [{ name: "{DAV:}getetag", inhalt: "&quot;abc&quot;" }],
          fehlend: ["{http://example.com/ns}eigen", "{}leer"],
        },
        { href: "/api/carddav/kontakte/b&c.vcf", gefunden: [], fehlend: [], status: "404 Not Found" },
      ],
      "https://haben.app/ns/sync/x",
    );
    expect(xml).toContain('xmlns:x0="http://example.com/ns"');
    expect(xml).toContain("<D:propstat><D:prop><D:getetag>&quot;abc&quot;</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>");
    expect(xml).toContain('<D:propstat><D:prop><x0:eigen/><leer xmlns=""/></D:prop><D:status>HTTP/1.1 404 Not Found</D:status></D:propstat>');
    expect(xml).toContain("<D:href>/api/carddav/kontakte/b&amp;c.vcf</D:href><D:status>HTTP/1.1 404 Not Found</D:status>");
    expect(xml).toContain("<D:sync-token>https://haben.app/ns/sync/x</D:sync-token>");
    expect(leseXml(xml)).toMatchObject({ ns: "DAV:", name: "multistatus" });
  });
});
