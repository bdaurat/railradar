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
  return param.split(/[;\n]/).map(x => x.split('|')[0].trim()).filter(Boolean).slice(0, 8).map(raw => {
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
  if (first.canceled) return { st: 'major', big: `Le ${hhmm(first.depSch)} est supprimé.`, sub: firstReal ? `Prochain départ réel : ${hhmm(firstReal.dep)}${firstReal.v ? ' voie ' + firstReal.v : ''}, ${inMin(firstReal.dep - now)}, arrivée ${hhmm(firstReal.arr)}.` : 'Aucun autre train direct dans les prochaines heures.', short: firstReal ? `${hhmm(first.depSch)} supprimé · plan B ${hhmm(firstReal.dep)}` : `${hhmm(first.depSch)} supprimé`, tiny: `${hhmm(first.depSch)} supprimé.`, tinySub: firstReal ? `Plan B : ${hhmm(firstReal.dep)}${firstReal.v ? ' voie ' + firstReal.v : ''}, arrivée ${hhmm(firstReal.arr)}` : 'Pas d’autre train direct' };
  const late = Math.max(first.dDelay, first.aDelay);
  if (late >= 300) {
    const fastest = real.slice(0, 4).sort((x, y) => x.arr - y.arr)[0];
    const alt = fastest && fastest.num !== first.num && fastest.arr < first.arr ? ` Le ${hhmm(fastest.depSch)} arrive avant, à ${hhmm(fastest.arr)}.` : '';
    return { st: first.aDelay >= 1800 ? 'major' : 'delay', big: `Le ${hhmm(first.depSch)} a ${mins(late)} min de retard.`, sub: `Départ ${hhmm(first.dep)}${first.v ? ' voie ' + first.v : ''}, arrivée ${hhmm(first.arr)} au lieu de ${hhmm(first.arrSch)}.${alt}`, short: `${hhmm(first.depSch)} +${mins(late)} min`, tiny: `${hhmm(first.depSch)} +${mins(late)} min`, tinySub: `Arrivée ${hhmm(first.arr)}` };
  }
  const fv = first.v ? ` voie ${first.v}` : '';
  return { st: 'ok', big: 'Tout roule.', sub: `Prochain train à ${hhmm(first.dep)}${fv}, ${inMin(first.dep - now)}. Arrivée ${hhmm(first.arr)}.`, short: `Prochain ${hhmm(first.dep)}${fv} · arr. ${hhmm(first.arr)}` };
}
/* Voies (écrans en gare SNCF) et routes (Bison Futé), relevées toutes les 10 min par le robot RailRadar */
let PLAT = {}, ROAD = null;
const voieOf = (num, st) => { const m = PLAT[num]; if (!m) return ''; for (const u of st.uics) if (m[u]) return m[u]; return ''; };
const RR = { 'Bouchon': 5, 'Accident ou véhicule arrêté': 5, 'Voie fermée': 4 };
function roadNear(st, km = 15) {
  if (!ROAD || st.lat == null) return 0;
  const d = (a, b) => 111.2 * Math.hypot(st.lat - a, (st.lon - b) * Math.cos(st.lat * Math.PI / 180));
  const roads = new Set();
  for (const [a, b, , r] of ROAD.states || []) if (d(a, b) <= km) roads.add('j' + r);
  for (const e of ROAD.events || []) if (RR[e.k] && d(e.lat, e.lon) <= km) roads.add('e' + e.k + e.r);
  return roads.size;
}
const rowOf = d => {
  const late = Math.max(d.dDelay, d.aDelay);
  return { t: hhmm(d.depSch), v: d.v || '', x: d.canceled, st: d.canceled ? 'major' : late >= 300 ? (d.aDelay >= 1800 ? 'major' : 'delay') : 'ok', note: d.canceled ? 'SUPPRIMÉ' : late >= 60 ? `+${mins(late)} MIN` : 'À L’HEURE', arr: d.canceled ? '—' : `arr. ${hhmm(d.arr)}`, k: `${d.kind} ${d.num}` };
};
function evaluate(f, trips, now, names) {
  if (f.type === 'bad') return { name: f.name, kind: '?', st: 'unknown', short: 'Introuvable' };
  if (f.type === 'route') {
    const list = departures(trips, f.a, f.b, now); list.forEach(d => { d.v = voieOf(d.num, f.a); });
    const v = verdict(list, now), road = roadNear(f.b);
    return { name: f.name, from: f.a.name, to: f.b.name, kind: 'Trajet', at: f.at, firstDep: list.length ? list[0].depSch : 0, st: v.st, big: v.big, sub: v.sub, short: v.short, tiny: v.tiny, tinySub: v.tinySub, road, roadAt: f.b.name, rows: list.slice(0, 4).map(rowOf) };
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
  const items = favs.map(f => evaluate(f, trips, now, names));
  // Trajet de l'heure : celui dont l'heure de bascule (« @16 ») est la plus récente déjà passée.
  const hour = new Date(now * 1000).getHours(), routes = items.filter(x => x.kind === 'Trajet');
  const active = routes.filter(x => x.at <= hour).sort((a, b) => b.at - a.at)[0] || routes.slice().sort((a, b) => a.at - b.at)[0];
  // Un souci compte s'il touche le trajet de l'heure, un train suivi, ou un autre trajet dans les 2 h.
  // Les gares très fréquentées ont presque toujours un retard quelque part : elles ne déclenchent pas le bandeau.
  const hit = items.filter(x => x.kind !== 'Gare' && (x.st === 'delay' || x.st === 'major') && (x === active || x.kind === 'Train' || (x.firstDep && x.firstDep - now <= 2 * 3600)))
    .sort((a, b) => (b === active) - (a === active) || RANK[b.st] - RANK[a.st]);
  const focus = hit[0] || active || items[0];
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
function boardRow(w, r, next) {
  const row = w.addStack(); row.centerAlignContent(); row.spacing = 10; row.setPadding(5, 0, 5, 0);
  const bar = row.addStack(); bar.size = new Size(3, 26); bar.cornerRadius = 2; bar.backgroundColor = next ? COL.brand : new Color('#000000', 0);
  const tt = text(row, r.t, cond(24), r.x ? COL.faint : COL.ink);
  const mid = row.addStack(); mid.layoutVertically();
  text(mid, r.arr, Font.semiboldSystemFont(12), COL.ink, 1);
  text(mid, r.k, Font.mediumMonospacedSystemFont(10), COL.muted, 1);
  row.addSpacer();
  if (r.v) { const vb = row.addStack(); vb.layoutVertically(); vb.centerAlignContent(); text(vb, 'VOIE', Font.boldMonospacedSystemFont(8), COL.faint); text(vb, r.v, cond(20), COL.ink); }
  text(row, r.note, Font.boldMonospacedSystemFont(11), COL[r.st], 1);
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
  const rows = (f.rows || []).slice(0, family === 'large' ? 4 : 1);
  const nextIdx = rows.findIndex(r => !r.x);
  if (family === 'medium') {
    // le prochain départ réel (le plan B s'il y a un souci), comme sur le tableau de l'app
    const r = f.rows && (allOk ? f.rows[0] : f.rows.find(x => !x.x));
    if (r) boardRow(w, r, !allOk);
  } else {
    rows.forEach((r, i) => { boardRow(w, r, i === nextIdx && !allOk); if (i < rows.length - 1) { const sep = w.addStack(); sep.size = new Size(0, 1); sep.backgroundColor = COL.line; sep.addSpacer(); } });
    if (others.length) {
      w.addSpacer(8);
      text(w, 'AUTRES FAVORIS', Font.boldMonospacedSystemFont(10), COL.muted);
      w.addSpacer(3);
      for (const o of others.slice(0, 3)) { const l = w.addStack(); l.centerAlignContent(); l.spacing = 6; l.setPadding(2, 0, 2, 0);
        text(l, '●', Font.systemFont(8), COL[o.st]); text(l, o.name, Font.semiboldSystemFont(12), COL.ink, 1); l.addSpacer(); text(l, o.short, Font.mediumSystemFont(11), COL.muted, 1); }
    }
  }
  if (f.road) { w.addSpacer(4); text(w, `Route : ${f.road} alerte${f.road > 1 ? 's' : ''} près de ${f.roadAt}`, Font.semiboldSystemFont(11), COL.delay, 1); }
  w.addSpacer();
  if (family === 'large') { const ft = w.addStack(); text(ft, 'Open data SNCF · outil indépendant', Font.systemFont(9), COL.faint); ft.addSpacer(); text(ft, 'Toucher pour ouvrir', Font.systemFont(9), COL.brand); }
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
