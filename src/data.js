/* ===== RailRadar — couche de données ===== */
const FEEDS = {
  tu: 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates',
  sx: 'https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-situation-exchange'
};
const TZ = 'Europe/Paris';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim();
const fmtT = (sec, o) => sec ? new Intl.DateTimeFormat('fr-FR', Object.assign({ hour: '2-digit', minute: '2-digit', timeZone: TZ }, o || {})).format(new Date(sec * 1000)) : '';
const fmtD = ms => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(ms));
const mins = s => Math.round(s / 60);

/* --- Décodeur GTFS-RT minimal (protobuf), sans dépendance --- */
function pbReader(buf) {
  let p = 0;
  const u8 = buf;
  const varint = () => {
    let r = 0, m = 1, b, n = 0, lo = 0;
    do { b = u8[p++]; if (n < 5) lo |= (b & 127) << (7 * n); r += (b & 127) * m; m *= 128; n++; } while (b & 128);
    return n > 8 ? (lo | 0) : r; // entier négatif encodé sur 10 octets -> int32 signé
  };
  return {
    end: () => p,
    pos: () => p,
    msg(end, onField) {
      while (p < end) {
        const key = varint(), f = Math.floor(key / 8), wt = key & 7;
        if (wt === 0) onField(f, 'v', varint());
        else if (wt === 2) { const len = varint(), s = p; p += len; onField(f, 'b', s, s + len); }
        else if (wt === 1) p += 8; else if (wt === 5) p += 4; else throw new Error('wt ' + wt);
      }
    },
    str(s, e) { return new TextDecoder().decode(u8.subarray(s, e)); },
    sub(s, e, cb) { const save = p; p = s; this.msg(e, cb); p = save; }
  };
}
const int32 = v => (v % 4294967296) | 0; // varint 64 bits -> int32 signé
function decodeTripUpdates(ab) {
  const u8 = new Uint8Array(ab), R = pbReader(u8), trips = []; let ts = 0;
  R.msg(u8.length, (f, t, a, b) => {
    if (f === 1 && t === 'b') R.sub(a, b, (f2, t2, v) => { if (f2 === 3) ts = v; });
    if (f === 2 && t === 'b') R.sub(a, b, (f2, t2, a2, b2) => {
      if (f2 !== 3 || t2 !== 'b') return;
      const trip = ['', '', '', 0, [], 0];
      R.sub(a2, b2, (f3, t3, a3, b3) => {
        if (f3 === 4 && t3 !== 'b') trip[5] = a3;
        if (f3 === 1 && t3 === 'b') R.sub(a3, b3, (f4, t4, a4, b4) => {
          if (f4 === 1) trip[0] = R.str(a4, b4); else if (f4 === 2) trip[1] = R.str(a4, b4); else if (f4 === 3) trip[2] = R.str(a4, b4); else if (f4 === 4) trip[3] = a4;
        });
        if (f3 === 2 && t3 === 'b') {
          const st = ['', 0, 0, 0, 0, 0];
          R.sub(a3, b3, (f4, t4, a4, b4) => {
            if ((f4 === 2 || f4 === 3) && t4 === 'b') R.sub(a4, b4, (f5, t5, v) => {
              if (f5 === 1) st[f4 === 2 ? 2 : 4] = int32(v); if (f5 === 2) st[f4 === 2 ? 1 : 3] = v;
            });
            if (f4 === 4) st[0] = R.str(a4, b4); if (f4 === 5) st[5] = a4;
          });
          trip[4].push(st);
        }
      });
      trips.push(trip);
    });
  });
  return { tuTimestamp: ts, trips };
}
function parseSX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const NS = 'http://www.siri.org.uk/siri';
  const kids = (el, n) => Array.prototype.filter.call(el.children, c => c.localName === n);
  const fr = (el, n) => { const k = kids(el, n); const f = k.find(x => (x.getAttribute('xml:lang') || '').toUpperCase() === 'FR') || k[0]; return f ? f.textContent : ''; };
  const txt = (el, n) => { const k = el.getElementsByTagNameNS(NS, n)[0]; return k ? k.textContent : ''; };
  const all = (el, n) => Array.from(new Set(Array.prototype.map.call(el.getElementsByTagNameNS(NS, n), x => x.textContent).filter(Boolean))).sort();
  const situations = Array.prototype.map.call(doc.getElementsByTagNameNS(NS, 'PtSituationElement'), s => {
    const vp = kids(s, 'ValidityPeriod')[0];
    return { id: txt(s, 'SituationNumber'), region: (kids(s, 'ParticipantRef')[0] || {}).textContent || '', created: txt(s, 'CreationTime'),
      start: vp ? txt(vp, 'StartTime') : '', end: vp ? txt(vp, 'EndTime') : '', summary: fr(s, 'Summary'), desc: fr(s, 'Description'), detail: fr(s, 'Detail'),
      trains: all(s, 'TrainNumberRef'), stops: all(s, 'StopPointRef') };
  });
  return { sxTimestamp: txt(doc.documentElement, 'ResponseTimestamp'), situations };
}
async function fetchWithProgress(url, kind, onProgress) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (!r.body || !r.body.getReader) return kind === 'text' ? r.text() : r.arrayBuffer();
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress && onProgress(n); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return kind === 'text' ? new TextDecoder().decode(out) : out.buffer;
  } finally { clearTimeout(to); }
}

