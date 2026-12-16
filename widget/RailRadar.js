// RailRadar — widget iPhone pour l'app Scriptable
// Données : flux GTFS-RT SNCF (open data, via transport.data.gouv.fr). Outil indépendant, non affilié à la SNCF.
//
// Favoris : appui long sur le widget > Modifier le widget > Parameter. Séparez-les par « ; ».
//   Gare :   Lyon Part Dieu
//   Trajet : Lyon Part Dieu > Grenoble
//   Train :  6194
// Exemple : Lyon Part Dieu > Grenoble; Paris Gare de Lyon; 6194

const APP = 'https://bdaurat.github.io/railradar/';
const FEED = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates';
const DEFAULT_FAVS = 'Lyon Part Dieu > Grenoble; Lyon Part Dieu; Paris Gare de Lyon';
const PARAM = (typeof args !== 'undefined' && args.widgetParameter) || DEFAULT_FAVS;

/* ---------- Couleurs RailRadar (Jour / Nuit) ---------- */
const C = (l, d) => Color.dynamic(new Color(l), new Color(d));
const COL = {
  bg: C('#FFFFFF', '#1B2130'), well: C('#F4F5F8', '#252C3E'), ink: C('#141924', '#F1F3F8'), muted: C('#525B6D', '#A9B1C4'), faint: C('#5F687A', '#8F98AD'),
  brand: C('#9B165E', '#F58BB6'),
  ok: C('#13744A', '#3DD68C'), delay: C('#8F5300', '#F5B544'), major: C('#C0222B', '#FF7A7A'), unknown: C('#525B6D', '#A9B1C4')
};
const LABEL = { ok: 'Normal', delay: 'Perturbé', major: 'Interrompu', unknown: 'Inconnu' };
const SYMBOL = { ok: 'checkmark.circle.fill', delay: 'clock.fill', major: 'minus.circle.fill', unknown: 'questionmark.circle' };
const RANK = { ok: 0, unknown: 1, delay: 2, major: 3 };
const worst = l => l.reduce((w, s) => RANK[s] > RANK[w] ? s : w, 'ok');
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim();
const hhmm = sec => { const d = new Date(sec * 1000); const df = new DateFormatter(); df.dateFormat = 'HH:mm'; return df.string(d); };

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

/* ---------- Décodage GTFS-RT (protobuf), filtré sur les favoris ---------- */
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
          const st = { uic: '', t: 0, delay: 0, skipped: false };
          sub(a3, b3, (f4, t4, a4, b4) => {
            if ((f4 === 2 || f4 === 3) && t4 === 2) sub(a4, b4, (f5, t5, v) => { if (f5 === 1) st.delay = Math.max(st.delay, v | 0); if (f5 === 2 && (f4 === 3 || !st.t)) st.t = v; });
            if (f4 === 4) { const id = str(a4, b4); st.uic = id.slice(id.lastIndexOf('-') + 1); }
            if (f4 === 5) st.skipped = a4 === 1;
          });
          trip.stops.push(st);
        }
      });
      const m = /^OCESN(\d+)/.exec(trip.id); trip.num = m ? m[1] : '';
      if (keep(trip)) trips.push(trip);
    });
  });
  return { ts, trips };
}

