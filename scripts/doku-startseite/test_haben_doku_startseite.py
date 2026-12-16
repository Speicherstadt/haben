"""Tests: python -m unittest discover -s scripts/doku-startseite"""

import tempfile
import unittest
from pathlib import Path

from haben_doku_startseite import noindex_aus_sitemap, robots_umstellen, startseite_umstellen

URL = "https://haben.app/"


class Startseite(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.site = Path(self.tmp.name)
        (self.site / "index.html").write_text(
            '<link rel="canonical" href="https://haben.app/index.html">\n'
            '<meta property="og:url" content="https://haben.app/index.html">\n'
            '<a href="./index.html">Start</a>\n',
            encoding="utf-8",
        )
        (self.site / "sitemap.xml").write_text(
            "<url><loc>https://haben.app/bank.html</loc></url>\n"
            "<url><loc>https://haben.app/index.html</loc></url>\n",
            encoding="utf-8",
        )
        (self.site / "robots.txt").write_text(
            "User-agent: *\nAllow: /\n\nSitemap: https://haben.app/sitemap.xml\n", encoding="utf-8"
        )

    def tearDown(self):
        self.tmp.cleanup()

    def lies(self, name):
        return (self.site / name).read_text(encoding="utf-8")

    def test_canonical_og_url_und_sitemap_zeigen_auf_die_wurzel(self):
        self.assertEqual(startseite_umstellen(self.site, URL), 3)
        self.assertIn('<link rel="canonical" href="https://haben.app/">', self.lies("index.html"))
        self.assertIn('<meta property="og:url" content="https://haben.app/">', self.lies("index.html"))
        self.assertIn("<loc>https://haben.app/</loc>", self.lies("sitemap.xml"))
        self.assertNotIn("index.html", self.lies("sitemap.xml"))

    def test_andere_seiten_und_relative_links_bleiben(self):
        startseite_umstellen(self.site, URL)
        self.assertIn('<a href="./index.html">Start</a>', self.lies("index.html"))
        self.assertIn("<loc>https://haben.app/bank.html</loc>", self.lies("sitemap.xml"))

    def test_zweiter_lauf_aendert_nichts(self):
        startseite_umstellen(self.site, URL)
        self.assertEqual(startseite_umstellen(self.site, URL), 0)

    def test_robots_zeigt_auf_eine_andere_adresse_mit_unterpfad(self):
        self.assertEqual(robots_umstellen(self.site, "https://speicherstadt.org/haben-at/"), 1)
        self.assertEqual(
            self.lies("robots.txt"),
            "User-agent: *\nAllow: /\n\nSitemap: https://speicherstadt.org/haben-at/sitemap.xml\n",
        )

    def test_robots_mit_der_vorgabe_bleibt_gleich(self):
        vorher = self.lies("robots.txt")
        self.assertEqual(robots_umstellen(self.site, URL), 1)
        self.assertEqual(self.lies("robots.txt"), vorher)

    def test_seiten_mit_noindex_fallen_aus_der_sitemap(self):
        (self.site / "bank.html").write_text("<head></head>", encoding="utf-8")
        (self.site / "alt.html").write_text('<meta name="robots" content="noindex">', encoding="utf-8")
        (self.site / "sitemap.xml").write_text(
            "<urlset>\n  <url>\n    <loc>https://haben.app/alt.html</loc>\n    <lastmod>2026-12-06</lastmod>\n  </url>\n"
            "  <url>\n    <loc>https://haben.app/bank.html</loc>\n  </url>\n</urlset>\n",
            encoding="utf-8",
        )
        self.assertEqual(noindex_aus_sitemap(self.site, URL), 1)
        self.assertNotIn("alt.html", self.lies("sitemap.xml"))
        self.assertIn("<loc>https://haben.app/bank.html</loc>", self.lies("sitemap.xml"))
        self.assertEqual(noindex_aus_sitemap(self.site, URL), 0)
