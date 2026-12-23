import { XMLParser } from "fast-xml-parser";

/** Helfer zum Lesen der Antworten von ERiC und Server mit fast-xml-parser; Attribute liefert nur der Parser in postfach.ts, mit Präfix @ */

export type Node = Record<string, unknown>;

// htmlEntities löst auch Zeichenverweise wie &#220; auf; jPath: false, weil der Parser sonst für jeden Knoten den ganzen Pfad als Text baut
const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, htmlEntities: true, jPath: false });

/** Elemente ohne Attribute und Namensraum-Präfix, mehrere gleichen Namens als Array; {} ohne Text oder bei fehlerhaftem XML */
export function xmlLesen(xml: string): Node {
  if (!xml.trim()) return {};
  try {
    return parser.parse(xml) as Node;
  } catch {
    return {};
  }
}

export const asNodes = (value: unknown): Node[] =>
  (Array.isArray(value) ? value : value === undefined ? [] : [value]).filter((v): v is Node => typeof v === "object" && v !== null);

/** Alle Elemente mit diesem Namen, egal wie tief; reine Textelemente als { "#text": … } */
export function findDeep(node: unknown, name: string, out: Node[] = []): Node[] {
  if (Array.isArray(node)) {
    for (const item of node) findDeep(item, name, out);
  } else if (typeof node === "object" && node !== null) {
    for (const [key, value] of Object.entries(node)) {
      if (key === name) out.push(...asNodes(value).concat(typeof value === "string" ? [{ "#text": value }] : []));
      else if (!key.startsWith("@")) findDeep(value, name, out);
    }
  }
  return out;
}

export const text = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (typeof value === "object" && value !== null && "#text" in value) return String((value as Node)["#text"]).trim();
  return "";
};

export const int = (value: unknown): number => {
  const n = Number.parseInt(text(value), 10);
  return Number.isFinite(n) ? n : 0;
};