/* ---------- Favoris ---------- */
function parseFavs(param, stations) {
  const byKey = new Map(); // nom normalisé -> { name, uics:Set }
  for (const s of stations) { const k = norm(s[1]); if (!byKey.has(k)) byKey.set(k, { name: s[1], uics: new Set(), big: 0 }); const v = byKey.get(k); v.uics.add(s[0]); if (/A/.test(s[4] || '')) v.big = 1; }
  const best = list => list.sort((x, y) => y.big - x.big || x.name.length - y.name.length)[0] || null;
  const find = q => { const k = norm(q); if (byKey.has(k)) return byKey.get(k); const all = Array.from(byKey.entries()); return best(all.filter(e => e[0].startsWith(k)).map(e => e[1])) || best(all.filter(e => e[0].includes(k)).map(e => e[1])); };
  return param.split(/[;\n]/).map(x => x.trim()).filter(Boolean).slice(0, 6).map(x => {
    if (/^\d{3,6}$/.test(x)) return { type: 'train', num: x, name: 'Train ' + x };
    const parts = x.split(/\s*(?:>|→|->)\s*/);
    if (parts.length === 2) { const a = find(parts[0]), b = find(parts[1]); return a && b ? { type: 'route', a, b, name: a.name + ' → ' + b.name } : { type: 'bad', name: x }; }
    const s = find(x); return s ? { type: 'station', s, name: s.name } : { type: 'bad', name: x };
  });
}
function evaluate(favs, trips, now, names) {
  const nameOf = u => names.get(u) || '';
  return favs.map(f => {
    if (f.type === 'bad') return Object.assign(f, { status: 'unknown', note: 'Introuvable' });
    if (f.type === 'train') {
      const t = trips.find(x => x.num === f.num);
      if (!t) return Object.assign(f, { status: 'unknown', note: 'Pas de circulation' });
      const next = t.stops.find(s => s.t >= now) || t.stops[t.stops.length - 1] || { delay: 0 };
      const dest = nameOf(t.stops[t.stops.length - 1].uic);
      const st = t.rel === 3 ? 'major' : next.delay >= 1800 ? 'major' : next.delay >= 300 ? 'delay' : 'ok';
      return Object.assign(f, { status: st, note: t.rel === 3 ? 'Supprimé' : next.delay >= 60 ? `+${Math.round(next.delay / 60)} min` : 'À l’heure', name: `${f.num} → ${dest}` });
    }
    if (f.type === 'station') {
      let n = 0, late = 0, canc = 0;
      for (const t of trips) t.stops.forEach(s => { if (!f.s.uics.has(s.uic) || s.t < now - 1800 || s.t > now + 3 * 3600) return; n++; if (t.rel === 3 || s.skipped) canc++; else if (s.delay >= 300) late++; });
      const st = canc >= 2 ? 'major' : (canc || late) ? 'delay' : n ? 'ok' : 'unknown';
      return Object.assign(f, { status: st, note: canc ? `${canc} suppr. · ${late} retard` : late ? `${late} en retard / ${n}` : n ? 'À l’heure' : 'Aucun train' });
    }
    let n = 0, late = 0, canc = 0, worstDelay = 0;
    for (const t of trips) {
      const i = t.stops.findIndex(s => f.a.uics.has(s.uic)); if (i < 0) continue;
      const j = t.stops.findIndex((s, k) => k > i && f.b.uics.has(s.uic)); if (j < 0) continue;
      if (t.stops[i].t < now - 1800 || t.stops[i].t > now + 6 * 3600) continue;
      n++; const d = t.stops[j].delay;
      if (t.rel === 3 || t.stops[i].skipped || t.stops[j].skipped) canc++; else if (d >= 300) { late++; worstDelay = Math.max(worstDelay, d); }
    }
    const st = canc ? 'major' : worstDelay >= 1800 ? 'major' : late ? 'delay' : n ? 'ok' : 'unknown';
    return Object.assign(f, { status: st, note: canc ? `${canc} suppr.` : late ? `${late} en retard` : n ? `${n} trains à l’heure` : 'Aucun train direct' });
  });
}

