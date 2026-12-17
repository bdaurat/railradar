// RailRadar — widget iPhone pour l'app Scriptable
// Données : flux GTFS-RT SNCF (open data, via transport.data.gouv.fr). Outil indépendant, non affilié à la SNCF.
//
// Vos favoris : appui long sur le widget > Modifier le widget > Parameter, séparés par « ; » :
//   Givors > Lyon Part Dieu; Lyon Part Dieu > Givors @16; Lyon Part Dieu; 6194
// « @16 » : ce trajet est mis en avant à partir de 16 h (le retour du soir). Sans heure : dès le matin.
// Un trajet = « Départ > Arrivée » (un sens ; ajoutez vos retours comme d'autres trajets), une gare, ou un numéro de train.
// Tout va bien : « Tout roule » et le prochain départ. Un souci : le bandeau passe en couleur et donne le plan B.

const APP = 'https://bdaurat.github.io/railradar/';
const FEED = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates';
const DEFAULT_PARAM = 'Lyon Part Dieu > Grenoble; Grenoble > Lyon Part Dieu';
const PARAM = (typeof args !== 'undefined' && args.widgetParameter) || DEFAULT_PARAM;

/* ---------- Couleurs RailRadar (Jour / Nuit) ---------- */
const C = (l, d) => Color.dynamic(new Color(l), new Color(d));
const COL = typeof Color === 'undefined' ? {} : {
  bg: C('#F4F2ED', '#0E121C'), line: C('#E2DED5', '#232B3D'), ink: C('#141924', '#F1F3F8'), muted: C('#525B6D', '#A9B1C4'), faint: C('#6A7183', '#8F98AD'),
  brand: C('#9B165E', '#F58BB6'),
  ok: C('#13744A', '#3DD68C'), delay: C('#8F5300', '#F5B544'), major: C('#C0222B', '#FF7A7A'), unknown: C('#525B6D', '#A9B1C4'),
  well: C('#ECE9E2', '#1A2030'),
  onStatus: C('#FFFFFF', '#0E121C'), onStatusSoft: Color.dynamic(new Color('#FFFFFF', 0.86), new Color('#0E121C', 0.8))
};
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim();
const hhmm = sec => { const d = new Date(sec * 1000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const mins = s => Math.round(s / 60);
const inMin = s => { const m = Math.max(0, Math.round(s / 60)); return m <= 0 ? 'maintenant' : m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const RANK = { ok: 0, unknown: 1, delay: 2, major: 3 };
const KIND = { 'Train TER': 'TER', 'TGV INOUI': 'TGV INOUI', 'Car TER': 'Car TER', 'INTERCITES': 'Intercités', 'OUIGO': 'OUIGO', 'ICE': 'ICE', 'Lyria': 'Lyria', 'TramTrain': 'Tram-train', 'Train': 'Train', 'Car à réservation': 'Car', 'Navette': 'Navette' };

/* ---------- Cache ---------- */
const fm = FileManager.local();
const cachePath = n => fm.joinPath(fm.cacheDirectory(), 'railradar-' + n);
function readCache(n) { const p = cachePath(n); return fm.fileExists(p) ? JSON.parse(fm.readString(p)) : null; }
function writeCache(n, v) { fm.writeString(cachePath(n), JSON.stringify(v)); }
async function getStations() {
  const p = cachePath('stations.json');
  const fresh = fm.fileExists(p) && (Date.now() - fm.modificationDate(p).getTime()) < 7 * 864e5;
  if (fresh) return JSON.parse(fm.readString(p));
  try { const s = await new Request(APP + 'stations.json').loadJSON(); fm.writeString(p, JSON.stringify(s)); return s; }
  catch (e) { if (fm.fileExists(p)) return JSON.parse(fm.readString(p)); throw e; }
}

/* ---------- Décodage GTFS-RT (protobuf), filtré sur le trajet ---------- */
function decodeTU(u8, keep) {
  let p = 0;
  const varint = () => { let r = 0, m = 1, b, n = 0, lo = 0; do { b = u8[p++]; if (n < 5) lo |= (b & 127) << (7 * n); r += (b & 127) * m; m *= 128; n++; } while (b & 128); return n > 8 ? (lo | 0) : r; };
  const str = (s, e) => { let out = ''; for (let i = s; i < e; i++) out += String.fromCharCode(u8[i]); try { return decodeURIComponent(escape(out)); } catch (x) { return out; } };
  function msg(end, cb) { while (p < end) { const key = varint(), f = Math.floor(key / 8), wt = key & 7; if (wt === 0) cb(f, 0, varint()); else if (wt === 2) { const len = varint(), s = p; p += len; cb(f, 2, s, s + len); } else if (wt === 1) p += 8; else if (wt === 5) p += 4; else throw new Error('protobuf'); } }
  function sub(s, e, cb) { const save = p; p = s; msg(e, cb); p = save; }
  let ts = 0; const trips = [];
  msg(u8.length, (f, t, a, b) => {
    if (f === 1 && t === 2) sub(a, b, (f2, t2, v) => { if (f2 === 3) ts = v; });
    if (f !== 2 || t !== 2) return;
    sub(a, b, (f2, t2, a2, b2) => {
      if (f2 !== 3 || t2 !== 2) return;
      const trip = { id: '', rel: 0, stops: [] };
      sub(a2, b2, (f3, t3, a3, b3) => {
        if (f3 === 4 && t3 === 0) trip.ts = a3;
        if (f3 === 1 && t3 === 2) sub(a3, b3, (f4, t4, a4, b4) => { if (f4 === 1) trip.id = str(a4, b4); if (f4 === 4) trip.rel = a4; });
        if (f3 === 2 && t3 === 2) {
          const st = { uic: '', arr: 0, dep: 0, arrDelay: 0, depDelay: 0, skipped: false };
          sub(a3, b3, (f4, t4, a4, b4) => {
            if ((f4 === 2 || f4 === 3) && t4 === 2) sub(a4, b4, (f5, t5, v) => {
              if (f5 === 1) { if (f4 === 2) st.arrDelay = v | 0; else st.depDelay = v | 0; }
              if (f5 === 2) { if (f4 === 2) st.arr = v; else st.dep = v; }
            });
            if (f4 === 4) { const id = str(a4, b4), i = id.lastIndexOf('-'); st.uic = id.slice(i + 1); if (!trip.kind) trip.kind = KIND[id.slice(0, i).replace('StopPoint:OCE', '')]; }
            if (f4 === 5) st.skipped = a4 === 1;
          });
          trip.stops.push(st);
        }
      });
      const m = /^OCESN(\d+)/.exec(trip.id); trip.num = m ? m[1] : '';
      trip.kind = trip.kind || 'Train';
      if (keep(trip)) trips.push(trip);
    });
  });
  return { ts, trips };
}

/* ---------- Favoris ---------- */
function parseFavs(param, stations) {
  const byKey = new Map(); // nom normalisé -> { name, uics:Set }
  for (const s of stations) { const k = norm(s[1]); if (!byKey.has(k)) byKey.set(k, { name: s[1], uics: new Set(), big: 0, lat: s[2], lon: s[3] }); const v = byKey.get(k); v.uics.add(s[0]); if (/A/.test(s[4] || '')) v.big = 1; }
  const best = list => list.sort((x, y) => y.big - x.big || x.name.length - y.name.length)[0] || null;
  const find = q => { const k = norm(q); if (!k) return null; if (byKey.has(k)) return byKey.get(k); const all = Array.from(byKey.entries()); return best(all.filter(e => e[0].startsWith(k)).map(e => e[1])) || best(all.filter(e => e[0].includes(k)).map(e => e[1])); };
  return param.split(/[;\n]/).map(x => x.split('|')[0].trim()).filter(x => x && !/^tomtom\s*[:=]/i.test(x)).slice(0, 8).map(raw => {
    const m = /\s*@\s*(\d{1,2})\s*h?\s*$/i.exec(raw), at = m ? Math.min(23, +m[1]) : 0, x = m ? raw.slice(0, m.index).trim() : raw;
    const f = parseOne(x); f.at = at; return f;
  });
  function parseOne(x) {
    if (/^\d{3,6}$/.test(x)) return { type: 'train', num: x, name: 'Train ' + x };
    const parts = x.split(/\s*(?:>|→|->)\s*/);
    if (parts.length === 2) { const a = find(parts[0]), b = find(parts[1]); return a && b ? { type: 'route', a, b, name: a.name + ' → ' + b.name } : { type: 'bad', name: x }; }
    const s = find(x); return s ? { type: 'station', s, name: s.name } : { type: 'bad', name: x };
  }
}
function departures(trips, from, to, now) {
  const out = [];
  for (const t of trips) {
    const i = t.stops.findIndex(s => from.uics.has(s.uic)); if (i < 0) continue;
    const j = t.stops.findIndex((s, k) => k > i && to.uics.has(s.uic)); if (j < 0) continue;
    const A = t.stops[i], B = t.stops[j];
    const dep = A.dep || A.arr, arr = B.arr || B.dep, dDelay = A.dep ? A.depDelay : A.arrDelay, aDelay = B.arr ? B.arrDelay : B.depDelay;
    const canceled = t.rel === 3 || A.skipped || B.skipped;
    const d = { num: t.num, kind: t.kind, dep, arr, depSch: dep - dDelay, arrSch: arr - aDelay, dDelay, aDelay, canceled };
    if ((d.dep >= now - 60 || (canceled && d.depSch >= now - 60)) && d.depSch <= now + 6 * 3600) out.push(d);
  }
  return out.sort((x, y) => x.depSch - y.depSch);
}
function verdict(list, now) {
  const real = list.filter(d => !d.canceled), first = list[0], firstReal = real[0];
  if (!first) return { st: 'unknown', big: 'Aucun train à l’horizon.', sub: 'Pas de train direct dans les 6 h.', short: 'Aucun train direct' };
  if (first.canceled) return { st: 'major', big: `Le ${hhmm(first.depSch)} est supprimé.`, sub: firstReal ? `Plan B : ${hhmm(firstReal.dep)}${firstReal.v ? ' voie ' + firstReal.v : ''}, ${inMin(firstReal.dep - now)} · arrivée ${hhmm(firstReal.arr)}` : 'Aucun autre train direct dans les prochaines heures.', short: firstReal ? `${hhmm(first.depSch)} supprimé · plan B ${hhmm(firstReal.dep)}` : `${hhmm(first.depSch)} supprimé`, tiny: `${hhmm(first.depSch)} supprimé.`, tinySub: firstReal ? `Plan B : ${hhmm(firstReal.dep)}${firstReal.v ? ' voie ' + firstReal.v : ''}, arrivée ${hhmm(firstReal.arr)}` : 'Pas d’autre train direct' };
  const late = Math.max(first.dDelay, first.aDelay);
  if (late >= 300) {
    const fastest = real.slice(0, 4).sort((x, y) => x.arr - y.arr)[0];
    const alt = fastest && fastest.num !== first.num && fastest.arr < first.arr ? ` · le ${hhmm(fastest.depSch)} arrive avant (${hhmm(fastest.arr)})` : '';
    return { st: first.aDelay >= 1800 ? 'major' : 'delay', big: `Le ${hhmm(first.depSch)} a ${mins(late)} min de retard.`, sub: `Part ${hhmm(first.dep)}${first.v ? ' voie ' + first.v : ''} · arrivée ${hhmm(first.arr)}${alt}`, short: `${hhmm(first.depSch)} +${mins(late)} min`, tiny: `${hhmm(first.depSch)} +${mins(late)} min`, tinySub: `Arrivée ${hhmm(first.arr)}` };
  }
  const fv = first.v ? ` voie ${first.v}` : '';
  return { st: 'ok', big: 'Tout roule.', sub: `Prochain ${hhmm(first.dep)}${fv}, ${inMin(first.dep - now)} · arrivée ${hhmm(first.arr)}`, short: `Prochain ${hhmm(first.dep)}${fv} · arr. ${hhmm(first.arr)}` };
}
/* Le flux temps réel recopie parfois sur tout le trajet un retard annoncé au départ, alors que les écrans
   en gare montrent ensuite le train à l'heure. Le robot RailRadar publie alors les retards des écrans ; on les
   applique seulement si le flux n'a rien appris de nouveau sur ce train depuis. */
function fixDelays(trips, fix) {
  if (!fix) return;
  for (const t of trips) {
    const f = fix[t.num]; if (!f || (t.ts && t.ts > f.t)) continue;
    for (const s of t.stops) { const d = f.d[s.uic]; if (!d) continue;
      if (s.arr) { s.arr += d[0] - s.arrDelay; s.arrDelay = d[0]; }
      if (s.dep) { s.dep += d[1] - s.depDelay; s.depDelay = d[1]; } }
  }
}
/* Voies (écrans en gare SNCF) et routes (Bison Futé), relevées toutes les 10 min par le robot RailRadar */
let PLAT = {}, ROAD = null;
const voieOf = (num, st) => { const m = PLAT[num]; if (!m) return ''; for (const u of st.uics) if (m[u]) return m[u]; return ''; };
const RR = { 'Bouchon': 5, 'Accident ou véhicule arrêté': 5, 'Voie fermée': 4, 'Obstacle': 3 };
function roadNear(st, km = 15) {
  if (!ROAD || st.lat == null) return [];
  const d = (a, b) => 111.2 * Math.hypot(st.lat - a, (st.lon - b) * Math.cos(st.lat * Math.PI / 180));
  const jams = new Map(), out = [];
  for (const [a, b, x, r] of ROAD.states || []) { const dd = d(a, b); if (dd > km) continue; const j = jams.get(r) || { k: 'Trafic dense', r: r || 'route', d: dd, sev: 3, n: 0 }; j.n++; if (x === 'c') { j.k = 'Saturé'; j.sev = 4; } j.d = Math.min(j.d, dd); jams.set(r, j); }
  out.push(...jams.values());
  const seen = new Set();
  for (const e of ROAD.events || []) { if (!RR[e.k]) continue; const dd = d(e.lat, e.lon); if (dd > km || seen.has(e.k + e.r)) continue; seen.add(e.k + e.r); out.push({ k: e.k === 'Accident ou véhicule arrêté' ? 'Accident' : e.k, r: e.r || 'route', d: dd, sev: RR[e.k], c: cleanC(e.c), since: e.s }); }
  return out;
}
// Les commentaires Bison Futé sont écrits pour les agents des routes : on garde le lieu lisible et on jette les références internes.
function cleanC(c) {
  let x = String(c || '').split('\n')[0].replace(/^Point particulier\s*:\s*/i, '').replace(/^d[ée]but\s*:\s*/i, '').replace(/,?\s*fin\s*:.*$/i, '').trim();
  const m = /situ[ée]e?\s+[\d\s]+m\s+.*?\bde\s+(.+)$/i.exec(x);
  if (m) x = /^[\d\s()-]+$/.test(m[1]) ? '' : 'près de ' + m[1].replace(/\s*\(.*$/, '');
  if (/^(arr[êe]t[ée]|A-\d|\w+-\d+-)/i.test(x) || x.length > 70) x = '';
  return x;
}
const sinceTxt = s => { if (!s) return ''; const t = Date.parse(s); return t && Date.now() - t < 20 * 3600e3 && t <= Date.now() ? 'depuis ' + hhmm(t / 1000) : ''; };
/* TomTom (clé personnelle, facultative) : toutes les routes et rues. Résultat gardé 30 min pour ménager le quota gratuit. */
const TT_CAT = { 1: 'Accident', 3: 'Danger', 5: 'Verglas', 6: 'Bouchon', 7: 'Voie fermée', 8: 'Route fermée', 9: 'Travaux', 11: 'Inondation', 14: 'Véhicule en panne' };
async function tomtom(key, st) {
  if (!key || st.lat == null) return [];
  const cp = cachePath('tt-' + norm(st.name).replace(/\W+/g, '-') + '.json');
  if (fm.fileExists(cp) && Date.now() - fm.modificationDate(cp).getTime() < 30 * 60000) return JSON.parse(fm.readString(cp));
  const bbox = [st.lon - 0.11, st.lat - 0.08, st.lon + 0.11, st.lat + 0.08].map(v => v.toFixed(4)).join(',');
  const fields = '{incidents{geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,delay,roadNumbers,from,to,length}}}';
  try {
    const r = new Request(`https://api.tomtom.com/traffic/services/5/incidentDetails?key=${encodeURIComponent(key)}&bbox=${bbox}&fields=${encodeURIComponent(fields)}&language=fr-FR`); r.timeoutInterval = 10;
    const j = await r.loadJSON();
    const out = (j.incidents || []).map(i => { const p = i.properties || {}, g = i.geometry || {}, c = g.type === 'Point' ? g.coordinates : (g.coordinates || [])[Math.floor((g.coordinates || []).length / 2)] || [st.lon, st.lat];
      return { k: TT_CAT[p.iconCategory] || '', r: (p.roadNumbers || [])[0] || p.from || 'route', from: p.from || '', to: p.to || '', len: p.length || 0, d: 111.2 * Math.hypot(st.lat - c[1], (st.lon - c[0]) * Math.cos(st.lat * Math.PI / 180)), delay: p.delay || 0, sev: (p.magnitudeOfDelay === 4 ? 3 : p.magnitudeOfDelay || 0) + (p.iconCategory === 1 || p.iconCategory === 8 ? 2 : 0) }; })
      .filter(x => x.k && (x.sev >= 2 || x.delay >= 180));
    fm.writeString(cp, JSON.stringify(out)); return out;
  } catch (e) { return fm.fileExists(cp) ? JSON.parse(fm.readString(cp)) : []; }
}
// Une alerte routière en clair : quoi et où (titre), puis le détail concret (tronçon, longueur, distance à la gare).
const km1 = m => m >= 950 ? (m / 1000).toFixed(1).replace('.0', '').replace('.', ',') + ' km' : Math.round(m / 50) * 50 + ' m';
const roadLine = x => {
  const sur = /^[ANDM]\d/.test(x.r) ? (/^A/.test(x.r) ? 'l’' : 'la ') + x.r : x.r;
  const t = `${x.k} ${/^(l’|la )/.test(sur) ? 'sur ' : '· '}${sur}${x.delay >= 60 ? ` · +${Math.round(x.delay / 60)} min` : ''}`;
  const where = x.from && x.to && x.from !== x.to ? `${x.from} → ${x.to}` : x.c ? x.c : x.n ? `${x.n} point${x.n > 1 ? 's' : ''} de mesure` : '';
  const bits = [where, x.len >= 300 ? km1(x.len) + ' touchés' : '', sinceTxt(x.since), `à ${Math.max(1, Math.round(x.d))} km de la gare`].filter(Boolean);
  return { t, d: bits.join(' · '), sev: x.sev };
};
const rowOf = d => {
  const late = Math.max(d.dDelay, d.aDelay);
  return { t: hhmm(d.depSch), v: d.v || '', x: d.canceled, st: d.canceled ? 'major' : late >= 300 ? (d.aDelay >= 1800 ? 'major' : 'delay') : 'ok', note: d.canceled ? 'SUPPRIMÉ' : late >= 60 ? `+${mins(late)} MIN` : 'À L’HEURE', arr: d.canceled ? '—' : `arr. ${hhmm(d.arr)}`, k: `${d.kind} ${d.num}` };
};
function evaluate(f, trips, now, names) {
  if (f.type === 'bad') return { name: f.name, kind: '?', st: 'unknown', short: 'Introuvable' };
  if (f.type === 'route') {
    const list = departures(trips, f.a, f.b, now); list.forEach(d => { d.v = voieOf(d.num, f.a); });
    const v = verdict(list, now);
    return { name: f.name, from: f.a.name, to: f.b.name, kind: 'Trajet', at: f.at, firstDep: list.length ? list[0].depSch : 0, st: v.st, big: v.big, sub: v.sub, short: v.short, tiny: v.tiny, tinySub: v.tinySub, arrSt: { name: f.b.name, lat: f.b.lat, lon: f.b.lon }, firstArr: list.length ? list[0].arr : 0, rows: list.slice(0, 4).map(rowOf) };
  }
  if (f.type === 'train') {
    const t = trips.find(x => x.num === f.num);
    if (!t) return { name: f.name, kind: 'Train', st: 'unknown', short: 'Ne circule pas aujourd’hui' };
    const next = t.stops.find(s => (s.dep || s.arr) >= now) || t.stops[t.stops.length - 1];
    const d = Math.max(next.depDelay, next.arrDelay), dest = names.get(t.stops[t.stops.length - 1].uic) || '';
    const st = t.rel === 3 ? 'major' : d >= 1800 ? 'major' : d >= 300 ? 'delay' : 'ok';
    return { name: `${t.kind} ${f.num} → ${dest}`, kind: 'Train', st, short: t.rel === 3 ? 'Supprimé' : d >= 60 ? `+${mins(d)} min` : 'À l’heure', big: t.rel === 3 ? `Le ${f.num} est supprimé.` : `Le ${f.num} a ${mins(d)} min de retard.`, sub: `Train vers ${dest}.` };
  }
  let n = 0, late = 0, canc = 0;
  for (const t of trips) t.stops.forEach(s => { const tt = s.dep || s.arr; if (!f.s.uics.has(s.uic) || tt < now - 600 || tt > now + 3 * 3600) return; n++; if (t.rel === 3 || s.skipped) canc++; else if (Math.max(s.depDelay, s.arrDelay) >= 300) late++; });
  const st = canc >= 2 ? 'major' : (canc || late) ? 'delay' : n ? 'ok' : 'unknown';
  return { name: f.name, kind: 'Gare', st, short: canc ? `${canc} suppr. · ${late} en retard` : late ? `${late} en retard sur ${n}` : n ? `${n} passages, à l’heure` : 'Aucun passage', big: `${f.name} : ${canc ? canc + ' suppression' + (canc > 1 ? 's' : '') : late + ' train' + (late > 1 ? 's' : '') + ' en retard'}.`, sub: `Sur ${n} passages dans les 3 h.` };
}

/* ---------- Données ---------- */
async function loadData() {
  const stations = await getStations();
  const favs = parseFavs(PARAM, stations);
  if (!favs.length || favs.every(f => f.type === 'bad')) return { error: 'Indiquez vos favoris, par exemple : Givors > Lyon Part Dieu; Lyon Part Dieu > Givors' };
  const watch = new Set(), nums = new Set();
  favs.forEach(f => { if (f.s) f.s.uics.forEach(u => watch.add(u)); if (f.a) { f.a.uics.forEach(u => watch.add(u)); f.b.uics.forEach(u => watch.add(u)); } if (f.num) nums.add(f.num); });
  const req = new Request(FEED); req.timeoutInterval = 25;
  const data = await req.load();
  const u8 = Uint8Array.from(data.getBytes());
  const { ts, trips } = decodeTU(u8, t => nums.has(t.num) || t.stops.some(s => watch.has(s.uic)));
  const now = Date.now() / 1000, names = new Map(stations.map(s => [s[0], s[1]]));
  const DATA = 'https://raw.githubusercontent.com/bdaurat/railradar/data/';
  const side = async n => { try { const r = new Request(DATA + n); r.timeoutInterval = 10; return await r.loadJSON(); } catch (e) { return null; } };
  const [pl, rd] = await Promise.all([side('platforms.json'), side('road.json')]);
  PLAT = (pl && pl.p) || {}; ROAD = rd;
  fixDelays(trips, pl && pl.c);
  const items = favs.map(f => evaluate(f, trips, now, names));
  // Trajet de l'heure : celui dont l'heure de bascule (« @16 ») est la plus récente déjà passée.
  const hour = new Date(now * 1000).getHours(), routes = items.filter(x => x.kind === 'Trajet');
  const active = routes.filter(x => x.at <= hour).sort((a, b) => b.at - a.at)[0] || routes.slice().sort((a, b) => a.at - b.at)[0];
  // Un souci compte s'il touche le trajet de l'heure, un train suivi, ou un autre trajet dans les 2 h.
  // Les gares très fréquentées ont presque toujours un retard quelque part : elles ne déclenchent pas le bandeau.
  const hit = items.filter(x => x.kind !== 'Gare' && (x.st === 'delay' || x.st === 'major') && (x === active || x.kind === 'Train' || (x.firstDep && x.firstDep - now <= 2 * 3600)))
    .sort((a, b) => (b === active) - (a === active) || RANK[b.st] - RANK[a.st]);
  const focus = hit[0] || active || items[0];
  // Route autour de la gare d'arrivée du trajet mis en avant : Bison Futé + TomTom si une clé est donnée (« tomtom:CLÉ » dans le paramètre)
  if (focus && focus.arrSt) {
    const km = (/tomtom\s*[:=]\s*([\w-]+)/i.exec(PARAM) || [])[1];
    const soon = focus.firstArr && focus.firstArr - now < 3 * 3600;
    const tt = km && soon ? await tomtom(km, focus.arrSt) : [];
    focus.road = !ROAD && !tt.length ? null : [...tt, ...roadNear(focus.arrSt)].sort((a, b) => b.sev - a.sev || (b.delay || 0) - (a.delay || 0) || a.d - b.d)
      .filter((x, i, l) => l.findIndex(y => y.r === x.r && y.k.slice(0, 4) === x.k.slice(0, 4)) === i).slice(0, 3).map(roadLine);
    if (ROAD && ROAD.updated) focus.roadAt = 'relevé ' + hhmm(tt.length ? now : ROAD.updated);
  }
  const res = { ts: ts || Math.floor(now), items, focus: items.indexOf(focus), hit: hit.length };
  writeCache('last3.json', res);
  return res;
}

/* ---------- Rendu ---------- */
async function logo() {
  const p = cachePath('icon.png');
  if (fm.fileExists(p)) return fm.readImage(p);
  try { const img = await new Request(APP + 'icon-180.png').loadImage(); fm.writeImage(p, img); return img; } catch (e) { return null; }
}
function sym(name, color, size) { const s = SFSymbol.named(name); s.applyFont(Font.systemFont(size)); const i = s.image; return { i, color }; }
function addSym(stack, name, color, size) { const x = sym(name, color, size); const w = stack.addImage(x.i); w.tintColor = color; w.imageSize = new Size(size, size); return w; }
function text(stack, t, font, color, lines) { const x = stack.addText(t); x.font = font; x.textColor = color; if (lines) x.lineLimit = lines; return x; }

/* Police condensée intégrée à iOS, proche de l'app */
// Dans Scriptable, une police nommée se crée avec new Font(nom, taille) ; repli sur la police système si besoin.
const cond = (size, w) => { try { return new Font(w === 'b' ? 'AvenirNextCondensed-Bold' : 'AvenirNextCondensed-Heavy', size); } catch (e) { return Font.heavySystemFont(size); } };
const up = s => s.toLocaleUpperCase('fr-FR');
const short = n => n.length > 16 ? n.replace(/^(.{0,15}\S*).*/, '$1') : n;

function band(w, st, big, sub, family) {
  const b = w.addStack(); b.layoutVertically(); b.backgroundColor = COL[st] || COL.unknown; b.cornerRadius = family === 'small' ? 14 : 16;
  b.setPadding(family === 'small' ? 10 : 12, 14, family === 'small' ? 10 : 12, 14);
  const r1 = b.addStack(); const t = text(r1, big, cond(family === 'small' ? 22 : family === 'large' ? 30 : 25), COL.onStatus, 2); t.minimumScaleFactor = 0.6; r1.addSpacer();
  if (sub) { b.addSpacer(2); text(b, sub, Font.mediumSystemFont(family === 'small' ? 11 : 12), COL.onStatusSoft, family === 'small' ? 3 : 2); }
  return b;
}
function centered(stack, t, font, color) { const h = stack.addStack(); h.addSpacer(); text(h, t, font, color, 1); h.addSpacer(); }
function boardRow(w, r, next) {
  const row = w.addStack(); row.centerAlignContent(); row.spacing = 8; row.setPadding(4, 0, 4, 0);
  const bar = row.addStack(); bar.size = new Size(3, 26); bar.cornerRadius = 2; bar.backgroundColor = next ? COL.brand : new Color('#000000', 0);
  const tc = row.addStack(); tc.size = new Size(62, 0); text(tc, r.t, cond(24), r.x ? COL.faint : COL.ink, 1);
  const mid = row.addStack(); mid.layoutVertically();
  text(mid, r.arr, Font.semiboldSystemFont(12), COL.ink, 1);
  text(mid, r.k, Font.mediumMonospacedSystemFont(10), COL.muted, 1);
  row.addSpacer();
  const vb = row.addStack(); vb.layoutVertically(); vb.size = new Size(30, 30); vb.centerAlignContent();
  if (r.v) { centered(vb, 'VOIE', Font.boldMonospacedSystemFont(7), COL.faint); centered(vb, r.v, cond(18), COL.ink); }
  const sc = row.addStack(); sc.size = new Size(70, 0); sc.addSpacer(); text(sc, r.note, Font.boldMonospacedSystemFont(10), COL[r.st], 1);
}
async function build(res, family, err) {
  const w = new ListWidget();
  w.backgroundColor = COL.bg; w.url = APP + '#accueil';
  w.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  const pad = family === 'small' ? 12 : 14; w.setPadding(pad, pad, pad, pad);

  if (!res || res.error) {
    const h = w.addStack(); const img = await logo(); if (img) { const li = h.addImage(img); li.imageSize = new Size(16, 16); li.cornerRadius = 4; h.addSpacer(6); }
    text(h, 'RailRadar', Font.boldRoundedSystemFont(13), COL.ink); w.addSpacer();
    text(w, res ? 'Favoris à régler' : 'Flux indisponible', cond(20), COL.ink);
    text(w, res ? res.error : 'Réessai automatique bientôt.', Font.systemFont(12), COL.muted, 3);
    return w;
  }
  const items = res.items, f = items[res.focus];
  const allOk = !res.hit;
  const others = items.filter((x, i) => i !== res.focus);

  // En-tête : le trajet mis en avant, façon titre de l'app
  const head = w.addStack(); head.centerAlignContent(); head.spacing = 6;
  if (f.from && family === 'small') { const h = text(head, `${up(short(f.from))} → ${up(short(f.to))}`, cond(14), COL.ink, 1); h.minimumScaleFactor = 0.6; }
  else if (f.from) {
    text(head, up(short(f.from)), cond(family === 'small' ? 14 : 17), COL.ink, 1);
    text(head, '→', Font.boldSystemFont(family === 'small' ? 12 : 14), COL.brand);
    text(head, up(short(f.to)), cond(family === 'small' ? 14 : 17), COL.ink, 1);
  } else text(head, up(f.name), cond(family === 'small' ? 14 : 17), COL.ink, 1);
  head.addSpacer();
  if (family !== 'small') text(head, (err ? 'Hors ligne ' : '') + hhmm(res.ts), Font.mediumMonospacedSystemFont(10), COL.faint);
  w.addSpacer(family === 'small' ? 6 : 8);

  // Bandeau : « Tout roule » si tous les favoris vont bien, sinon le problème et le plan B
  let big = f.big || 'Tout roule.', sub = f.sub || '';
  const quiet = allOk && !items.some(x => x.rows && x.rows.length);
  if (quiet) { big = 'Pas de train d’ici 6 h.'; sub = 'Le widget se met à jour tout seul : l’état de vos trajets apparaîtra avant vos premiers trains.'; }
  else if (allOk) { big = 'Tout roule.'; sub = f.rows && f.rows.length ? f.short + (items.length > 1 ? ` · ${items.length} favoris OK` : '') : `${items.length} favori${items.length > 1 ? 's' : ''}, rien à signaler.`; }
  else if (family === 'small') { big = f.tiny || big; sub = f.tinySub || f.short; }
  band(w, quiet ? 'unknown' : allOk ? 'ok' : f.st, big, sub, family);

  if (family === 'small') { w.addSpacer(); text(w, (err ? 'Hors ligne · ' : 'Màj ') + hhmm(res.ts) + (res.hit > 1 ? ` · ${res.hit} touchés` : ''), Font.mediumMonospacedSystemFont(10), COL.faint); return w; }

  w.addSpacer(6);
  const rows = (f.rows || []).slice(0, family === 'large' ? 3 : 1);
  const nextIdx = rows.findIndex(r => !r.x);
  if (family === 'medium') {
    // le prochain départ réel (le plan B s'il y a un souci), comme sur le tableau de l'app
    const r = f.rows && (allOk ? f.rows[0] : f.rows.find(x => !x.x));
    if (r) boardRow(w, r, !allOk);
  } else {
    rows.forEach((r, i) => { boardRow(w, r, i === nextIdx && !allOk); if (i < rows.length - 1) { const sep = w.addStack(); sep.size = new Size(0, 1); sep.backgroundColor = COL.line; sep.addSpacer(); } });
    if (f.road) {
      w.addSpacer(8);
      const rb = w.addStack(); rb.layoutVertically(); rb.backgroundColor = COL.well; rb.cornerRadius = 10; rb.setPadding(7, 10, 7, 10);
      const rh = rb.addStack(); text(rh, `ROUTE AUTOUR DE ${up(short(f.arrSt.name))}`, Font.boldMonospacedSystemFont(9), COL.muted, 1); rh.addSpacer();
      if (f.roadAt) text(rh, f.roadAt, Font.mediumMonospacedSystemFont(9), COL.faint, 1);
      if (!f.road.length) { rb.addSpacer(3); text(rb, 'Rien de signalé sur les grands axes.', Font.semiboldSystemFont(12), COL.ok, 1); }
      for (const l of f.road.slice(0, 2)) {
        rb.addSpacer(4);
        const tl = text(rb, l.t, Font.boldSystemFont(12), l.sev >= 4 ? COL.major : COL.delay, 1); tl.minimumScaleFactor = 0.8;
        if (l.d) { const dl = text(rb, l.d, Font.mediumSystemFont(11), COL.muted, 1); dl.minimumScaleFactor = 0.8; }
      }
    }
    const roomOthers = !f.road ? 2 : f.road.length > 1 ? 0 : 1;
    if (others.length && roomOthers) {
      w.addSpacer(8);
      text(w, 'AUTRES FAVORIS', Font.boldMonospacedSystemFont(9), COL.muted);
      w.addSpacer(2);
      for (const o of others.slice(0, roomOthers)) { const l = w.addStack(); l.centerAlignContent(); l.spacing = 6; l.setPadding(2, 0, 2, 0);
        text(l, '●', Font.systemFont(8), COL[o.st]); text(l, o.name, Font.semiboldSystemFont(12), COL.ink, 1); l.addSpacer(); text(l, o.short, Font.mediumSystemFont(11), COL.muted, 1); }
    }
  }
  w.addSpacer();
  return w;
}

/* ---------- Lancement ---------- */
if (typeof Script !== 'undefined') {
  let res = null, err = null;
  try { res = await loadData(); } catch (e) { err = e; res = readCache('last3.json'); }
  const family = config.runsInWidget ? config.widgetFamily : 'medium';
  const widget = await build(res, family, err);
  if (config.runsInWidget) Script.setWidget(widget);
  else { await widget.presentMedium(); }
  Script.complete();
}
