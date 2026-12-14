/**
 * Breite der Scrollleiste der Seite, bevor ein Blatt die Seite sperrt (styles.css: `html:has(…)` nimmt die Leiste weg,
 * `--page-scrollbar` hält ihre Breite als Rand). Steht schon eine Sperre, ist die Leiste weg und die gemerkte Breite gilt
 * weiter: für die Auswahl im Blatt einer Position, und für ein Blatt, während die Vorschau noch hinausfährt.
 */
export function scrollleisteMerken(): void {
  const html = document.documentElement;
  if (getComputedStyle(html).overflowY === "hidden") return;
  html.style.setProperty("--page-scrollbar", `${window.innerWidth - html.clientWidth}px`);
}