/* ---------- Données ---------- */
async function loadData() {
  const stations = await getStations();
  const favs = parseFavs(PARAM, stations);
  const watch = new Set(); const nums = new Set();
  favs.forEach(f => { if (f.s) f.s.uics.forEach(u => watch.add(u)); if (f.a) { f.a.uics.forEach(u => watch.add(u)); f.b.uics.forEach(u => watch.add(u)); } if (f.num) nums.add(f.num); });
  const req = new Request(FEED); req.timeoutInterval = 25;
  const data = await req.load();
  const u8 = Uint8Array.from(data.getBytes());
  const { ts, trips } = decodeTU(u8, t => nums.has(t.num) || t.stops.some(s => watch.has(s.uic)));
  const names = new Map(stations.map(s => [s[0], s[1]]));
  const rows = evaluate(favs, trips, Date.now() / 1000, names).map(r => ({ name: r.name, status: r.status, note: r.note }));
  const res = { ts: ts || Math.floor(Date.now() / 1000), rows, live: true };
  writeCache('last.json', res);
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

async function build(res, family, err) {
  const w = new ListWidget();
  w.backgroundColor = COL.bg; w.url = APP + '#accueil';
  w.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  const pad = family === 'small' ? 14 : 16; w.setPadding(pad, pad, pad, pad);
  const rows = res ? res.rows : [];
  const hit = rows.filter(r => r.status === 'delay' || r.status === 'major').sort((a, b) => RANK[b.status] - RANK[a.status]);
  const g = rows.length ? worst(rows.map(r => r.status === 'unknown' ? 'ok' : r.status)) : 'unknown';

  const head = w.addStack(); head.centerAlignContent(); head.spacing = 6;
  const img = await logo(); if (img) { const li = head.addImage(img); li.imageSize = new Size(18, 18); li.cornerRadius = 5; }
  text(head, 'RailRadar', Font.boldRoundedSystemFont(13), COL.ink);
  head.addSpacer();
  if (family !== 'small') text(head, res ? (err ? 'Hors ligne · ' : '') + 'Màj ' + hhmm(res.ts) : '', Font.mediumMonospacedSystemFont(11), COL.faint);
  w.addSpacer(family === 'small' ? 8 : 10);

  if (!res) { text(w, 'Flux indisponible', Font.boldSystemFont(15), COL.ink); text(w, 'Réessai automatique bientôt.', Font.systemFont(12), COL.muted); return w; }

  const line = w.addStack(); line.centerAlignContent(); line.spacing = 5;
  addSym(line, SYMBOL[g], COL[g], family === 'small' ? 13 : 14);
  text(line, LABEL[g], Font.semiboldSystemFont(family === 'small' ? 12 : 13), COL[g]);

  if (family === 'small') {
    w.addSpacer();
    const big = w.addStack(); big.bottomAlignContent(); big.spacing = 5;
    text(big, String(hit.length), Font.boldRoundedSystemFont(38), COL.ink);
    text(big, hit.length > 1 ? 'favoris\ntouchés' : 'favori\ntouché', Font.mediumSystemFont(11), COL.muted, 2);
    w.addSpacer(4);
    const top = hit[0] || rows[0];
    if (top) text(w, top.name, Font.semiboldSystemFont(11), COL.muted, 1);
    text(w, 'Màj ' + hhmm(res.ts), Font.mediumMonospacedSystemFont(10), COL.faint);
    return w;
  }

  const head2 = { ok: 'Trafic normal sur vos favoris', delay: 'Trafic perturbé sur vos favoris', major: 'Perturbation importante', unknown: 'Pas de données sur vos favoris' }[g];
  w.addSpacer(3);
  text(w, head2, Font.boldSystemFont(family === 'large' ? 17 : 15), COL.ink, 1);
  w.addSpacer(family === 'large' ? 12 : 8);

  const max = family === 'large' ? 6 : 3;
  const shown = rows.slice().sort((a, b) => RANK[b.status] - RANK[a.status]).slice(0, max);
  for (const r of shown) {
    const row = w.addStack(); row.centerAlignContent(); row.spacing = 8;
    if (family === 'large') { row.backgroundColor = COL.well; row.cornerRadius = 12; row.setPadding(8, 10, 8, 10); }
    addSym(row, SYMBOL[r.status], COL[r.status], 12);
    text(row, r.name, Font.semiboldSystemFont(12), COL.ink, 1);
    row.addSpacer();
    text(row, r.note, Font.mediumSystemFont(11), COL.muted, 1);
    w.addSpacer(family === 'large' ? 6 : 4);
  }
  w.addSpacer();
  if (family === 'large') { const f = w.addStack(); text(f, 'Open data SNCF · outil indépendant', Font.systemFont(10), COL.faint); f.addSpacer(); text(f, 'Toucher pour ouvrir', Font.systemFont(10), COL.brand); }
  return w;
}

/* ---------- Lancement ---------- */
let res = null, err = null;
try { res = await loadData(); } catch (e) { err = e; res = readCache('last.json'); }
const family = config.runsInWidget ? config.widgetFamily : 'medium';
const widget = await build(res, family, err);
if (config.runsInWidget) Script.setWidget(widget);
else { await widget.presentMedium(); }
Script.complete();
