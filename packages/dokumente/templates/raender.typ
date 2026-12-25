// Satzspiegel der Belege: 25 mm links und 20 mm rechts (DIN 5008 Form B). Neben dem Briefpapier gelten eigene Ränder
// (#665, look.marginLeft und look.marginRight in mm); der Inhalt wird schmaler, das Anschriftfeld bleibt bei 25 mm und
// damit im Fenster des Umschlags.
#let satzspiegel(look) = {
  let links = look.at("marginLeft", default: 25)
  let rechts = look.at("marginRight", default: 20)
  let breite = 210 - links - rechts
  // Infoblock rechts neben der Anschrift, ab 125 mm und mindestens 65 mm breit; ein breiterer Rand rechts schiebt ihn nach links
  let info-links = calc.min(125, 210 - rechts - 65)
  (
    eigen: "marginLeft" in look or "marginRight" in look,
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
    ueberstand: laenge => if "marginLeft" in look or "marginRight" in look { 0mm } else { laenge },
  )
}
