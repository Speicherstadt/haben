// Ob sich ein Zeichen in ein PDF/A setzen lässt (characterInPdf in typst-compiler.ts): Hausschrift und Rückgriff wie in den Vorlagen
#let d = json(bytes(sys.inputs.data))
#set text(font: "IBM Plex Sans")
#d.character
