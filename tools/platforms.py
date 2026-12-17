"""Extrait les voies de départ du flux SIRI Lite « estimated timetable » de la SNCF.

Le flux (≈ 18 Mo, données des écrans en gare) donne, pour chaque train et chaque arrêt,
la voie d'arrivée et de départ. On n'en garde que les arrêts à venir, dans un petit fichier
data/platforms.json lu par l'app et le widget : {"updated": ts, "p": {num: {uic: "voie"}}}.
Rien n'est deviné : un arrêt sans voie publiée n'apparaît pas.

Corrections de retard ("c") : le flux GTFS-RT, lu en direct par l'app et le widget, garde parfois un
retard annoncé au départ et le recopie sur tout le trajet, alors que les écrans en gare (ce flux SIRI)
montrent ensuite le train passé à l'heure. Quand la donnée SIRI d'un train est plus récente que sa
mise à jour GTFS-RT et dit autre chose, on publie les retards SIRI des arrêts à venir :
{"c": {num: {"t": horodatage GTFS-RT du train, "d": {uic: [retard arrivée, retard départ]}}}}.
L'app et le widget ne les appliquent que si leur GTFS-RT n'a pas été mis à jour depuis.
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

RT = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates'
rt = {}
try:
    from google.transit import gtfs_realtime_pb2 as g
    fm = g.FeedMessage(); fm.ParseFromString(urllib.request.urlopen(urllib.request.Request(RT, headers={'User-Agent': 'RailRadar-collector'}), timeout=60).read())
    for e in fm.entity:
        tu = e.trip_update; m = re.match(r'OCESN(\d+)', tu.trip.trip_id)
        if not m or not tu.timestamp: continue
        rt[m.group(1)] = (tu.timestamp, {s.stop_id[-8:]: (s.arrival.delay, s.departure.delay) for s in tu.stop_time_update})
except Exception as ex:
    print('GTFS-RT indisponible :', ex)

def delay(cb, kind):
    a, e = ts(tag(f'Aimed{kind}Time', cb) or ''), ts(tag(f'Expected{kind}Time', cb) or '')
    return int(e - a) if a and e else None

p, fix = {}, {}
for j in re.finditer(r'<EstimatedVehicleJourney>(.*?)</EstimatedVehicleJourney>', xml, re.S):
    body = j.group(1)
    nums = re.findall(r'<TrainNumberRef>(\d+)</TrainNumberRef>', body)
    if not nums: continue
    calls, dl = {}, {}
    seen = ts(tag('RecordedAtTime', body) or '') or 0
    for c in re.finditer(r'<(?:Recorded|Estimated)Call>(.*?)</(?:Recorded|Estimated)Call>', body, re.S):
        cb = c.group(1)
        uic = (tag('StopPointRef', cb) or '')[-8:]
        plat = tag('DeparturePlatformName', cb) or tag('ArrivalPlatformName', cb)
        t = ts(tag('ExpectedDepartureTime', cb) or tag('AimedDepartureTime', cb) or tag('ExpectedArrivalTime', cb) or tag('AimedArrivalTime', cb) or '')
        if uic and plat and t and t >= now - 1800: calls[uic] = plat.strip()
        if uic and t and t >= now - 600:
            ad, dd = delay(cb, 'Arrival'), delay(cb, 'Departure')
            if ad is not None or dd is not None: dl[uic] = [ad if ad is not None else dd, dd if dd is not None else ad]
    for n in nums:
        r = rt.get(n)
        if not r or not dl or seen <= r[0] + 30: continue
        diff = {u: v for u, v in dl.items() if u in r[1] and (abs(v[0] - r[1][u][0]) >= 60 or abs(v[1] - r[1][u][1]) >= 60)}
        if diff: fix[n] = {'t': int(r[0]), 'd': diff}
    if calls:
        for n in nums: p.setdefault(n, {}).update(calls)

json.dump({'updated': int(now), 'p': p, 'c': fix}, open(f'{OUT}/platforms.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'{len(p)} trains, {sum(len(v) for v in p.values())} voies, {len(fix)} retards corrigés')
