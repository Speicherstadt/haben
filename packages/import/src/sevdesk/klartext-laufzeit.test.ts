import { describe, expect, it } from "vitest";
import { mapSevEmail } from "./emails.ts";
import { sevPlainText } from "./vorlagen.ts";

const N = 40_000;
/** Ergebnis und ob die Umwandlung nur mit der Länge des Textes wächst; mit N² dauert sie viele Sekunden */
function zuegig(umwandeln: () => string): string {
  const start = performance.now();
  const text = umwandeln();
  expect(performance.now() - start).toBeLessThan(300);
  return text;
}
const email = (text: string) => mapSevEmail({ id: "1", text }, null).text;

describe("Klartext aus sevDesk", () => {
  it.each([
    ["Leerzeichen ohne Zeilenende", `a${" ".repeat(N)}b`, `a${" ".repeat(N)}b`],
    ["<br ohne Ende", `<br${" ".repeat(N)}x`, `<br${" ".repeat(N)}x`],
    ["< mit Leerraum", `<${" ".repeat(N)}x`, `<${" ".repeat(N)}x`],
    ["Tags ohne Ende", "<p ".repeat(N), "<p ".repeat(N).trim()],
    ["Tags ohne Ende hinter einem Tag", `<b>a</b>${"<p ".repeat(N)}`, `a${"<p ".repeat(N)}`.trim()],
  ])("bleibt bei langen Texten schnell: %s", (_name, eingabe, ergebnis) => {
    expect(zuegig(() => sevPlainText(eingabe)) === ergebnis).toBe(true);
  });

  it("löst Auszeichnungen und Leerraum am Zeilenende auf", () => {
    expect(sevPlainText("a \t\r\nb<br  />c< BR >d< / div >e\n\n\n\nf  \n")).toBe("a\nb\nc\nde\n\nf");
    expect(sevPlainText('<p class="x">a</p ><span\nid=1>b</span> <pre>c')).toBe("a\nb <pre>c");
    expect(sevPlainText("1 < 2 > 0 <br")).toBe("1 < 2 > 0 <br");
  });

  it.each([
    ["Kommentare ohne Ende", `a${"<!--".repeat(N)}`],
    ["style ohne Ende", `a${"<style>".repeat(N)}-->`],
    ["Tags ohne Ende", "<a ".repeat(N)],
    ["> nur in Anführungszeichen", '<a =">"'.repeat(N)],
  ])("bleibt bei langen E-Mails schnell: %s", (_name, eingabe) => {
    zuegig(() => email(eingabe));
  });

  it("lässt Kommentare, style und script samt Inhalt weg", () => {
    expect(email("a<!-- <style> -->b<style>p{}</style >c<SCRIPT>1</script>d<!-- offen")).toBe("abcd<!-- offen");
    expect(email("a<style>b<!-- c -->d")).toBe("abd");
    expect(email('<a title="x>y" href=z>Link</a><!---->!')).toBe("Link!");
  });
});
