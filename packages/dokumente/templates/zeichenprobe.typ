// Prüft, ob sich ein Text in ein PDF/A setzen lässt (textInPdf in typst-compiler.ts). Die Familien aus fonts/ und die in
// Typst eingebauten, ohne Ersatz aus den Systemschriften: Die gibt es im Container nicht, auf dem Rechner schon.
#let d = json(bytes(sys.inputs.data))
#set text(
  font: (
    "IBM Plex Sans", "IBM Plex Serif", "Fira Sans", "Figtree", "Inter", "Libre Franklin", "Literata", "Lora", "Nunito Sans",
    "Source Sans 3", "Cormorant Garamond", "DejaVu Sans Mono", "New Computer Modern", "New Computer Modern Math", "Libertinus Serif",
  ),
  fallback: false,
)
#d.text
