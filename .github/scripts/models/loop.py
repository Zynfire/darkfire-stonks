"""Model race recorder: reads Torn's own stock prices once a minute (with the fund's Torn key) and keeps hourly, 4-hour and daily
bars in cache/prices.json.gz, in the same shape as Tornsy's ([start, open, high, low, close, total shares]). Once an hour it runs
the race (run.py) in the background, so recording never pauses, and publishes the result, locked, to the "models" branch.

Runs for about 5 h 45 min, then the workflow starts the next round. Env: TORN_KEY, GH_TOKEN, GITHUB_REPOSITORY, CACHE (folder),
DURATION (seconds, default 20700), ONCE=1 (one tick and one race, for tests), FAKE_TORN (a json file standing in for Torn, for tests).
"""
import gzip, json, os, shutil, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get('CACHE', 'cache')
KEY = os.environ.get('TORN_KEY', '')
DURATION = int(os.environ.get('DURATION') or 20700)
ONCE = os.environ.get('ONCE') == '1'
BARS = (('h1', 3600), ('h4', 4 * 3600), ('d1', 86400))


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def torn():
    """{ticker: (price, total shares)} from Torn, or None if Torn can't be read this minute."""
    try:
        if os.environ.get('FAKE_TORN'):
            j = json.load(open(os.environ['FAKE_TORN']))
        else:
            with urllib.request.urlopen(f'https://api.torn.com/torn/?selections=stocks&key={KEY}', timeout=30) as r:
                j = json.loads(r.read())
        if 'error' in j:
            log('Torn error', j['error'].get('code'), j['error'].get('error'))
            return None
        out = {}
        for s in (j.get('stocks') or {}).values():
            p, n = float(s.get('current_price') or 0), float(s.get('total_shares') or 0)
            if p > 0 and n > 0:
                out[s['acronym']] = (p, int(n))
        return out or None
    except Exception as e:
        log('Torn not readable this minute:', e)
        return None


def record(cache, t, ticks):
    """Fold one minute's prices into the bars: a new bar opens at the first price in its period."""
    for tk, (p, n) in ticks.items():
        for iv, size in BARS:
            rows = cache.setdefault(iv, {}).setdefault(tk, [])
            b = t // size * size
            if rows and int(rows[-1][0]) == b:
                r = rows[-1]
                rows[-1] = [b, float(r[1]), max(float(r[2]), p), min(float(r[3]), p), p, n]
            elif not rows or b > int(rows[-1][0]):
                rows.append([b, p, p, p, p, n])
    keep = t - 40 * 86400  # hourly bars are only needed for the race's recent weeks
    cache['h1'] = {tk: [r for r in rows if int(r[0]) >= keep] for tk, rows in cache.get('h1', {}).items()}


def save(cache, path):
    tmp = path + '.tmp'
    with gzip.open(tmp, 'wt') as f:
        json.dump(cache, f, separators=(',', ':'))
    os.replace(tmp, path)


def publish(cache):
    """Lock the last race and push it, with the price cache, to the models branch."""
    pub = 'pub'
    shutil.rmtree(pub, ignore_errors=True)
    os.makedirs(pub)
    save(cache, os.path.join(pub, 'prices.json.gz'))
    files = ['prices.json.gz']
    if os.path.exists('out/plain.json'):
        r = subprocess.run(['node', os.path.join(HERE, 'lock.mjs'), 'lock', 'out/plain.json', os.path.join(HERE, 'blind.json'),
                            os.path.join(pub, 'models.json')])
        if r.returncode == 0:
            files.append('models.json')
    if os.environ.get('GITHUB_ACTIONS') != 'true' or not os.environ.get('GH_TOKEN') or not os.environ.get('GITHUB_REPOSITORY'):
        log('not on GitHub Actions: not publishing', files)
        return
    url = f"https://x-access-token:{os.environ['GH_TOKEN']}@github.com/{os.environ['GITHUB_REPOSITORY']}.git"
    cmd = (f'cd {pub} && git init -q -b models && git add {" ".join(files)} && '
           f'git -c user.name=fund-bot -c user.email=fund-bot@users.noreply.github.com commit -qm "Model race" && git push -qf "$URL" models')
    r = subprocess.run(['bash', '-c', cmd], env={**os.environ, 'URL': url})
    log('published' if r.returncode == 0 else 'publish failed, will retry next hour', files)


def main():
    os.makedirs(CACHE, exist_ok=True)
    cpath = os.path.join(CACHE, 'prices.json.gz')
    cache = json.load(gzip.open(cpath, 'rt')) if os.path.exists(cpath) else {}
    if not cache.get('d1'):
        sys.exit('No price history in the cache: the models branch needs prices.json.gz before the race can run')
    end, race, raced_hour, last_live = time.time() + DURATION, None, None, {}
    while True:
        t0 = time.time()
        ticks = torn()
        if ticks:
            t = int(t0)
            record(cache, t, ticks)
            last_live = {tk: [t, p] for tk, (p, n) in ticks.items()}
        # once an hour (and at the start of each round), run the race in the background on a copy of the prices
        hour = int(t0) // 3600
        if race is None and hour != raced_hour and last_live:
            os.makedirs('snap', exist_ok=True)
            save(cache, 'snap/prices.json.gz')
            json.dump(last_live, open('snap/live.json', 'w'))
            prev = 'out/plain.json' if os.path.exists('out/plain.json') else (os.path.join(CACHE, 'prev.json'))
            env = {**os.environ, 'CACHE': 'snap', 'LIVE': 'snap/live.json', 'PREV': prev, 'OUT': 'race_out'}
            race, raced_hour = subprocess.Popen([sys.executable, '-W', 'ignore', os.path.join(HERE, 'run.py')], env=env), hour
            log('race started')
        if race is not None and race.poll() is not None:
            if race.returncode == 0 and os.path.exists('race_out/plain.json'):
                os.makedirs('out', exist_ok=True)
                shutil.copy('race_out/plain.json', 'out/plain.json')
            else:
                log('race failed (exit', race.returncode, '); the last result stays up')
            race = None
            save(cache, cpath)
            publish(cache)
            if ONCE:
                return
        if time.time() >= end and race is None:
            save(cache, cpath)
            publish(cache)
            return
        time.sleep(max(1, 60 - (time.time() - t0)))


if __name__ == '__main__':
    main()
