#!/usr/bin/env python3
"""Archive original prematch forecasts and settle verified results."""
import argparse
from copy import deepcopy
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess

from archive_integrity import MARKETS, actual_choices, atomic_json, instant, valid_score, validate_append

ROOT = Path(__file__).resolve().parents[1]
UPCOMING = {'SCHEDULED', 'TIMED'}


def update_archive(original, snapshot, candidates, sha256, now):
    archive = deepcopy(original)
    records = archive['records']
    scores = {}
    conflicts = set()

    def add_score(match_id, home, away):
        if type(match_id) is not int or not valid_score(home, away):
            return
        key = str(match_id)
        if key in scores and scores[key] != (home, away):
            conflicts.add(key)
        scores[key] = (home, away)

    for rows in snapshot.get('history', {}).values():
        for row in rows:
            add_score(row.get('id'), row.get('homeGoals'), row.get('awayGoals'))
    fixtures = {str(match['id']): match for match in snapshot['matches']}
    for match in fixtures.values():
        if match.get('status') == 'FINISHED' and instant(match['utcDate']) <= now:
            score = match.get('score') or {}
            add_score(match['id'], score.get('home'), score.get('away'))

    settled = 0
    for key, record in records.items():
        if record.get('result') is not None or key not in scores or key in conflicts:
            continue
        if instant(record['utcDate']) > now:
            continue
        home, away = scores[key]
        actual = actual_choices(home, away)
        hits = {name: name == actual[market] for market, choices in MARKETS.items()
                for name in choices if name in record['predictions']}
        record['result'] = {'homeGoals': home, 'awayGoals': away,
                            'evaluatedAt': now.isoformat(), 'hits': hits}
        settled += 1

    added = 0
    for key, record in candidates.items():
        fixture = fixtures.get(key)
        if key in records or key in scores or not fixture or fixture.get('status') not in UPCOMING:
            continue
        if record['utcDate'] != fixture['utcDate'] or instant(fixture['utcDate']) <= now:
            continue
        if instant(record['capturedAt']) > now:
            raise ValueError(f'Captura futura en {key}')
        if record['snapshot'] != {'sha256': sha256, 'updatedAt': snapshot['updatedAt']}:
            raise ValueError(f'Snapshot distinto durante la captura de {key}')
        records[key] = record
        added += 1

    validate_append(original, archive)
    if added or settled:
        archive['updatedAt'] = now.isoformat()
    return archive, added, settled, conflicts


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--snapshot', type=Path, default=ROOT / 'data/football.json')
    parser.add_argument('--archive', type=Path, default=ROOT / 'data/prediction_history.json')
    args = parser.parse_args()
    original = json.loads(args.archive.read_text(encoding='utf-8'))
    snapshot_bytes = args.snapshot.read_bytes()
    snapshot = json.loads(snapshot_bytes)
    candidates = json.loads(subprocess.check_output(
        ['node', str(ROOT / 'scripts/capture_predictions.js'), str(args.snapshot)], text=True))
    archive, added, settled, conflicts = update_archive(
        original, snapshot, candidates, hashlib.sha256(snapshot_bytes).hexdigest(),
        dt.datetime.now(dt.timezone.utc))
    if conflicts:
        print('Marcadores incompatibles pendientes de verificar:', ', '.join(sorted(conflicts)))
    if added or settled:
        atomic_json(args.archive, archive)
    print(f'Histórico: {added} nuevos, {settled} liquidados, {len(archive["records"])} en total.')


if __name__ == '__main__':
    main()
