// Ob sich ein Text in ein PDF/A setzen lässt (textInPdf in typst-compiler.ts): Schrift und Rückgriff wie in den Vorlagen
#let d = json(bytes(sys.inputs.data))
#set text(font: "IBM Plex Sans")
#d.text
