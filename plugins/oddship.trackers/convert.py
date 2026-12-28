"""Convert local OpenClaw exports to tracker CSV without chat metadata."""
import argparse
import csv
import datetime
import os
import pathlib
import re
from collections import Counter


def convert(root, target, weights):
    src = 'weight-tracker/weights.csv' if weights else 'wordle-tracker/scores.csv'
    dest = target / ('weight.csv' if weights else 'wordle.csv')
    counts = Counter()
    with (root / src).open(encoding='utf-8-sig', newline='') as source, dest.open('x', newline='', encoding='utf-8') as out:
        writer = csv.writer(out)
        writer.writerow(['date', 'person', 'metric', 'value', 'detail'])
        for row in csv.DictReader(source):
            if weights:
                value = row['weight_raw'].strip().lower().removesuffix('kg').strip()
                if not re.fullmatch(r'\d+(?:\.\d+)?', value) or float(value) <= 0:
                    raise ValueError('Invalid weight')
                fields = (row['date_utc'], row['name'], 'Weight (kg)', value, '')
            else:
                day = row['timestamp_utc'][:10]
                mode = row['hard_mode'].lower()
                if mode not in ('true', 'false') or not row['wordle_number'].isdigit():
                    raise ValueError('Invalid puzzle')
                detail = '#' + row['wordle_number'] + (' hard' if mode == 'true' else '')
                fields = (day, row['sender'], 'Wordle', row['guesses'].upper(), detail)
                if fields[3] not in ('1', '2', '3', '4', '5', '6', 'X'):
                    raise ValueError('Invalid score')
            datetime.date.fromisoformat(fields[0])
            if not re.fullmatch(r'[\w][\w .-]{0,59}', fields[1]):
                raise ValueError('Review participant label')
            counts[fields] += 1
            suffix = '' if counts[fields] == 1 else f' repeat {counts[fields]}'
            writer.writerow([*fields[:4], (fields[4] + suffix).strip()])
    print(dest.name, sum(counts.values()), 'rows')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workspace', type=pathlib.Path)
    parser.add_argument('destination', type=pathlib.Path)
    args = parser.parse_args()
    os.umask(0o077)
    args.destination.mkdir(mode=0o700)
    for is_weight in (True, False):
        convert(args.workspace, args.destination, is_weight)
