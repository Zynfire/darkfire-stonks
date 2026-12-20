# Rebuild data/<TICKER>_<interval>.json (the format harness.py reads) from d1.csv and h4.csv.
import csv, json, os, collections
os.makedirs('data', exist_ok=True)
for iv in ('d1', 'h4'):
    rows = collections.defaultdict(list)
    for r in csv.DictReader(open(f'{iv}.csv')):
        rows[r['ticker']].append([int(r['time']), float(r['open']), float(r['high']), float(r['low']), float(r['close']), int(float(r['total_shares']))])
    for a, v in rows.items():
        json.dump(sorted(v), open(f'data/{a}_{iv}.json', 'w'))
print('rebuilt', len(os.listdir('data')), 'files in data/')
