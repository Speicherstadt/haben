// Satzspiegel der Belege: 25 mm links und 20 mm rechts (DIN 5008 Form B). Neben dem Briefpapier gelten eigene Ränder
// (#665, look.marginLeft und look.marginRight in mm); der Inhalt wird schmaler, das Anschriftfeld bleibt bei 25 mm und
// damit im Fenster des Umschlags.
#let satzspiegel(look) = {
  let links = look.at("marginLeft", default: 25)
  let rechts = look.at("marginRight", default: 20)
  let breite = 210 - links - rechts
  let eigen = "marginLeft" in look or "marginRight" in look
  // Infoblock rechts neben der Anschrift, ab 125 mm und mindestens 65 mm breit; ein breiterer Rand rechts schiebt ihn nach links
  let info-links = calc.min(125, 210 - rechts - 65)
  (
    eigen: eigen,
    links: links * 1mm,
    rechts: rechts * 1mm,
    breite: breite * 1mm,
    anschrift: (25 - links) * 1mm,
    info-links: info-links * 1mm,
    info-breite: (210 - rechts - info-links) * 1mm,
    // Käme er dem Anschriftfeld (bis 105 mm) näher als 5 mm, stehen alle Angaben zum Beleg darunter
    info-unten: info-links < 110,
    // Zu schmal für eine eigene Spalte „Art.-Nr.“ neben Menge und Beträgen: Die Nummer steht klein über der Beschreibung
    schmal: breite < 145,
    // Flächen und Gitter stehen um ihren Innenabstand über, damit ihr Text bündig mit dem übrigen steht. Neben eigenen Rändern
    // enden sie am Rand, und ihr Text rückt ein
    ueberstand: laenge => if eigen { 0mm } else { laenge },
  )
}

// Letzter Absatz und Gruß einer Mahnung: Neben eigenen Rändern reicht sie öfter auf die zweite Seite, der Gruß steht dort
// nicht allein. Ein langer Schluss bricht um wie sonst; zusammengehalten liefe er unten aus dem Blatt
#let schluss-zusammen(spiegel, schluss) = if not spiegel.eigen { schluss } else {
  context block(breakable: measure(schluss, width: spiegel.breite).height > 60mm, schluss)
}

// Empfänger im Anschriftfeld: Ab der siebten Zeile (Firma, Abteilung, Name, Zusatz, Straße, Ort, Land) wird die Schrift
// kleiner, mindestens 8 pt, damit der Block im Fenster bleibt (90 mm von oben) und nicht in den Betreff läuft
#let empfaenger-block(zeilen, hoehe: 24.4mm) = context {
  let satz(groesse) = { set text(size: groesse); set par(leading: 0.5em); zeilen.join(linebreak()) }
  let passt(groesse) = measure(block(width: 80mm, satz(groesse))).height <= hoehe
  let groessen = (text.size, 9.5pt, 9pt, 8.5pt, 8pt).filter(g => g <= text.size)
  let treffer = groessen.find(passt)
  satz(if treffer == none { 8pt } else { treffer })
}
