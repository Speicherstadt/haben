/**
 * Text in die Zwischenablage. navigator.clipboard gibt es nur in einem sicheren Kontext (HTTPS oder localhost); eine
 * Instanz im Heimnetz über http://<IP> hat es nicht. Dann der ältere Weg über ein markiertes Textfeld; geht auch der
 * nicht, false, und die Seite sagt, wie man von Hand kopiert.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // weiter mit dem älteren Weg
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
