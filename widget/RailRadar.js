// RailRadar — widget iPhone pour l'app Scriptable
// Données : flux GTFS-RT SNCF (open data, via transport.data.gouv.fr). Outil indépendant, non affilié à la SNCF.
//
// Votre trajet : appui long sur le widget > Modifier le widget > Parameter.
//   Lyon Part Dieu > Grenoble | 13
// Le widget affiche l'aller, puis le retour à partir de 13 h (« | 13 »). Sans « | 13 », toujours le même sens.
// Tout va bien : prochain départ. Train supprimé ou en retard : il bascule sur le prochain départ réel (plan B).

const APP = 'https://bdaurat.github.io/railradar/';
const FEED = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates';
const DEFAULT_PARAM = 'Lyon Part Dieu > Grenoble | 13';
const PARAM = (typeof args !== 'undefined' && args.widgetParameter) || DEFAULT_PARAM;

/* ---------- Couleurs RailRadar (Jour / Nuit) ---------- */
const C = (l, d) => Color.dynamic(new Color(l), new Color(d));
const COL = typeof Color === 'undefined' ? {} : {
  bg: C('#FFFFFF', '#161C2A'), well: C('#F4F2ED', '#1E2536'), ink: C('#141924', '#F1F3F8'), muted: C('#525B6D', '#A9B1C4'), faint: C('#5F687A', '#8F98AD'),
  brand: C('#9B165E', '#F58BB6'),
  ok: C('#13744A', '#3DD68C'), delay: C('#8F5300', '#F5B544'), major: C('#C0222B', '#FF7A7A'), unknown: C('#525B6D', '#A9B1C4'),
  onStatus: C('#FFFFFF', '#0E121C'), onStatusSoft: Color.dynamic(new Color('#FFFFFF', 0.85), new Color('#0E121C', 0.8))
};
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim();
const hhmm = sec => { const d = new Date(sec * 1000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const mins = s => Math.round(s / 60);
const inMin = s => { const m = Math.max(0, Math.round(s / 60)); return m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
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

/* ---------- Trajet ---------- */
function parseParam(param, stations) {
  const byKey = new Map(); // nom normalisé -> { name, uics:Set }
  for (const s of stations) { const k = norm(s[1]); if (!byKey.has(k)) byKey.set(k, { name: s[1], uics: new Set(), big: 0 }); const v = byKey.get(k); v.uics.add(s[0]); if (/A/.test(s[4] || '')) v.big = 1; }
  const best = list => list.sort((x, y) => y.big - x.big || x.name.length - y.name.length)[0] || null;
  const find = q => { const k = norm(q); if (byKey.has(k)) return byKey.get(k); const all = Array.from(byKey.entries()); return best(all.filter(e => e[0].startsWith(k)).map(e => e[1])) || best(all.filter(e => e[0].includes(k)).map(e => e[1])); };
  // Compatible avec l'ancien format « Gare; A > B; 6194 » : on prend le premier trajet.
  const seg = param.split(/[;\n]/).map(x => x.trim()).find(x => /(>|→|->)/.test(x));
  if (!seg) return { error: 'Indiquez votre trajet, par exemple : Lyon Part Dieu > Grenoble | 13' };
  const [route, sw] = seg.split('|').map(x => x.trim());
  const parts = route.split(/\s*(?:>|→|->)\s*/);
  const a = find(parts[0]), b = find(parts[1] || '');
  if (!a || !b) return { error: `Gare introuvable : ${!a ? parts[0] : parts[1]}` };
  const switchAt = sw && /^\d{1,2}/.test(sw) ? parseInt(sw, 10) : null;
  return { a, b, switchAt };
}
function direction(tj, now) {
  const back = tj.switchAt != null && new Date(now * 1000).getHours() >= tj.switchAt;
  return back ? { from: tj.b, to: tj.a, back: true } : { from: tj.a, to: tj.b, back: false };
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
  if (!first) return { st: 'unknown', big: 'Aucun train', sub: 'Pas de train direct dans les 6 h à venir.', list };
  if (first.canceled) return { st: 'major', big: `${hhmm(first.depSch)} supprimé`, sub: firstReal ? `Plan B : ${hhmm(firstReal.dep)}, arrivée ${hhmm(firstReal.arr)}` : 'Pas d’autre train direct', next: firstReal, list };
  const late = Math.max(first.dDelay, first.aDelay);
  if (late >= 300) {
    const fastest = real.slice(0, 4).sort((x, y) => x.arr - y.arr)[0];
    const alt = fastest && fastest.num !== first.num && fastest.arr < first.arr ? fastest : null;
    return { st: first.aDelay >= 1800 ? 'major' : 'delay', big: `${hhmm(first.depSch)} +${mins(late)} min`, sub: alt ? `Plus rapide : ${hhmm(alt.dep)}, arrivée ${hhmm(alt.arr)}` : `Départ ${hhmm(first.dep)}, arrivée ${hhmm(first.arr)}`, next: alt || first, list };
  }
  return { st: 'ok', big: 'Tout roule', sub: `${hhmm(first.dep)} ${inMin(first.dep - now)} · arrivée ${hhmm(first.arr)}`, next: first, list };
}

/* ---------- Données ---------- */
async function loadData() {
  const stations = await getStations();
  const tj = parseParam(PARAM, stations);
  if (tj.error) return { error: tj.error };
  const now = Date.now() / 1000, dir = direction(tj, now);
  const watch = new Set([...tj.a.uics, ...tj.b.uics]);
  const req = new Request(FEED); req.timeoutInterval = 25;
  const data = await req.load();
  const u8 = Uint8Array.from(data.getBytes());
  const { ts, trips } = decodeTU(u8, t => t.stops.some(s => watch.has(s.uic)));
  const v = verdict(departures(trips, dir.from, dir.to, now), now);
  const res = { ts: ts || Math.floor(now), from: dir.from.name, to: dir.to.name, back: dir.back, st: v.st, big: v.big, sub: v.sub,
    rows: v.list.slice(0, 5).map(d => ({ t: hhmm(d.depSch), st: d.canceled ? 'major' : Math.max(d.dDelay, d.aDelay) >= 300 ? (d.aDelay >= 1800 ? 'major' : 'delay') : 'ok', note: d.canceled ? 'Supprimé' : Math.max(d.dDelay, d.aDelay) >= 60 ? `+${mins(Math.max(d.dDelay, d.aDelay))} min` : 'À l’heure', arr: d.canceled ? '' : hhmm(d.arr), k: `${d.kind} ${d.num}` })) };
  writeCache('last2.json', res);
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

const short = n => n.length > 18 ? n.split(/[ -]/)[0] : n;
async function build(res, family, err) {
  const w = new ListWidget();
  const problem = res && !res.error && (res.st === 'delay' || res.st === 'major');
  const ink = problem ? COL.onStatus : COL.ink, sub = problem ? COL.onStatusSoft : COL.muted;
  w.backgroundColor = problem ? COL[res.st] : COL.bg; w.url = APP + '#trajet';
  w.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  const pad = family === 'small' ? 14 : 16; w.setPadding(pad, pad, pad, pad);

  const head = w.addStack(); head.centerAlignContent(); head.spacing = 6;
  const img = await logo(); if (img) { const li = head.addImage(img); li.imageSize = new Size(16, 16); li.cornerRadius = 4; }
  if (res && !res.error) text(head, family === 'small' ? `${res.back ? 'RETOUR' : 'ALLER'}` : `${short(res.from)} → ${short(res.to)}`, Font.semiboldSystemFont(12), problem ? ink : COL.brand, 1);
  else text(head, 'RailRadar', Font.boldRoundedSystemFont(13), ink);
  head.addSpacer();
  if (family !== 'small' && res && !res.error) text(head, (err ? 'Hors ligne · ' : '') + hhmm(res.ts), Font.mediumMonospacedSystemFont(11), sub);

  if (!res || res.error) {
    w.addSpacer();
    text(w, res ? 'Trajet à régler' : 'Flux indisponible', Font.boldSystemFont(15), ink);
    text(w, res ? res.error : 'Réessai automatique bientôt.', Font.systemFont(12), sub, 3);
    return w;
  }

  w.addSpacer();
  const bigSize = family === 'small' ? 22 : family === 'large' ? 30 : 26;
  const big = text(w, res.big, Font.heavySystemFont(bigSize), problem ? ink : COL[res.st] || ink, 2); big.minimumScaleFactor = 0.7;
  w.addSpacer(4);
  text(w, res.sub, Font.mediumSystemFont(family === 'small' ? 11 : 13), sub, family === 'small' ? 3 : 2);

  if (family === 'large') {
    w.addSpacer(14);
    for (const r of res.rows) {
      const row = w.addStack(); row.centerAlignContent(); row.spacing = 10;
      row.backgroundColor = problem ? new Color('#000000', 0.12) : COL.well; row.cornerRadius = 10; row.setPadding(8, 10, 8, 10);
      text(row, r.t, Font.boldMonospacedSystemFont(15), ink);
      text(row, r.arr ? `arr. ${r.arr}` : '—', Font.mediumSystemFont(12), sub);
      row.addSpacer();
      text(row, r.note, Font.semiboldSystemFont(12), problem ? ink : COL[r.st], 1);
      w.addSpacer(5);
    }
  }
  w.addSpacer();
  if (family === 'small') text(w, (err ? 'Hors ligne · ' : 'Màj ') + hhmm(res.ts), Font.mediumMonospacedSystemFont(10), sub);
  if (family === 'large') { const f = w.addStack(); text(f, 'Open data SNCF · outil indépendant', Font.systemFont(10), sub); f.addSpacer(); text(f, 'Toucher pour ouvrir', Font.systemFont(10), problem ? ink : COL.brand); }
  return w;
}

/* ---------- Lancement ---------- */
if (typeof Script !== 'undefined') {
  let res = null, err = null;
  try { res = await loadData(); } catch (e) { err = e; res = readCache('last2.json'); }
  const family = config.runsInWidget ? config.widgetFamily : 'medium';
  const widget = await build(res, family, err);
  if (config.runsInWidget) Script.setWidget(widget);
  else { await widget.presentMedium(); }
  Script.complete();
}
