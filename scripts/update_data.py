#!/usr/bin/env python3
"""Publish safe, public football-data.org snapshots for a static GitHub Pages site.
Never writes or prints the API token. Standard library only.
"""
import datetime as dt
import json
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from archive_integrity import atomic_json, instant, valid_score

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'data' / 'football.json'
API = 'https://api.football-data.org/v4'
LEAGUES = {'PD': 'LaLiga', 'PL': 'Premier', 'ELC': 'Championship', 'CL': 'Champions League', 'SA': 'Serie A', 'DED': 'Eredivisie'}
TOKEN = os.getenv('FOOTBALL_DATA_TOKEN', '').strip()

def get(endpoint):
    req = urllib.request.Request(API + endpoint, headers={'User-Agent': 'MatchLab/0.5'})
    req.add_unredirected_header('X-Auth-Token', TOKEN)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as response:
                return json.load(response)
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(65)
                continue
            raise RuntimeError(f'API returned HTTP {e.code} for {endpoint}') from None
        except (TimeoutError, urllib.error.URLError) as e:
            if attempt < 2:
                time.sleep(3)
                continue
            raise RuntimeError(f'Network error fetching {endpoint}: {type(e).__name__}') from None

def update_snapshot(previous, now, fetch=get, pause=time.sleep):
    today = now.date()
    fixtures_query = urllib.parse.urlencode({'dateFrom': today, 'dateTo': today + dt.timedelta(days=14)})
    history_query = urllib.parse.urlencode({
        'dateFrom': today - dt.timedelta(days=120),
        'dateTo': today - dt.timedelta(days=1), 'status': 'FINISHED',
    })
    stamp = now.isoformat()
    snapshot = {
        'source': 'football-data.org', 'updatedAt': stamp,
        'leagues': {}, 'matches': [], 'standings': {}, 'history': {}, 'errors': {}, 'freshness': {},
    }
    successful = 0

    def rows(payload, field):
        collection = payload[field]
        if not isinstance(collection, list):
            raise ValueError(f'Lista no válida en {field}')
        return collection

    def unique_ids(collection, key):
        ids = [row[key] for row in collection]
        if any(type(value) is not int or value <= 0 for value in ids) or len(set(ids)) != len(ids):
            raise ValueError(f'Identificadores inválidos o duplicados en {key}')
        return collection

    def team(data):
        data = data or {}
        return {'id': data.get('id'),
                'name': data.get('shortName') or data.get('name') or 'Por determinar',
                'crest': data.get('crest')}

    def fixtures(payload, name):
        matches = []
        for match in rows(payload, 'matches'):
            date = match['utcDate']
            instant(date)
            status = match['status']
            if not isinstance(status, str) or not status:
                raise ValueError('Estado de partido no válido')
            score = (match.get('score') or {}).get('fullTime') or {}
            matches.append({
                'id': match['id'], 'league': name, 'utcDate': date,
                'status': status, 'matchday': match.get('matchday'),
                'home': team(match.get('homeTeam')), 'away': team(match.get('awayTeam')),
                'score': {'home': score.get('home'), 'away': score.get('away')},
            })
        return unique_ids(matches, 'id')

    def standings(payload):
        tables = rows(payload, 'standings')
        total = next((table for table in tables if table.get('type') == 'TOTAL'), None)
        if total is None:
            return []
        return unique_ids([{
            'teamId': row['team']['id'], 'position': row.get('position'),
            'played': row.get('playedGames'), 'won': row.get('won'),
            'draw': row.get('draw'), 'lost': row.get('lost'),
            'goalsFor': row.get('goalsFor'), 'goalsAgainst': row.get('goalsAgainst'),
            'points': row.get('points'),
        } for row in rows(total, 'table')], 'teamId')

    def history(payload):
        records = []
        for match in rows(payload, 'matches'):
            full = (match.get('score') or {}).get('fullTime') or {}
            home, away = full.get('home'), full.get('away')
            home_id, away_id = team(match.get('homeTeam'))['id'], team(match.get('awayTeam'))['id']
            if match.get('status') != 'FINISHED' or not valid_score(home, away):
                continue
            if not all(type(team_id) is int and team_id > 0 for team_id in (home_id, away_id)):
                continue
            date = match['utcDate']
            if instant(date) >= now:
                raise ValueError('Resultado futuro en el histórico de partidos')
            records.append({'id': match['id'], 'date': date, 'homeId': home_id, 'awayId': away_id,
                            'homeGoals': home, 'awayGoals': away})
        return unique_ids(records, 'id')

    for code, name in LEAGUES.items():
        freshness = snapshot['freshness'][name] = {}
        previous_freshness = previous.get('freshness', {}).get(name, {})

        def fetch_block(section, endpoint, parse, fallback):
            error_key = name if section == 'fixtures' else f'{name} {section}'
            try:
                block = parse(fetch(f'/competitions/{code}/{endpoint}'))
                freshness[section] = stamp
                return block
            except Exception as error:
                snapshot['errors'][error_key] = type(error).__name__
                if section in previous_freshness:
                    freshness[section] = previous_freshness[section]
                elif error_key not in previous.get('errors', {}) and not previous.get('freshness'):
                    freshness[section] = previous.get('updatedAt')
                return fallback
            finally:
                pause(7)

        matches = fetch_block('fixtures', f'matches?{fixtures_query}', lambda data: fixtures(data, name),
                              [row for row in previous.get('matches', []) if row['league'] == name])
        successful += name not in snapshot['errors']
        snapshot['leagues'][name] = {'code': code, 'count': len(matches)}
        snapshot['matches'].extend(matches)
        snapshot['standings'][name] = fetch_block(
            'standings', 'standings', standings, previous.get('standings', {}).get(name, []))
        snapshot['history'][name] = fetch_block(
            'history', f'matches?{history_query}', history, previous.get('history', {}).get(name, []))

    if not successful:
        raise RuntimeError('Sin calendario actualizado; se conserva la publicación anterior')
    snapshot['matches'].sort(key=lambda match: match['utcDate'])
    unique_ids(snapshot['matches'], 'id')
    return snapshot


def main():
    if not TOKEN:
        print('Falta el secreto FOOTBALL_DATA_TOKEN.', file=sys.stderr)
        return 2
    previous = json.loads(DEST.read_text(encoding='utf-8')) if DEST.exists() else {}
    try:
        snapshot = update_snapshot(previous, dt.datetime.now(dt.timezone.utc))
    except (RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    atomic_json(DEST, snapshot)
    for block, reason in snapshot['errors'].items():
        print(f'::warning::Bloque sin actualizar: {block} ({reason})')
    print(f'Calendario: {len(snapshot["matches"])} partidos; {len(snapshot["errors"])} bloques sin actualizar.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