/* --- Classement d'un message de perturbation --- */
function classify(text) {
  const t = norm(text);
  if (/supprim|annul|interromp|ne circule pas|circulation (est )?(impossible|arretee)|bagage abandonne|accident|obstacle|heurt|colis suspect|panne de signalisation|greve|mouvement social/.test(t)) return 'major';
  if (/travaux|chantier|intervention sur (les )?voies|substitu|remplace par (des )?(cars|autocars|bus)|changement de service|modification|horaires modifies|arret deporte|deporte/.test(t)) return 'works';
  if (/retard|ralenti|affluence|complet|decale|perturb|reprise progressive|non desservi|ne dessert pas|hors quai|places sont limitees|queue du train/.test(t)) return 'delay';
  return 'unknown';
}
const KIND = { 'Train TER': 'TER', 'TGV INOUI': 'TGV INOUI', 'Car TER': 'Car TER', 'INTERCITES': 'Intercités', 'OUIGO': 'OUIGO', 'ICE': 'ICE', 'Lyria': 'Lyria', 'TramTrain': 'Tram-train', 'Train': 'Train', 'Car à réservation': 'Car', 'Navette': 'Navette' };
const plainText = html => { const d = new DOMParser().parseFromString('<body>' + (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n') + '</body>', 'text/html'); return (d.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim(); };
const STATUS_RANK = { ok: 0, unknown: 1, works: 2, delay: 3, major: 4 };
const worst = list => list.reduce((w, s) => STATUS_RANK[s] > STATUS_RANK[w] ? s : w, 'ok');

/* --- Modèle normalisé --- */
function buildModel(raw, stations, nowMs) {
  const now = nowMs / 1000;
  const st = new Map(stations.map(s => [s[0], { uic: s[0], name: s[1], lat: s[2], lon: s[3], key: norm(s[1]) }]));
  const trains = [], byNum = new Map(), byStation = new Map();
  for (const [id, startTime, startDate, rel, stops] of raw.trips) {
    const m = /^OCESN(\d+)/.exec(id); const num = m ? m[1] : id.slice(0, 12);
    const ids = /::(\d{8}):(\d{8}):/.exec(id);
    let kind = '';
    const ss = stops.map(s => {
      const i = s[0].lastIndexOf('-'); const pre = s[0].slice(0, i).replace('StopPoint:OCE', ''); if (!kind && KIND[pre]) kind = KIND[pre];
      const uic = s[0].slice(i + 1);
      return { uic, name: (st.get(uic) || {}).name || '', arr: s[1], dep: s[3], delay: Math.max(s[2], s[4]), skipped: s[5] === 1 };
    });
    const known = ss.filter(s => s.name);
    const first = ss[0] || {}, last = ss[ss.length - 1] || {};
    const t0 = first.dep || first.arr || 0, t1 = last.arr || last.dep || 0;
    const nextIdx = ss.findIndex(s => (s.arr || s.dep) >= now);
    const cur = ss[nextIdx >= 0 ? nextIdx : ss.length - 1] || { delay: 0 };
    const maxDelay = ss.reduce((m, s) => Math.max(m, s.delay), 0);
    const canceled = rel === 3, skipped = ss.filter(s => s.skipped).length;
    const delayNow = Math.max(0, cur.delay || 0);
    const status = canceled ? 'major' : (delayNow >= 1800 ? 'major' : (delayNow >= 300 || skipped ? 'delay' : 'ok'));
    const origin = (st.get(ids && ids[1]) || {}).name || (known[0] || {}).name || '';
    const dest = (st.get(ids && ids[2]) || {}).name || (known[known.length - 1] || {}).name || '';
    const tr = { id, num, kind: kind || 'Train', date: startDate, stops: ss, t0, t1, running: t0 <= now && now <= t1 + 600, delayNow, maxDelay, canceled, skipped, status, origin, dest, sits: [] };
    trains.push(tr);
    if (!byNum.has(num)) byNum.set(num, []); byNum.get(num).push(tr);
    ss.forEach((s, i) => { if (!s.name) return; if (!byStation.has(s.uic)) byStation.set(s.uic, []); byStation.get(s.uic).push({ tr, i }); });
  }
  const sits = raw.situations.map(s => {
    const start = Date.parse(s.start) || 0, end = Date.parse(s.end) || Infinity;
    const detail = plainText(s.detail || s.desc);
    const title = (s.summary || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
    const generic = !title || /^plus d.?info/i.test(norm(title).replace(/\s/g, ' ')) || /^plus d/.test(norm(title));
    const status = classify(title + ' ' + detail);
    return { id: s.id, region: s.region, start, end, created: Date.parse(s.created) || 0, title: generic ? (detail.split(/[.\n]/)[0] || 'Information') : title,
      detail, status, active: start <= nowMs && nowMs <= end, upcoming: start > nowMs, trainNums: s.trains, stopUics: s.stops, trains: [], stations: [] };
  });
  for (const s of sits) {
    s.trains = s.trainNums.flatMap(n => byNum.get(n) || []);
    s.trains.forEach(t => t.sits.push(s));
    s.stations = s.stopUics.map(u => st.get(u)).filter(Boolean);
    if (s.status === 'major' && s.trains.length) s.trains.forEach(t => { if (s.active && /supprim/.test(norm(s.title + s.detail)) && !t.canceled) t.status = worst([t.status, 'major']); });
  }
  const sitByStation = new Map();
  for (const s of sits) for (const x of s.stations) { if (!sitByStation.has(x.uic)) sitByStation.set(x.uic, []); sitByStation.get(x.uic).push(s); }
  const sameName = new Map(); for (const s of st.values()) { if (!sameName.has(s.name)) sameName.set(s.name, []); sameName.get(s.name).push(s.uic); }
  const uicsOf = uic => { const s = st.get(uic); return s ? sameName.get(s.name) : [uic]; };
  const stationInfo = uic => {
    const s = st.get(uic); if (!s) return null;
    const calls = uicsOf(uic).flatMap(u => byStation.get(u) || []).map(({ tr, i }) => ({ tr, stop: tr.stops[i], i })).filter(c => { const t = c.stop.dep || c.stop.arr; return t >= now - 1800 && t <= now + 3 * 3600; })
      .sort((a, b) => ((a.stop.dep || a.stop.arr) - a.stop.delay) - ((b.stop.dep || b.stop.arr) - b.stop.delay));
    const delayed = calls.filter(c => c.stop.delay >= 300).length, canceled = calls.filter(c => c.tr.canceled || c.stop.skipped).length;
    const ssits = Array.from(new Set(uicsOf(uic).flatMap(u => sitByStation.get(u) || []))).filter(x => x.active);
    const status = worst([canceled >= 2 ? 'major' : (canceled ? 'delay' : 'ok'), delayed ? 'delay' : 'ok', ...ssits.map(x => x.status === 'unknown' ? 'ok' : x.status)]);
    return Object.assign({}, s, { calls, delayed, canceled, sits: ssits, status });
  };
  const routeInfo = (a, b) => {
    const A = st.get(a), B = st.get(b); if (!A || !B) return null;
    const res = [];
    const bs = new Set(uicsOf(b));
    for (const { tr, i } of uicsOf(a).flatMap(u => byStation.get(u) || [])) {
      const j = tr.stops.findIndex((s, k) => k > i && bs.has(s.uic));
      if (j < 0) continue;
      const t = tr.stops[i].dep || tr.stops[i].arr;
      if (t < now - 1800 || t > now + 6 * 3600) continue;
      res.push({ tr, from: tr.stops[i], to: tr.stops[j] });
    }
    res.sort((x, y) => (x.from.dep || x.from.arr) - (y.from.dep || y.from.arr));
    const status = worst(res.map(r => r.tr.canceled || r.from.skipped || r.to.skipped ? 'major' : (r.to.delay >= 1800 ? 'major' : r.to.delay >= 300 ? 'delay' : 'ok')));
    return { a: A, b: B, trips: res, status, delayed: res.filter(r => r.to.delay >= 300).length, canceled: res.filter(r => r.tr.canceled).length };
  };
  const active = sits.filter(s => s.active);
  const today = trains.filter(t => t.t1 >= now - 3600);
  return {
    source: raw.kind, at: Math.max((raw.tuTimestamp || 0) * 1000, Date.parse(raw.sxTimestamp) || 0), tuAt: (raw.tuTimestamp || 0) * 1000, sxAt: Date.parse(raw.sxTimestamp) || 0,
    stations: st, trains, byNum, sits, active, stationInfo, routeInfo,
    stats: {
      trains: trains.length, running: trains.filter(t => t.running).length,
      delayed: today.filter(t => !t.canceled && t.delayNow >= 300).length, canceled: trains.filter(t => t.canceled).length,
      major: active.filter(s => s.status === 'major').length, works: active.filter(s => s.status === 'works').length, delaySits: active.filter(s => s.status === 'delay').length
    },
    searchStations(q, n) {
      const k = norm(q); if (!k) return [];
      const out = [];
      for (const s of st.values()) { const i = s.key.indexOf(k); if (i < 0) continue; out.push([i === 0 ? 0 : (s.key.includes(' ' + k) ? 1 : 2), (byStation.get(s.uic) || []).length, s]); }
      out.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
      const seen = new Set(); return out.filter(x => !seen.has(x[2].name) && seen.add(x[2].name)).slice(0, n || 8).map(x => x[2]);
    },
    hub(uic) { return uicsOf(uic).reduce((n, u) => n + (byStation.get(u) || []).length, 0); },
    byStation
  };
}
