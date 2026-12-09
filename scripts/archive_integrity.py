"""Validate the append-only forecast archive and source metadata."""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
import tempfile

MARKETS = {
    '1X2': ('Victoria local', 'Empate', 'Victoria visitante'),
    'Más/Menos 2,5': ('Más de 2,5 goles', 'Menos de 2,5 goles'),
    'Ambos marcan': ('Ambos marcan · Sí', 'Ambos marcan · No'),
}


def instant(value):
    parsed = dt.datetime.fromisoformat(value)
    if parsed.utcoffset() is None:
        raise ValueError('Se requiere una hora con zona horaria')
    return parsed


def valid_score(home, away):
    return all(type(goals) is int and goals >= 0 for goals in (home, away))


def valid_probability(value):
    return type(value) in (int, float) and 0 <= value <= 1


def actual_choices(home, away):
    return {
        '1X2': 'Victoria local' if home > away else 'Empate' if home == away else 'Victoria visitante',
        'Más/Menos 2,5': 'Más de 2,5 goles' if home + away >= 3 else 'Menos de 2,5 goles',
        'Ambos marcan': 'Ambos marcan · Sí' if home > 0 and away > 0 else 'Ambos marcan · No',
    }


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
        try:
            json.dump(value, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write('\n')
            handle.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def validate_append(before, after):
    old, new = before['records'], after['records']
    if old.keys() - new.keys():
        raise ValueError('Se han eliminado pronósticos')
    for key, original in old.items():
        current = new[key]
        if {k: v for k, v in original.items() if k != 'result'} != {
            k: v for k, v in current.items() if k != 'result'
        }:
            raise ValueError(f'Se ha modificado el pronóstico {key}')
        if original.get('result') is not None and current.get('result') != original['result']:
            raise ValueError(f'Se ha modificado el resultado {key}')
        if original.get('result') is None and current.get('result') is not None:
            result = current['result']
            if not valid_score(result['homeGoals'], result['awayGoals']):
                raise ValueError(f'Marcador no válido en {key}')
            if instant(result['evaluatedAt']) < instant(original['capturedAt']):
                raise ValueError(f'Liquidación anterior a la captura en {key}')

    for key in new.keys() - old.keys():
        record = new[key]
        if str(record['id']) != key or not record['model']:
            raise ValueError(f'Identidad no válida en {key}')
        capture = instant(record['capturedAt'])
        source = record['snapshot']
        if not (instant(source['updatedAt']) <= capture < instant(record['utcDate'])):
            raise ValueError(f'Corte temporal no válido en {key}')
        if not re.fullmatch(r'[a-f0-9]{64}', source['sha256']):
            raise ValueError(f'Referencia de snapshot no válida en {key}')
        if record.get('result') is not None:
            result = record['result']
            if not valid_score(result['homeGoals'], result['awayGoals']) or instant(result['evaluatedAt']) < capture:
                raise ValueError(f'Resultado archivado no válido en {key}')
        probabilities = record['distributions']
        selections = record['predictions']
        if set(probabilities) != {choice for choices in MARKETS.values() for choice in choices}:
            raise ValueError(f'Distribuciones incompletas en {key}')
        if len(selections) != len(MARKETS):
            raise ValueError(f'Número de selecciones incorrecto en {key}')
        for choices in MARKETS.values():
            values = [probabilities[choice] for choice in choices]
            if not all(map(valid_probability, values)) or abs(sum(values) - 1) > 0.0001:
                raise ValueError(f'Distribución no válida en {key}')
            selected = max(choices, key=probabilities.__getitem__)
            probability = selections.get(selected)
            if not valid_probability(probability) or abs(probability - probabilities[selected]) > 0.00000051:
                raise ValueError(f'Selección incompatible con la distribución en {key}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('before', type=Path)
    parser.add_argument('after', type=Path)
    args = parser.parse_args()
    validate_append(*(json.loads(path.read_text(encoding='utf-8')) for path in (args.before, args.after)))
    print('Integridad del histórico comprobada')


if __name__ == '__main__':
    main()
