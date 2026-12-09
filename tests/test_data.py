import copy
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from archive_integrity import instant, validate_append
from evaluate_model import evaluate
from record_predictions import update_archive
from update_data import update_snapshot
from update_news import safe_link

HISTORY = ROOT / 'data/prediction_history.json'
FOOTBALL = ROOT / 'data/football.json'
BASE_HASH = 'bb58c7c7980f62fd11aa81c794ec5d0bace8be2a5090abd321509d6b2113b7ac'
BASE = 'f83a30a3685580150a0cb8ec439729610689a05e'


class EvaluationTests(unittest.TestCase):
    def test_reference_archive(self):
        # The immutable reference comes from Git. Shallow checkouts can check
        # the known reference bytes when running against the original snapshot.
        current = HISTORY.read_bytes()
        if hashlib.sha256(current).hexdigest() == BASE_HASH:
            original = current
        else:
            original = subprocess.check_output(
                ['git', 'show', f'{BASE}:data/prediction_history.json'], cwd=ROOT)
        self.assertEqual(hashlib.sha256(original).hexdigest(), BASE_HASH)
        validate_append(json.loads(original), json.loads(current))
        groups, skipped = evaluate(json.loads(original)['records'])
        v10 = [row for key, rows in groups.items() if key[0] == 'poisson-v10' for row in rows]
        v07 = [row for key, rows in groups.items() if key[0] == 'poisson-v07' for row in rows]
        self.assertEqual((len(v10), sum(row[0] for row in v10), skipped), (717, 383, 0))
        self.assertTrue(all(row[1] is None for row in v10))
        self.assertEqual((len(v07), sum(row[0] for row in v07)), (393, 214))
        self.assertTrue(all(row[1] is not None for row in v07))

    def test_distribution_validation(self):
        record = {'model': 'test', 'league': 'test', 'predictions': {'Victoria local': 0.6},
                  'distributions': {'Victoria local': .6, 'Empate': .3, 'Victoria visitante': .1},
                  'result': {'homeGoals': 1, 'awayGoals': 0}}
        key = ('test', 'test', '1X2')
        groups, skipped = evaluate({'1': record})
        self.assertEqual((groups[key][0][0], skipped), (1, 2))
        self.assertAlmostEqual(groups[key][0][1], (.16 + .09 + .01) / 3)
        for invalid in [True, float('nan'), -0.1, 0.2, None, '0.1']:
            with self.subTest(invalid=invalid):
                record['distributions']['Victoria visitante'] = invalid
                self.assertIsNone(evaluate({'1': record})[0][key][0][1])

    def test_output_guard(self):
        process = subprocess.run(
            [sys.executable, '-B', 'scripts/evaluate_model.py', '--output', str(HISTORY)],
            cwd=ROOT, capture_output=True, text=True)
        self.assertNotEqual(process.returncode, 0)
        self.assertIn('ruta distinta', process.stderr)


class ArchiveTests(unittest.TestCase):
    def test_capture_retry_and_settlement(self):
        data = json.loads(subprocess.check_output(
            ['git', 'show', f'{BASE}:data/football.json'], cwd=ROOT))
        now = dt.datetime.now(dt.timezone.utc)
        data['updatedAt'] = now.isoformat()
        data.pop('freshness', None)
        data['errors'] = {}
        # A match with real teams and sufficient existing model input.
        candidate = next(m for m in data['matches'] if m['league'] == 'LaLiga'
                         and type(m['home']['id']) is int and type(m['away']['id']) is int)
        future = (now + dt.timedelta(days=1)).isoformat()
        past = (now - dt.timedelta(minutes=1)).isoformat()
        match = {**candidate, 'id': 1000000000, 'utcDate': future, 'status': 'TIMED'}
        data['matches'] = [
            match,
            {**match, 'id': match['id'] + 1, 'utcDate': past},
            {**match, 'id': match['id'] + 2, 'status': 'IN_PLAY'},
            {**match, 'id': match['id'] + 3, 'status': 'FINISHED'},
            {**match, 'id': match['id'] + 4, 'status': 'POSTPONED'},
        ]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'football.json'
            path.write_text(json.dumps(data), encoding='utf-8')
            sha = hashlib.sha256(path.read_bytes()).hexdigest()
            captures = json.loads(subprocess.check_output(
                ['node', 'scripts/capture_predictions.js', str(path)], cwd=ROOT))
        key = str(match['id'])
        self.assertEqual(set(captures), {key})
        capture = captures[key]
        self.assertEqual(capture['snapshot']['sha256'], sha)
        self.assertLess(instant(capture['capturedAt']), instant(future))
        self.assertEqual((capture['model'], len(capture['distributions']), len(capture['predictions'])),
                         ('poisson-v10', 7, 3))
        original = json.loads(HISTORY.read_bytes())
        before = copy.deepcopy(original)
        now = dt.datetime.now(dt.timezone.utc)
        stored, added, settled, _ = update_archive(original, data, captures, sha, now)
        self.assertEqual((added, settled), (1, 0))
        self.assertEqual(original, before)
        self.assertEqual(update_archive(stored, data, captures, sha, now)[:3], (stored, 0, 0))
        self.assertEqual(update_archive(original, data, captures, sha, instant(future))[1], 0)
        data['matches'] = [{**match, 'status': 'FINISHED', 'score': {'home': 1, 'away': 0}}]
        after, added, settled, _ = update_archive(stored, data, {}, sha, instant(future))
        self.assertEqual((added, settled), (0, 1))
        self.assertEqual(after['records'][key]['result']['homeGoals'], 1)
        validate_append(before, after)
        broken = copy.deepcopy(after)
        original_key = next(iter(original['records']))
        broken['records'][original_key]['model'] = 'altered'
        with self.assertRaises(ValueError):
            validate_append(before, broken)
        del broken['records'][original_key]
        with self.assertRaises(ValueError):
            validate_append(before, broken)


class SnapshotTests(unittest.TestCase):
    def test_partial_and_complete_failure(self):
        previous = json.loads(FOOTBALL.read_bytes())
        old = previous['updatedAt']
        now = instant(old) + dt.timedelta(hours=3)

        def fetch(endpoint):
            if '/PL/' in endpoint:
                return {'matches': [], 'standings': []}
            return {'unexpected': []}

        with patch.dict('update_data.LEAGUES', {'PD': 'LaLiga', 'PL': 'Premier'}, clear=True):
            result = update_snapshot(previous, now, fetch, lambda _: None)
            self.assertEqual(result['history']['LaLiga'], previous['history']['LaLiga'])
            self.assertEqual(result['freshness']['LaLiga']['history'],
                             previous.get('freshness', {}).get('LaLiga', {}).get('history', old))
            self.assertEqual(result['history']['Premier'], [])
            self.assertEqual(result['freshness']['Premier']['history'], now.isoformat())
            self.assertIn('LaLiga history', result['errors'])
            with self.assertRaises(RuntimeError):
                update_snapshot(previous, now, lambda _: {}, lambda _: None)

    def test_external_links(self):
        self.assertTrue(safe_link('https://news.google.com/rss/articles/fixture'))
        self.assertFalse(safe_link('https://user@example.com/'))
        self.assertFalse(safe_link('http://example.com/'))
        self.assertFalse(safe_link('javascript:void(0)'))


if __name__ == '__main__':
    unittest.main()
