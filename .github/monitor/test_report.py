import datetime as dt
import unittest
import xml.etree.ElementTree as ET
import report as r

class Monitor(unittest.TestCase):
    def test_calendar(self):
        self.assertEqual((r.END-r.START).days,13)
        self.assertEqual(r.report({},r.END).count('Sin medición'),14)

    def test_duplicate_club_and_links(self):
        def feed(url):
            if 'voetbalprimeur' in url:
                raise OSError()
            return ET.fromstring('<rss><item><title>Ajax blessure</title><link>https://www.vi.nl/a</link><pubDate>Sun, 20 Dec 2026 10:00:00 GMT</pubDate></item></rss>').findall('item')
        now=dt.datetime(2026,12,20,12,tzinfo=dt.timezone.utc)
        d=r.scan(now,dict(standings={k:[dict(teamId=1)] for k in ('CL','NL')},matches=[],updatedAt=now.isoformat()),
                 {'1':dict(aliases=['ajax'])},dict(squads={},errors={}),feed)
        self.assertEqual((d['searched'],d['duplicates'],d['errors'],d['unique']),(1,2,3,1))
        self.assertEqual(len(d['evidence']),1)
        self.assertIn('1/14',r.report({str(r.START):d},r.END))
        self.assertEqual(d['medianAgeHours'],2)
