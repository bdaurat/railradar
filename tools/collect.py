"""Archive le flux GTFS-RT SNCF pour calculer la fiabilité des trains.

Lancé toutes les 20 min par .github/workflows/collect.yml.
- data/day/AAAA-MM-JJ.json : dernière observation de chaque train du jour (retard à chaque arrêt, suppression).
- data/stats.json : agrégat des 30 derniers jours, par train et par arrêt.
Aucune donnée n'est inventée : seuls les trains vus dans le flux sont comptés.
"""
import json, os, re, sys, glob, datetime, urllib.request
from zoneinfo import ZoneInfo
from google.transit import gtfs_realtime_pb2 as g

FEED = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'data'
TZ = ZoneInfo('Europe/Paris')
os.makedirs(OUT + '/day', exist_ok=True)

raw = urllib.request.urlopen(urllib.request.Request(FEED, headers={'User-Agent': 'RailRadar-collector'}), timeout=60).read()
f = g.FeedMessage(); f.ParseFromString(raw)
now = int(f.header.timestamp or datetime.datetime.now().timestamp())

days = {}
def day(d):
    if d not in days:
        p = f'{OUT}/day/{d}.json'
        days[d] = json.load(open(p)) if os.path.exists(p) else {'date': d, 'trains': {}}
    return days[d]

for e in f.entity:
    t = e.trip_update
    m = re.match(r'OCESN(\d+)', t.trip.trip_id)
    if not m or not t.trip.start_date: continue
    num, d = m.group(1), f'{t.trip.start_date[:4]}-{t.trip.start_date[4:6]}-{t.trip.start_date[6:]}'
    kind = ''
    stops = []
    for s in t.stop_time_update:
        sid = s.stop_id; i = sid.rfind('-')
        if not kind: kind = sid[:i].replace('StopPoint:OCE', '')
        tt = s.departure.time or s.arrival.time
        delay = max(s.arrival.delay, s.departure.delay)
        sched = datetime.datetime.fromtimestamp(tt - delay, TZ).strftime('%H:%M') if tt else ''
        stops.append([sid[i + 1:], sched, delay, 1 if s.schedule_relationship == 1 else 0, tt])
    rec = day(d)['trains'].get(num)
    # On garde la dernière observation ; pour un arrêt déjà passé, c'est le retard réel.
    day(d)['trains'][num] = {'k': kind, 'c': 1 if t.trip.schedule_relationship == 3 else (rec or {}).get('c', 0), 'seen': now,
                             's': [s[:4] for s in stops]}

for d, v in days.items():
    v['updated'] = now
    json.dump(v, open(f'{OUT}/day/{d}.json', 'w'), separators=(',', ':'))

# Agrégat 30 jours : stats[num] = {k, s: [[uic, hh:mm, jours, ok(<5 min), retard>=5, retard>=15, supprimé]]}
today = datetime.datetime.fromtimestamp(now, TZ).date()
files = sorted(glob.glob(f'{OUT}/day/*.json'))
keep = [p for p in files if (today - datetime.date.fromisoformat(os.path.basename(p)[:10])).days <= 30]
for p in files:
    if p not in keep: os.remove(p)
stats, first = {}, None
for p in keep:
    dd = json.load(open(p))
    if dd['date'] >= today.isoformat(): continue  # journée en cours exclue : trains pas terminés
    first = first or dd['date']
    for num, tr in dd['trains'].items():
        st = stats.setdefault(num, {'k': tr['k'], 's': {}})
        for uic, hh, delay, skipped in tr['s']:
            a = st['s'].setdefault(uic, [hh, 0, 0, 0, 0, 0])
            a[0] = hh; a[1] += 1
            if tr['c'] or skipped: a[5] += 1
            elif delay >= 900: a[4] += 1; a[3] += 1
            elif delay >= 300: a[3] += 1
            else: a[2] += 1
out = {'updated': now, 'since': first, 'days': len([p for p in keep if os.path.basename(p)[:10] < today.isoformat()]),
       'trains': {n: {'k': v['k'], 's': [[u] + a for u, a in v['s'].items()]} for n, v in stats.items()}}
json.dump(out, open(f'{OUT}/stats.json', 'w'), separators=(',', ':'))
print('trains du jour', sum(len(v['trains']) for v in days.values()), '| jours agrégés', out['days'])
