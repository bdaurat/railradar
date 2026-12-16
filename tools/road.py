"""Relève l'état des routes publié par l'État (Bison Futé, DATEX II) pour toute la France.

- Évènements du réseau routier national non concédé : accidents, bouchons, chantiers, fermetures (avec coordonnées).
- Traficolor : état du trafic (fluide / dense / saturé) aux stations de comptage de 17 grandes agglomérations.
Sortie : data/road.json, petit fichier lu par l'app qui ne garde que ce qui est proche de la gare d'arrivée.
Limites : ni autoroutes à péage (sociétés concessionnaires), ni routes départementales ou rues.
"""
import csv, datetime, io, json, math, re, sys, time, urllib.request

OUT = sys.argv[1] if len(sys.argv) > 1 else 'data'
BASE = 'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR'
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'RailRadar-collector'}), timeout=60).read()

def l93_to_wgs(x, y):
    """Lambert-93 -> WGS84 (formules IGN, précision métrique, suffisante ici)."""
    n, C, xs, ys, e = 0.7256077650532670, 11754255.426096, 700000.0, 12655612.049876, 0.0818191910428158
    R = math.hypot(x - xs, y - ys); g = math.atan((x - xs) / (ys - y))
    lon = g / n + math.radians(3); L = -math.log(R / C) / n
    lat = 2 * math.atan(math.exp(L)) - math.pi / 2
    for _ in range(8):
        lat = 2 * math.atan(((1 + e * math.sin(lat)) / (1 - e * math.sin(lat))) ** (e / 2) * math.exp(L)) - math.pi / 2
    return round(math.degrees(lat), 5), round(math.degrees(lon), 5)

KIND = {'AbnormalTraffic': 'Bouchon', 'VehicleObstruction': 'Accident ou véhicule arrêté', 'GeneralObstruction': 'Obstacle',
        'MaintenanceWorks': 'Chantier', 'ConstructionWorks': 'Chantier', 'RoadOrCarriagewayOrLaneManagement': 'Voie fermée',
        'ReroutingManagement': 'Déviation', 'WeatherRelatedRoadConditions': 'Météo', 'EnvironmentalObstruction': 'Obstacle',
        'SpeedManagement': 'Vitesse réduite', 'AnimalPresenceObstruction': 'Animal sur la chaussée', 'PoorEnvironmentConditions': 'Visibilité réduite'}
now = time.time()
events = []
try:
    x = get(BASE + '/Evenementiel-DIR/grt/RRN/content.xml').decode('utf-8', 'replace')
    for m in re.finditer(r'<ns2:situationRecord xsi:type="ns2:(\w+)"(.*?)</ns2:situationRecord>', x, re.S):
        kind, b = m.group(1), m.group(2)
        if kind not in KIND: continue
        lat = re.search(r'<ns2:latitude>([-\d.]+)', b); lon = re.search(r'<ns2:longitude>([-\d.]+)', b)
        if not lat or not lon: continue
        end = re.search(r'<ns2:overallEndTime>([^<]+)', b); start = re.search(r'<ns2:overallStartTime>([^<]+)', b)
        road = re.search(r'<ns2:value lang="fr">([ANM]\d+[^<]{0,6})</ns2:value></ns2:values></ns2:descriptor><ns2:tpegOtherPointDescriptorType>linkName', b)
        com = [c for c in re.findall(r'<ns2:comment><ns2:values><ns2:value lang="fr">([^<]{3,160})</ns2:value>', b) if not c.startswith('DIR ')]
        e_iso = end.group(1) if end else ''
        try:
            if e_iso and datetime.datetime.fromisoformat(e_iso).timestamp() < now: continue  # terminé
        except ValueError: pass
        events.append({'k': KIND[kind], 'lat': round(float(lat.group(1)), 5), 'lon': round(float(lon.group(1)), 5),
                       'r': road.group(1).strip() if road else '', 'c': (com[0] if com else '')[:140],
                       's': start.group(1).strip() if start else '', 'e': end.group(1).strip() if end else ''})
except Exception as err:
    print('évènements indisponibles :', err)

states = []
try:
    sites = {}
    for row in csv.reader(io.StringIO(get(BASE + '/QTV-DIR/refDir.csv').decode('latin-1')), delimiter=';'):
        nums = [v for v in row if re.fullmatch(r'-?\d+(\.\d+)?', v or '')]
        xy = next(((float(a), float(b)) for a, b in zip(nums, nums[1:]) if 1e5 < float(a) < 1.3e6 and 6e6 < float(b) < 7.2e6), None)
        road = next((v for v in row[1:6] if re.fullmatch(r'[ANM]\d+[a-z]?', v or '')), '')
        if xy: sites[row[0]] = (*l93_to_wgs(*xy), road)
    idx = get(BASE + '/TRAFICOLOR-DIR/').decode('utf-8', 'replace')
    for d in sorted(set(re.findall(r'href="(Trafic\w+|TRAFIC_\w+|ALIENOR)/"', idx))):
        try:
            files = sorted(set(re.findall(r'href="([^"/]+\.xml)"', get(f'{BASE}/TRAFICOLOR-DIR/{d}/').decode('utf-8', 'replace'))))
            if not files: continue
            x = get(f'{BASE}/TRAFICOLOR-DIR/{d}/{files[-1]}').decode('utf-8', 'replace')
            for sid, st in re.findall(r'MeasurementSiteRecord" id="([^"]+)".*?<trafficStatusValue>(\w+)<', x, re.S):
                if st in ('heavy', 'congested', 'impossible') and sid in sites:
                    lat, lon, road = sites[sid]; states.append([lat, lon, st[0], road])
        except Exception as err:
            print(d, 'indisponible :', err)
except Exception as err:
    print('traficolor indisponible :', err)

json.dump({'updated': int(now), 'events': events, 'states': states}, open(f'{OUT}/road.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'{len(events)} évènements, {len(states)} points chargés ou saturés')
