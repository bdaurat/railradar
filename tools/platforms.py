"""Extrait les voies de départ du flux SIRI Lite « estimated timetable » de la SNCF.

Le flux (≈ 18 Mo, données des écrans en gare) donne, pour chaque train et chaque arrêt,
la voie d'arrivée et de départ. On n'en garde que les arrêts à venir, dans un petit fichier
data/platforms.json lu par l'app et le widget : {"updated": ts, "p": {num: {uic: "voie"}}}.
Rien n'est deviné : un arrêt sans voie publiée n'apparaît pas.
"""
import json, re, sys, time, datetime, urllib.request

FEED = 'https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-estimated-timetable'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'data'
SRC = sys.argv[2] if len(sys.argv) > 2 else None

xml = open(SRC, encoding='utf-8').read() if SRC else urllib.request.urlopen(
    urllib.request.Request(FEED, headers={'User-Agent': 'RailRadar-collector'}), timeout=120).read().decode('utf-8')
now = time.time()
tag = lambda name, s: (re.search(f'<{name}>([^<]*)</{name}>', s) or [None, None])[1]

def ts(v):
    try: return datetime.datetime.fromisoformat(v).timestamp()
    except Exception: return None

p = {}
for j in re.finditer(r'<EstimatedVehicleJourney>(.*?)</EstimatedVehicleJourney>', xml, re.S):
    body = j.group(1)
    nums = re.findall(r'<TrainNumberRef>(\d+)</TrainNumberRef>', body)
    if not nums: continue
    calls = {}
    for c in re.finditer(r'<(?:Recorded|Estimated)Call>(.*?)</(?:Recorded|Estimated)Call>', body, re.S):
        cb = c.group(1)
        uic = (tag('StopPointRef', cb) or '')[-8:]
        plat = tag('DeparturePlatformName', cb) or tag('ArrivalPlatformName', cb)
        t = ts(tag('ExpectedDepartureTime', cb) or tag('AimedDepartureTime', cb) or tag('ExpectedArrivalTime', cb) or tag('AimedArrivalTime', cb) or '')
        if uic and plat and t and t >= now - 1800: calls[uic] = plat.strip()
    if calls:
        for n in nums: p.setdefault(n, {}).update(calls)

json.dump({'updated': int(now), 'p': p}, open(f'{OUT}/platforms.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'{len(p)} trains, {sum(len(v) for v in p.values())} voies')
