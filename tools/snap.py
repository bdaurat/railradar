import sys, csv, json, re, html, xml.etree.ElementTree as ET
from google.transit import gtfs_realtime_pb2 as g
src, out = sys.argv[1], sys.argv[2]
# stations: [uic, name, lat, lon, segment]
S=[]
for r in csv.DictReader(open(src+'/gares.csv',encoding='utf-8-sig'),delimiter=';'):
  try: lat,lon=[float(x) for x in r['position_geographique'].split(',')]
  except: continue
  for u in r['codes_uic'].split(';'):
    S.append([u.strip(), r['nom'], round(lat,4), round(lon,4), r['segment_drg']])
json.dump(S, open(out+'/stations.json','w'), ensure_ascii=False, separators=(',',':'))
f=g.FeedMessage(); f.ParseFromString(open(src+'/tu.pb','rb').read())
trips=[]
for e in f.entity:
  t=e.trip_update
  trips.append([t.trip.trip_id, t.trip.start_time, t.trip.start_date, t.trip.schedule_relationship,
    [[s.stop_id, s.arrival.time or 0, s.arrival.delay, s.departure.time or 0, s.departure.delay, s.schedule_relationship] for s in t.stop_time_update]])
ns={'s':'http://www.siri.org.uk/siri'}; L='{http://www.w3.org/XML/1998/namespace}lang'
root=ET.parse(src+'/sx.json').getroot()
def fr(s,tag): return next((x.text for x in s.findall('s:'+tag,ns) if x.get(L)=='FR'),'') or ''
sits=[]
for s in root.findall('.//s:PtSituationElement',ns):
  vp=s.find('s:ValidityPeriod',ns)
  sits.append({'id':s.findtext('s:SituationNumber',namespaces=ns),'region':s.findtext('s:ParticipantRef',namespaces=ns) or '',
   'created':s.findtext('s:CreationTime',namespaces=ns),'start':vp.findtext('s:StartTime',namespaces=ns) if vp is not None else '',
   'end':vp.findtext('s:EndTime',namespaces=ns) if vp is not None else '','summary':fr(s,'Summary'),'desc':fr(s,'Description'),
   'detail':fr(s,'Detail'),
   'trains':sorted({x.text for x in s.iter('{http://www.siri.org.uk/siri}TrainNumberRef') if x.text}),
   'stops':sorted({x.text for x in s.iter('{http://www.siri.org.uk/siri}StopPointRef') if x.text})})
ts=root.findtext('.//s:ResponseTimestamp',namespaces=ns)
json.dump({'kind':'snapshot','tuTimestamp':f.header.timestamp,'sxTimestamp':ts,'trips':trips,'situations':sits},
  open(out+'/snapshot.json','w'), ensure_ascii=False, separators=(',',':'))
