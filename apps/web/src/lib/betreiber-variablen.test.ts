import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("hält die zugesagten Farben und Rundungen in der Installationsanleitung und styles.css gleich", () => {
  const doku = readFileSync(new URL("../../../../docs/installation-instanzen.md", import.meta.url), "utf8");
  const tabelle = doku.split("| Einsatz | Zusammengehörige Variablen |")[1]!.split("\n\n")[0]!;
  const zugesagt = Array.from(tabelle.matchAll(/`(--[\w-]+)`/g), (m) => m[1]!);
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const farben =
    /^--(ink|muted|ground|surface|line(?:-soft|-strong)?$|hover|control-border|nav-control-border|accent|link|brand|nav-ink|warn|info|danger|ausgelesen|fund)(-|$)/;
  const variablen = Array.from(css.matchAll(/(--[\w-]+)\s*:/g), (m) => m[1]!).filter(
    (name) => farben.test(name) || name === "--nav" || name === "--nav-active" || name.endsWith("-radius"),
  );
  expect(zugesagt.sort()).toEqual([...new Set(variablen)].sort());
});
