#!/usr/bin/env python3
"""Evaluación de predicciones archivadas de MatchLab. Solo lectura."""
import argparse
import json
from collections import defaultdict
from pathlib import Path

from archive_integrity import MARKETS, actual_choices, valid_probability, valid_score

def evaluate(records):
    groups = defaultdict(list)
    skipped = 0
    for record in records.values():
        result = record.get('result')
        if not isinstance(result, dict):
            continue
        h, a = result.get('homeGoals'), result.get('awayGoals')
        if not valid_score(h, a):
            skipped += len(MARKETS)
            continue
        preds = record.get('predictions') or {}
        actual = actual_choices(h, a)
        for market, choices in MARKETS.items():
            entries = [(choice, preds[choice]) for choice in choices if choice in preds]
            if len(entries) not in (1, len(choices)) or not all(valid_probability(p) for _, p in entries):
                skipped += 1
                continue
            best, confidence = max(entries, key=lambda entry: entry[1])
            correct = int(best == actual[market])
            probabilities = record.get('distributions', preds) or {}
            values = [probabilities.get(choice) for choice in choices]
            brier = None
            if all(map(valid_probability, values)) and abs(sum(values) - 1) <= 0.01:
                brier = sum((p - (choice == actual[market])) ** 2 for choice, p in zip(choices, values)) / len(choices)
            elif len(entries) == len(choices) and 'distributions' not in record:
                skipped += 1
                continue
            groups[(record.get('model', 'desconocido'), record.get('league', 'desconocida'), market)].append((correct, brier, confidence))
    return groups, skipped

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('history', nargs='?', default='data/prediction_history.json')
    parser.add_argument('--output', default='data/model_evaluation.json')
    args = parser.parse_args()
    source = Path(args.history)
    if not source.exists():
        raise SystemExit(f'No existe el archivo: {source}')
    doc = json.loads(source.read_text(encoding='utf-8'))
    records = doc.get('records', {})
    if not isinstance(records, dict):
        raise SystemExit('Formato inválido: records debe ser un objeto')
    groups, skipped = evaluate(records)
    rows = []
    for (model, league, market), items in sorted(groups.items()):
        n = len(items)
        briers = [item[1] for item in items if item[1] is not None]
        rows.append({'model': model, 'league': league, 'market': market, 'matches': n,
                     'correct': sum(x[0] for x in items),
                     'accuracy': round(sum(x[0] for x in items) / n, 4),
                     'brier': sum(briers) / len(briers) if briers else None,
                     'brier_matches': len(briers),
                     'mean_confidence': round(sum(x[2] for x in items) / n, 4),
                     'observed_frequency': round(sum(x[0] for x in items) / n, 4)})
    summary = {
        'schema': 3,
        'archive_updated_at': doc.get('updatedAt'),
        'total_records': len(records),
        'settled_records': sum(isinstance(record.get('result'), dict) for record in records.values()),
        'skipped_market_evaluations': skipped,
        'note': 'Brier multiclase normalizado por número de opciones. Muestras pequeñas: no interpretar como calibración concluyente.',
        'by_model_league_market': rows,
    }
    target = Path(args.output)
    if target.resolve() == source.resolve() or (target.exists() and target.samefile(source)):
        raise SystemExit('El informe debe escribirse en una ruta distinta del histórico')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Registros: {summary["total_records"]} | Evaluados: {summary["settled_records"]} | Evaluaciones omitidas: {skipped}')
    for row in rows:
        brier_label = "—" if row["brier"] is None else f'{row["brier"]:.4f}'
        print(f'{row["model"]} | {row["league"]} | {row["market"]}: {row["correct"]}/{row["matches"]} aciertos, Brier {brier_label} (n={row["brier_matches"]})')
    print(f'Informe: {target}')

if __name__ == '__main__':
    main()
