"""Tests: python -m unittest discover -s scripts/doku-llms"""

import tempfile
import unittest
from pathlib import Path

from haben_doku_llms import ERKLAERUNG, adresse_oder_vorgabe, llms_txt, markdown_schreiben, nav_lesen, ohne_front_matter, seite_lesen

URL = "https://haben.app/"


def html(titel, beschreibung, noindex=False):
    robots = '<meta name="robots" content="noindex">' if noindex else ""
    return (
        f'<head>{robots}<meta name="description" content="{beschreibung}">'
        '<meta property="og:site_name" content="Haben">'
        f'<meta property="og:title" content="Haben: {titel}"></head>'
    )


class SeiteLesen(unittest.TestCase):
    def test_titel_ohne_namen_der_website_und_beschreibung_entschluesselt(self):
        info = seite_lesen(html("E-Rechnung: ZUGFeRD", "PDF&#x2f;A-3 &amp; XML"))
        self.assertEqual(info, {"titel": "E-Rechnung: ZUGFeRD", "beschreibung": "PDF/A-3 & XML", "noindex": False})

    def test_noindex(self):
        self.assertTrue(seite_lesen(html("Alt", "", noindex=True))["noindex"])


class Adresse(unittest.TestCase):
    def test_ohne_doku_url_gilt_haben_app(self):
        self.assertEqual(adresse_oder_vorgabe(""), "https://haben.app/")
        self.assertEqual(adresse_oder_vorgabe("https://haben.at/"), "https://haben.at/")


class FrontMatter(unittest.TestCase):
    def test_entfernt_den_block_am_anfang(self):
        self.assertEqual(ohne_front_matter("---\ntitle: X\n---\n\n# X\n\n---\n"), "# X\n\n---\n")

    def test_ohne_front_matter_bleibt_der_text(self):
        self.assertEqual(ohne_front_matter("# X\n"), "# X\n")


class Navigation(unittest.TestCase):
    MKDOCS = (
        "site_name: Haben\n"
        "nav:\n"
        "  - Start: index.md\n"
        "  - Installation:\n"
        "      - Anleitung: installation.md\n"
        "      - Plattformen:\n"
        "          - Synology: synology.md\n"
        "      - Mehrere Instanzen: installation-instanzen.md\n"
        '  - "GbR: Kapitalkonten": gbr.md\n'
        "\n"
        "theme:\n"
        "  name: material\n"
    )

    def test_gruppen_und_reihenfolge(self):
        self.assertEqual(
            nav_lesen(self.MKDOCS),
            [
                ((), "index.md"),
                (("Installation",), "installation.md"),
                (("Installation", "Plattformen"), "synology.md"),
                (("Installation",), "installation-instanzen.md"),
                ((), "gbr.md"),
            ],
        )

    def test_ohne_einrueckung(self):
        self.assertEqual(nav_lesen("nav:\n- Bank:\n  - Abgleich: bank.md\ntheme:\n"), [(("Bank",), "bank.md")])

    def test_unbekannte_zeile_bricht_ab(self):
        with self.assertRaises(ValueError):
            nav_lesen("nav:\n  - index.md\n")


class Schreiben(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        wurzel = Path(self.tmp.name)
        self.docs, self.site = wurzel / "docs", wurzel / "site"
        for ordner in (self.docs / "adr", self.site / "adr"):
            ordner.mkdir(parents=True)
        seiten = {
            "index": ("Start", "Buchhaltung, selbst gehostet", False),
            "bank": ("Bankabgleich", "Umsätze abrufen", False),
            "adr/suche": ("Entscheidung: Suche", "PostgreSQL", False),
            "gehostet-agb": ("AGB", "Weitergeleitet", True),
        }
        for name, (titel, beschreibung, noindex) in seiten.items():
            (self.docs / f"{name}.md").write_text(f"---\ntitle: {titel}\n---\n\n# {titel}\n\n[Bank](bank.md#abruf)\n", encoding="utf-8")
            (self.site / f"{name}.html").write_text(html(titel, beschreibung, noindex), encoding="utf-8")
        # Quelle ohne gebaute Seite (exclude_docs, Hilfsdateien): keine Markdown-Fassung
        (self.docs / "notiz.md").write_text("# Notiz\n", encoding="utf-8")
        self.seiten = markdown_schreiben(self.docs, self.site, URL)

    def tearDown(self):
        self.tmp.cleanup()

    def test_markdown_neben_jeder_seite_ohne_noindex(self):
        self.assertEqual(sorted(self.seiten), ["adr/suche.md", "bank.md", "index.md"])
        self.assertFalse((self.site / "gehostet-agb.md").exists())
        self.assertFalse((self.site / "notiz.md").exists())

    def test_eigenes_front_matter_und_quelle_unveraendert(self):
        self.assertEqual(
            (self.site / "bank.md").read_text(encoding="utf-8"),
            '---\ntitle: "Bankabgleich"\ndescription: "Umsätze abrufen"\nurl: https://haben.app/bank.html\n---\n\n'
            "# Bankabgleich\n\n[Bank](bank.md#abruf)\n",
        )

    def test_startseite_zeigt_auf_die_wurzel(self):
        self.assertIn("url: https://haben.app/\n", (self.site / "index.md").read_text(encoding="utf-8"))

    def test_llms_txt_nach_navigation_und_optional_fuer_den_rest(self):
        nav = [((), "index.md"), (("Bank",), "bank.md"), (("Bank",), "fehlt.md")]
        self.assertEqual(
            llms_txt(nav, self.seiten, URL, "Haben"),
            f"# Haben\n\n> Buchhaltung, selbst gehostet\n\n{ERKLAERUNG}\n\n"
            "## Einstieg\n\n- [Start](https://haben.app/index.md): Buchhaltung, selbst gehostet\n\n"
            "## Bank\n\n- [Bankabgleich](https://haben.app/bank.md): Umsätze abrufen\n\n"
            "## Optional\n\n- [Entscheidung: Suche](https://haben.app/adr/suche.md): PostgreSQL\n",
        )


if __name__ == "__main__":
    unittest.main()
