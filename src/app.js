/* ===== RailRadar — interface (v2 : un trajet du quotidien) ===== */
{
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const store = {
  get(k, d) { try { const v = localStorage.getItem('rr.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('rr.' + k, JSON.stringify(v)); } catch (e) {} }
};
const LABEL = { ok: 'Normal', delay: 'Perturbé', major: 'Interrompu', works: 'Travaux', unknown: 'Info' };
const SIT_LABEL = { ok: 'Normal', delay: 'Retards', major: 'Grave', works: 'Travaux', unknown: 'Info' };
const pill = (s, txt, sm) => `<span class="rr-pill${sm ? ' rr-pill--sm' : ''}" data-status="${s}">${icon(s, sm ? 12 : 14)}${esc(txt || LABEL[s])}</span>`;
const delayTxt = d => d >= 60 ? `+${mins(d)} min` : 'à l’heure';
const NAV_ICONS = {
  trajet: '<path d="M4 1.8v12.4M12 1.8v12.4"/><path d="M4 4.6h8M4 8h8M4 11.4h8"/>',
  reseau: '<path d="M1.8 4l4-1.6 4.4 1.6 4-1.6v9.6l-4 1.6-4.4-1.6-4 1.6z"/><path d="M5.8 2.4v9.6M10.2 4v9.6"/>',
  reglages: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.6v2M8 12.4v2M1.6 8h2M12.4 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4M3.5 12.5l1.4-1.4M11.1 4.9l1.4-1.4"/>'
};
const navIcon = k => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICONS[k]}</svg>`;

/* ---------- État ---------- */
/* Favoris : trajets (chacun dans un sens précis, autant de retours que voulu), gares, trains */
const favKey = f => f.type === 'route' ? `r:${f.a}:${f.b}` : `${f.type[0]}:${f.id}`;
function initialFavs() {
  const v3 = store.get('favs3', null); if (v3) return v3;
  const out = [], add = f => { if (!out.some(x => favKey(x) === favKey(f))) out.push(f); };
  (store.get('trajets', []) || []).forEach(t => { add({ type: 'route', a: t.a, b: t.b }); if (t.back) add({ type: 'route', a: t.b, b: t.a }); });
  (store.get('favs', []) || []).forEach(add);
  store.set('favs3', out); return out;
}
const S = {
  M: null, stations: null, favs: initialFavs(),
  cfg: Object.assign({ theme: 'auto', refresh: 60, alerts: 'smart', walk: 15 }, store.get('cfg', {})),
  taken: store.get('taken', null), stats: null, statsErr: '',
  liveBlocked: false, loading: false, lastError: '', filter: 'all', q: '', here: null, rtab: 'perturbations', notified: store.get('notified', {})
};
const saveFavs = () => store.set('favs3', S.favs);
const isFav = f => S.favs.some(x => favKey(x) === favKey(f));
function toggleFav(f) { const was = isFav(f); S.favs = was ? S.favs.filter(x => favKey(x) !== favKey(f)) : S.favs.concat([f]); saveFavs(); toast(was ? 'Retiré des favoris' : 'Ajouté aux favoris', 'ok'); render(); }

function applyTheme() {
  const t = S.cfg.theme, root = document.documentElement;
  if (t === 'auto') { if (root.dataset.rrTheme) { root.removeAttribute('data-theme'); delete root.dataset.rrTheme; } }
  else { root.setAttribute('data-theme', t); root.dataset.rrTheme = '1'; }
}

/* ---------- Chargement ---------- */
const STATS_URL = 'https://raw.githubusercontent.com/bdaurat/railradar/data/stats.json';
/* ---------- Voies de départ ----------
   Source : flux SIRI Lite « estimated timetable » SNCF (données des écrans en gare).
   1) petit extrait préparé toutes les 10 min par le robot RailRadar (branche data) ;
   2) flux complet lu en direct (≈ 18 Mo) seulement quand un de vos départs approche. */
const PLAT_URL = 'https://raw.githubusercontent.com/bdaurat/railradar/data/platforms.json';
const ET_URL = 'https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-estimated-timetable';
S.plat = { p: {}, at: 0, src: '' }; S.platLive = 0; S.platBusy = false;
async function loadPlatforms() {
  try { const r = await fetch(PLAT_URL + '?t=' + Math.floor(Date.now() / 120000), { cache: 'no-store' }); if (!r.ok) return; const d = await r.json();
    if (d.updated * 1000 > S.plat.at) S.plat = { p: d.p || {}, c: d.c || {}, at: d.updated * 1000, src: 'extrait' }; } catch (e) {}
}
function parseET(xml) {
  const p = {}, tag = (n, x) => { const m = new RegExp('<' + n + '>([^<]*)</' + n + '>').exec(x); return m ? m[1] : ''; };
  const re = /<EstimatedVehicleJourney>([\s\S]*?)<\/EstimatedVehicleJourney>/g; let j;
  while ((j = re.exec(xml))) {
    const b = j[1], nums = Array.from(b.matchAll(/<TrainNumberRef>(\d+)<\/TrainNumberRef>/g), m => m[1]); if (!nums.length) continue;
    const calls = {};
    for (const c of b.matchAll(/<(?:Recorded|Estimated)Call>([\s\S]*?)<\/(?:Recorded|Estimated)Call>/g)) {
      const uic = tag('StopPointRef', c[1]).slice(-8), pl = tag('DeparturePlatformName', c[1]) || tag('ArrivalPlatformName', c[1]);
      if (uic && pl) calls[uic] = pl.trim();
    }
    for (const n of nums) p[n] = Object.assign(p[n] || {}, calls);
  }
  return p;
}
async function loadPlatformsLive() {
  if (S.platBusy || S.liveBlocked || Date.now() - S.platLive < 4 * 60000) return;
  S.platBusy = true;
  try { const r = await fetch(ET_URL, { cache: 'no-store' }); if (r.ok) { const p = parseET(await r.text()); if (Object.keys(p).length) { S.plat = { p, c: S.plat.c, at: Date.now(), src: 'direct' }; S.platLive = Date.now(); render(); } } } catch (e) {}
  S.platBusy = false;
}
/* Le flux temps réel recopie parfois sur tout le trajet un retard annoncé au départ, alors que les écrans en gare
   montrent ensuite le train à l'heure. Le robot publie alors les retards des écrans (S.plat.c) ; on les applique
   seulement si le flux n'a rien appris de nouveau sur ce train depuis. */
function fixDelays(trips, fix) {
  if (!fix) return;
  for (const t of trips) {
    const m = /^OCESN(\d+)/.exec(t[0]), f = m && fix[m[1]]; if (!f || (t[5] && t[5] > f.t)) continue;
    for (const s of t[4]) { const d = f.d[String(s[0]).slice(-8)]; if (!d) continue;
      if (s[1]) { s[1] += d[0] - s[2]; s[2] = d[0]; }
      if (s[3]) { s[3] += d[1] - s[4]; s[4] = d[1]; } }
  }
}
/* ---------- Routes autour de la gare d'arrivée (Bison Futé, relevé par le robot) ---------- */
const ROAD_URL = 'https://raw.githubusercontent.com/bdaurat/railradar/data/road.json';
S.road = null;
async function loadRoad() {
  try { const r = await fetch(ROAD_URL + '?t=' + Math.floor(Date.now() / 120000), { cache: 'no-store' }); if (r.ok) S.road = await r.json(); } catch (e) {}
}
const kmBetween = (a, b, c, d) => 111.2 * Math.hypot(a - c, (b - d) * Math.cos(a * Math.PI / 180));
const ROAD_RANK = { 'Bouchon': 5, 'Accident ou véhicule arrêté': 5, 'Voie fermée': 4, 'Déviation': 3, 'Obstacle': 3, 'Chantier': 2, 'Météo': 2, 'Visibilité réduite': 2, 'Animal sur la chaussée': 1, 'Vitesse réduite': 0 };
function roadNear(uic, km = 15) {
  const st = S.M && S.M.stations.get(uic); if (!S.road || !st || !st.lat) return null;
  const ev = S.road.events.map(e => Object.assign({ d: kmBetween(st.lat, st.lon, e.lat, e.lon) }, e)).filter(e => e.d <= km && ROAD_RANK[e.k] > 0)
    .sort((a, b) => ROAD_RANK[b.k] - ROAD_RANK[a.k] || a.d - b.d);
  const seen = new Set(), events = ev.filter(e => { const k = e.k + e.r + Math.round(e.d); if (seen.has(k)) return false; seen.add(k); return true; });
  const jams = new Map();
  for (const [la, lo, x, r] of S.road.states) { const d = kmBetween(st.lat, st.lon, la, lo); if (d > km) continue; const k = r || 'route'; const j = jams.get(k) || { r: k, c: 0, h: 0, d }; j[x === 'h' ? 'h' : 'c']++; j.d = Math.min(j.d, d); jams.set(k, j); }
  const hot = events.filter(e => ROAD_RANK[e.k] >= 4).length + jams.size;
  return { name: st.name, events, jams: Array.from(jams.values()).sort((a, b) => b.c - a.c || a.d - b.d), hot, at: S.road.updated };
}
// Commentaires Bison Futé : on garde le lieu lisible, on jette les références internes (arrêtés, numéros de PR).
function cleanC(c) {
  let x = String(c || '').split('\n')[0].replace(/^Point particulier\s*:\s*/i, '').replace(/^d[ée]but\s*:\s*/i, '').replace(/,?\s*fin\s*:.*$/i, '').trim();
  const m = /situ[ée]e?\s+[\d\s]+m\s+.*?\bde\s+(.+)$/i.exec(x);
  if (m) x = /^[\d\s()-]+$/.test(m[1]) ? '' : 'près de ' + m[1].replace(/\s*\(.*$/, '');
  if (/^(arr[êe]t[ée]|A-\d|\w+-\d+-)/i.test(x) || x.length > 90) x = '';
  return x;
}
const sinceTxt = s => { if (!s) return ''; const t = Date.parse(s); return t && Date.now() - t < 20 * 3600e3 && t <= Date.now() ? 'depuis ' + fmtT(t / 1000) : ''; };
const surRoad = r => !r ? '' : /^A\d/.test(r) ? ' sur l’' + r : /^[NDM]\d/.test(r) ? ' sur la ' + r : ' · ' + r;
/* L'alerte routière la plus grave près d'une gare, en clair : « Bouchon sur la N346, à 10 km, +12 min ». */
function roadTop(uic) {
  const c = S.tt[uic], t = c && c.list && c.list[0];
  if (t) return `${t.k}${surRoad(t.r || t.from)}, à ${Math.max(1, Math.round(t.d))} km${t.delay >= 60 ? `, +${mins(t.delay)} min` : ''}`;
  const R = roadNear(uic); if (!R) return '';
  const j = R.jams.find(x => x.c) || null, e = R.events.find(x => ROAD_RANK[x.k] >= 4);
  if (e && (!j || ROAD_RANK[e.k] >= 5)) { const w = cleanC(e.c); return `${e.k === 'Accident ou véhicule arrêté' ? 'Accident' : e.k}${surRoad(e.r)}${w ? ' ' + w : ''}, à ${Math.max(1, Math.round(e.d))} km`; }
  if (j) return `Saturé${surRoad(j.r)}, à ${Math.max(1, Math.round(j.d))} km`;
  const h = R.jams[0]; return h ? `Dense${surRoad(h.r)}, à ${Math.max(1, Math.round(h.d))} km` : '';
}
/* ---------- Option : clé TomTom personnelle (rues comprises) ----------
   La clé reste sur l'appareil. Appel seulement à l'ouverture d'un trajet, au plus toutes les 10 min par gare,
   avec un compteur pour rester sous le quota gratuit (2 500 demandes par mois). */
const TT_CAT = { 1: 'Accident', 2: 'Brouillard', 3: 'Danger', 4: 'Pluie', 5: 'Verglas', 6: 'Bouchon', 7: 'Voie fermée', 8: 'Route fermée', 9: 'Travaux', 10: 'Vent', 11: 'Inondation', 14: 'Véhicule en panne' };
S.tt = {};
async function loadTomTom(uic) {
  const key = (S.cfg.ttkey || '').trim(), st = S.M && S.M.stations.get(uic);
  if (!key || !st || !st.lat) return;
  const c = S.tt[uic]; if (c && Date.now() - c.at < 10 * 60000) return;
  const month = todayKey().slice(0, 7), q = store.get('ttq', { m: month, n: 0 }); if (q.m !== month) { q.m = month; q.n = 0; }
  if (q.n >= 2300) { S.tt[uic] = { at: Date.now(), err: 'Quota TomTom du mois presque atteint : retour aux seules données de l’État.' }; return; }
  const bbox = [st.lon - 0.11, st.lat - 0.08, st.lon + 0.11, st.lat + 0.08].map(v => v.toFixed(4)).join(',');
  const fields = '{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,events{description},from,to,delay,roadNumbers}}}';
  S.tt[uic] = { at: Date.now(), busy: 1 };
  try {
    const r = await fetch(`https://api.tomtom.com/traffic/services/5/incidentDetails?key=${encodeURIComponent(key)}&bbox=${bbox}&fields=${encodeURIComponent(fields)}&language=fr-FR&timeValidityFilter=present`);
    q.n++; store.set('ttq', q);
    if (r.status === 403 || r.status === 401) { S.tt[uic] = { at: Date.now(), err: 'Clé TomTom refusée : vérifiez-la dans Réglages.' }; }
    else if (!r.ok) S.tt[uic] = { at: Date.now(), err: 'TomTom indisponible pour le moment.' };
    else {
      const d = await r.json();
      const list = (d.incidents || []).map(i => {
        const p = i.properties || {}, g = i.geometry || {}, co = g.type === 'Point' ? g.coordinates : (g.coordinates || [])[Math.floor((g.coordinates || []).length / 2)] || [st.lon, st.lat];
        return { k: TT_CAT[p.iconCategory] || 'Incident', mag: p.magnitudeOfDelay || 0, r: (p.roadNumbers || [])[0] || '', from: p.from || '', to: p.to || '', delay: p.delay || 0,
          txt: ((p.events || [])[0] || {}).description || '', d: kmBetween(st.lat, st.lon, co[1], co[0]) };
      }).filter(x => x.k !== 'Pluie' && x.k !== 'Vent' && (x.mag >= 2 || ['Accident', 'Route fermée', 'Inondation'].includes(x.k))).sort((a, b) => b.mag - a.mag || b.delay - a.delay).slice(0, 6);
      S.tt[uic] = { at: Date.now(), list, n: q.n };
    }
  } catch (e) { S.tt[uic] = { at: Date.now(), err: 'TomTom injoignable.' }; }
  if (route() === 'trajet') render();
}
function ttRows(uic) {
  const c = S.tt[uic]; if (!c || c.busy) return '';
  if (c.err) return `<p class="hint">${esc(c.err)}</p>`;
  return c.list.map(x => `<div class="msg" data-status="${x.mag >= 3 || x.k.includes('fermée') ? 'major' : 'delay'}"><span class="msg__i">${icon(x.mag >= 3 ? 'major' : 'delay')}</span><span><span class="tag">${esc(x.k)}</span>${esc(x.r || x.from || 'Route')} · à ${Math.max(1, Math.round(x.d))} km${x.delay >= 60 ? ` · +${mins(x.delay)} min` : ''}<small class="msg__r">${esc([x.txt, x.from && x.to ? `${x.from} → ${x.to}` : ''].filter(Boolean).join(' · '))} · TomTom</small></span></div>`).join('');
}
function roadBlock(uic) {
  const R = roadNear(uic) || (S.cfg.ttkey && S.M.stations.get(uic) ? { name: stName(uic), events: [], jams: [], hot: 0, at: Date.now() / 1000 } : null); if (!R) return '';
  const tt = ttRows(uic);
  const rows = tt + [
    ...R.jams.map(j => `<div class="msg" data-status="${j.c ? 'major' : 'delay'}"><span class="msg__i">${icon(j.c ? 'major' : 'delay')}</span><span><span class="tag">${j.c ? 'Saturé' : 'Dense'}</span>${esc(j.r)} · à ${Math.round(j.d)} km<small class="msg__r">Mesuré par les capteurs de l’État (${j.c ? j.c + ' point' + (j.c > 1 ? 's' : '') + ' saturé' + (j.c > 1 ? 's' : '') : ''}${j.c && j.h ? ', ' : ''}${j.h ? j.h + ' dense' + (j.h > 1 ? 's' : '') : ''})</small></span></div>`),
    ...R.events.slice(0, 5).map(e => `<div class="msg" data-status="${ROAD_RANK[e.k] >= 4 ? 'major' : 'works'}"><span class="msg__i">${icon(ROAD_RANK[e.k] >= 4 ? 'major' : 'works')}</span><span><span class="tag">${esc(e.k)}</span>${esc(e.r || 'Route')} · à ${Math.round(e.d)} km<small class="msg__r">${esc([cleanC(e.c), sinceTxt(e.s)].filter(Boolean).join(' · ') || 'Signalé par Bison Futé')}</small></span></div>`)
  ].join('');
  return `<section class="block"><div class="block__h"><h2>La route en sortant de la gare</h2><span class="rr-time">${fmtT(R.at)}</span></div>
    ${rows ? `<div class="msgs">${rows}</div>` : `<p class="muted" style="margin:12px 0 0">Rien de signalé sur les grands axes à moins de 15 km de ${esc(R.name)}.</p>`}
    <p class="hint">Source : Bison Futé (État), relevé toutes les 10 min : nationales, autoroutes non payantes et grandes agglomérations.${S.cfg.ttkey ? ' Plus TomTom (votre clé) : toutes les routes et rues, à l’ouverture de ce trajet.' : ' Pour les rues et autoroutes à péage, ajoutez une clé TomTom gratuite dans Réglages.'}</p></section>`;
}
/* Voie d'un train à une gare (gares homonymes regroupées). '' si non publiée. */
function voie(num, uic) {
  const m = S.plat.p[num]; if (!m) return '';
  if (m[uic]) return m[uic];
  for (const u in m) if (sameSt(u, uic)) return m[u];
  return '';
}
const voieTxt = (num, uic) => { const v = voie(num, uic); return v ? `voie ${v}` : ''; };
/* Un départ suivi approche-t-il (< 45 min) ? Alors on lit le flux complet en direct. */
function platformsNeeded() {
  if (!S.M || S.M.source !== 'live') return false;
  const now = nowS(), soon = d => d && d.dep - now < 45 * 60 && d.dep > now - 300;
  const tk = S.taken && takenState(); if (tk && !tk.missing && tk.phase === 'before' && tk.depEst - now < 45 * 60) return true;
  const c = current(); if (c && soon(departures(c.from, c.to)[0])) return true;
  return S.favs.some(f => f.type === 'route' && soon(departures(f.a, f.b).find(d => !d.canceled)));
}
async function loadStats() {
  try { const r = await fetch(STATS_URL, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); S.stats = await r.json(); }
  catch (e) { S.statsErr = 'L’historique n’est pas joignable depuis cette fenêtre.'; }
}
async function load(manual) {
  if (S.loading) return; S.loading = true; updateTop();
  const prog = $('#prog i');
  let raw = null;
  try {
    if (!S.liveBlocked) {
      const platReady = loadPlatforms();
      const [ab, sx] = await Promise.all([
        fetchWithProgress(FEEDS.tu, 'ab', n => prog && (prog.style.width = Math.min(60, n / 9000) + '%')),
        fetchWithProgress(FEEDS.sx, 'text', n => prog && (prog.style.width = Math.min(95, 60 + n / 70000) + '%'))
      ]);
      raw = Object.assign({ kind: 'live' }, decodeTripUpdates(ab), parseSX(sx));
      await platReady; fixDelays(raw.trips, S.plat.c);
    }
  } catch (e) { S.liveBlocked = true; S.lastError = String(e && e.message || e); }
  if (!raw) { try { raw = await (await fetch('snapshot.json')).json(); } catch (e) { S.lastError = 'Aucune source disponible'; } }
  if (raw) {
    const first = !S.M;
    S.M = buildModel(raw, S.stations, raw.kind === 'live' ? Date.now() : raw.tuTimestamp * 1000);
    smartAlert(first); try { sitAlerts(first); } catch (e) {}
  }
  S.loading = false; render();
  if (manual) toast(S.M && S.M.source === 'live' ? 'À jour' : 'Instantané : pas de nouvelle donnée', S.M && S.M.source === 'live' ? 'ok' : 'unknown');
}
const nowMs = () => S.M && S.M.source !== 'live' ? S.M.tuAt : Date.now();
const nowS = () => nowMs() / 1000;
const hourParis = () => +new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', hour12: false, timeZone: TZ }).format(new Date(nowMs()));
const todayKey = () => new Intl.DateTimeFormat('fr-CA', { timeZone: TZ }).format(new Date(nowMs()));

/* ---------- Trajet du jour : sens, trains, verdict ---------- */
const stName = u => (S.M.stations.get(u) || {}).name || 'Arrêt ' + u;
const sameSt = (a, b) => { const x = S.M.stations.get(a), y = S.M.stations.get(b); return a === b || (x && y && x.name === y.name); };
const inMin = s => { const m = Math.round(s / 60); return m <= 0 ? 'maintenant' : m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
function current() {
  const m = /^trajet-(\d+)-(\d+)$/.exec(location.hash.slice(1)); if (!m || !S.M) return null;
  return { from: m[1], to: m[2] };
}
function departures(from, to) {
  const r = S.M.routeInfo(from, to); if (!r) return [];
  const now = nowS();
  return r.trips.map(x => {
    const dep = x.from.dep || x.from.arr, arr = x.to.arr || x.to.dep;
    const canceled = x.tr.canceled || x.from.skipped || x.to.skipped;
    const st = canceled ? 'major' : x.to.delay >= 1800 ? 'major' : (x.from.delay >= 300 || x.to.delay >= 300) ? 'delay' : 'ok';
    return { tr: x.tr, num: x.tr.num, kind: x.tr.kind, dep, arr, depSch: dep - x.from.delay, arrSch: arr - x.to.delay, dDelay: x.from.delay, aDelay: x.to.delay, canceled, st };
  }).filter(d => d.dep >= now - 60 || (d.canceled && d.depSch >= now - 60)).sort((a, b) => a.depSch - b.depSch);
}
const vv = (d, c) => { const v = voie(d.num, c.from); return v ? `, voie ${v}` : ''; };
function verdict(c) {
  const list = departures(c.from, c.to), now = nowS();
  const real = list.filter(d => !d.canceled);
  const firstReal = real[0], first = list[0];
  const fastest = real.slice(0, 4).sort((a, b) => a.arr - b.arr)[0];
  if (!list.length) return { st: 'unknown', big: 'Aucun train à l’horizon.', sub: 'Pas de train direct dans les 6 prochaines heures dans le flux temps réel.', list };
  if (first.canceled) return { st: 'major', big: `Le ${fmtT(first.depSch)} est supprimé.`, sub: firstReal ? `Prochain départ réel : ${fmtT(firstReal.dep)}${vv(firstReal, c)}, ${inMin(firstReal.dep - now)}, arrivée ${fmtT(firstReal.arr)}.` : 'Aucun autre train direct dans les prochaines heures.', list, firstReal, first };
  if (first.dDelay >= 300 || first.aDelay >= 300) {
    const alt = fastest && fastest.num !== first.num && fastest.arr < first.arr ? ` Le ${fmtT(fastest.depSch)} arrive avant lui, à ${fmtT(fastest.arr)}.` : '';
    return { st: first.aDelay >= 1800 ? 'major' : 'delay', big: `Le ${fmtT(first.depSch)} a ${mins(Math.max(first.dDelay, first.aDelay))} min de retard.`, sub: `Départ ${fmtT(first.dep)}${vv(first, c)}, arrivée ${fmtT(first.arr)} au lieu de ${fmtT(first.arrSch)}.${alt}`, list, firstReal, first };
  }
  return { st: 'ok', big: 'Tout roule.', sub: `Prochain train à ${fmtT(first.dep)}${vv(first, c)}, ${inMin(first.dep - now)}. Arrivée ${fmtT(first.arr)}.`, list, firstReal, first };
}
/* Sujets officiels liés au trajet : messages sur les trains du tableau ou sur les deux gares */
function routeSits(c, list) {
  const nums = new Set(list.map(d => d.num));
  const out = new Set();
  for (const s of S.M.active) {
    if (s.status === 'unknown') continue;
    // message lié à des trains précis : seulement s'il concerne un train de ce trajet ; sinon message de ligne / de gare
    if (s.trainNums.length ? s.trainNums.some(n => nums.has(n)) : s.stations.some(x => sameSt(x.uic, c.from) || sameSt(x.uic, c.to))) out.add(s);
  }
  const seen = new Set();
  return Array.from(out).sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status]).filter(s => {
    const n = s.trainNums.find(x => nums.has(x)), k = (n || '') + '|' + s.title;
    if (seen.has(k)) return false; seen.add(k); s.forNum = n || ''; return true;
  }).slice(0, 4);
}

/* ---------- Fiabilité (historique archivé par RailRadar) ---------- */
const SLOTS = [[5, 7, 'Tôt le matin'], [7, 9, 'Heure de pointe du matin'], [9, 12, 'Matinée'], [12, 16, 'Début d’après-midi'], [16, 19, 'Heure de pointe du soir'], [19, 24, 'Soirée']];
function reliability(from, to) {
  if (!S.stats) return null;
  const A = new Set(), B = new Set();
  for (const s of S.M.stations.values()) { if (sameSt(s.uic, from)) A.add(s.uic); if (sameSt(s.uic, to)) B.add(s.uic); }
  const slots = SLOTS.map(([h0, h1, l]) => ({ h0, h1, l, n: 0, ok: 0, late: 0, big: 0, canc: 0, trains: new Set() }));
  for (const [num, t] of Object.entries(S.stats.trains || {})) {
    const i = t.s.findIndex(x => A.has(x[0])); if (i < 0) continue;
    const j = t.s.findIndex((x, k) => k > i && B.has(x[0])); if (j < 0) continue;
    const h = +t.s[i][1].slice(0, 2); const sl = slots.find(s => h >= s.h0 && h < s.h1); if (!sl) continue;
    const [, , n, ok, late, big, canc] = t.s[j];
    sl.n += n; sl.ok += ok; sl.late += late; sl.big += big; sl.canc += canc; sl.trains.add(num);
  }
  return { days: S.stats.days || 0, since: S.stats.since, slots: slots.filter(s => s.n) };
}

/* ---------- Cadre ---------- */
const ROUTES = ['accueil', 'reseau', 'reglages', 'iphone'];
const route = () => { const h = location.hash.slice(1); return h.startsWith('suivi-') ? 'suivi' : /^trajet-\d+-\d+$/.test(h) ? 'trajet' : ROUTES.includes(h) ? h : 'accueil'; };
function updateTop() {
  const b = $('#srcbtn'); if (!b) return;
  if (!S.M) { b.innerHTML = '<span class="rr-time">Chargement…</span>'; return; }
  const live = S.M.source === 'live';
  b.innerHTML = `<span class="rr-fresh"><span class="rr-live"${live ? '' : ' data-stale="true"'}></span><span class="rr-time">${live ? 'Direct' : 'Figé'} ${fmtT(S.M.at / 1000)}</span></span>`;
  const br = $('#brand'); br && br.classList.toggle('is-scanning', S.loading);
}
function render() {
  const r = route();
  $$('.nav a').forEach(a => a.setAttribute('aria-current', a.dataset.r === r || (a.dataset.r === 'reglages' && r === 'iphone') || (a.dataset.r === 'accueil' && r === 'trajet') ? 'page' : 'false'));
  updateTop();
  const main = $('#main');
  if (!S.M) { main.innerHTML = `<div class="loading"><div class="splash is-scanning">${mark(72)}<span class="rr-wordmark" style="font-size:28px">Rail<b>Radar</b></span></div><div class="bar" id="prog"><i></i></div></div>`; return; }
  const v = { accueil: vHome, trajet: vTrajet, reseau: vReseau, reglages: vSettings, iphone: vIphone, suivi: vFollow }[r];
  main.innerHTML = `<div class="view">${v()}</div>`;
  renderPip();
  ({ accueil: mountHome, trajet: mountTrajet, reseau: mountReseau, reglages: mountSettings, iphone: mountIphone })[r]?.();
}
/* ---------- Mode écran PC : petite fenêtre flottante, toujours au-dessus (Chrome / Edge) ---------- */
S.pip = null;
function activeRoute() {
  const h = hourParis(), routes = S.favs.filter(f => f.type === 'route');
  const act = routes.filter(f => (f.at || 0) <= h).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || routes[0];
  const now = nowS();
  const hit = routes.map(f => ({ f, v: verdict({ from: f.a, to: f.b }) })).filter(x => (x.v.st === 'delay' || x.v.st === 'major') && (x.f === act || (x.v.first && x.v.first.depSch - now < 7200)))
    .sort((a, b) => (b.f === act) - (a.f === act))[0];
  return hit ? hit.f : act;
}
function miniHTML() {
  if (!S.M) return '<p class="muted">Chargement…</p>';
  const f = activeRoute(); if (!f) return '<p class="muted">Ajoutez un trajet dans RailRadar.</p>';
  const c = { from: f.a, to: f.b }, v = verdict(c);
  const rows = v.list.slice(0, 3).map(d => `<div class="mrow"><b class="${d.canceled ? 'strike' : ''}">${fmtT(d.depSch)}</b><span>${d.canceled ? '—' : 'arr. ' + fmtT(d.arr)}</span><span class="mv">${!d.canceled && voie(d.num, f.a) ? 'v. ' + esc(voie(d.num, f.a)) : ''}</span><em data-status="${d.st}">${d.canceled ? 'Supprimé' : Math.max(d.dDelay, d.aDelay) >= 60 ? '+' + mins(Math.max(d.dDelay, d.aDelay)) + ' min' : 'À l’heure'}</em></div>`).join('');
  const R = roadNear(f.b);
  return `<div class="mini"><div class="mini__h"><span>${esc(stName(f.a))} → ${esc(stName(f.b))}</span><small>${S.M.source === 'live' ? fmtT(S.M.at / 1000) : 'figé'}</small></div>
    <div class="mini__v" data-status="${v.st}"><b>${v.big}</b><span>${v.sub}</span></div>${rows}
    ${roadTop(f.b) ? `<div class="mini__road">Route près de ${esc(stName(f.b))} : ${esc(roadTop(f.b))}</div>` : ''}</div>`;
}
function renderPip() { if (S.pip && !S.pip.closed) S.pip.document.body.innerHTML = miniHTML(); }
async function openPip() {
  try {
    const w = await documentPictureInPicture.requestWindow({ width: 360, height: 250 });
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach(n => w.document.head.appendChild(n.cloneNode(true)));
    w.document.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
    w.document.body.className = 'pipbody'; S.pip = w; renderPip();
    w.addEventListener('pagehide', () => { S.pip = null; });
  } catch (e) { toast('Fenêtre flottante indisponible dans ce navigateur', 'unknown'); }
}
const sourceNote = () => S.M.source === 'live' ? '' :
  `<p class="note">${icon('unknown', 14)}<span>Données réelles figées à ${fmtT(S.M.at / 1000)} : cette fenêtre ne peut pas lire le direct. Ouvrez <a href="https://bdaurat.github.io/railradar/">la version en ligne</a> pour le temps réel.</span></p>`;
const radar = () => `<svg class="radar" viewBox="0 0 300 200" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">${[50, 95, 140, 185, 230].map((r, i) => `<path d="M${300 - r} 200a${r} ${r} 0 0 1 ${2 * r} 0" style="animation-delay:${i * 80}ms"/>`).join('')}<circle cx="${300 - 140 * Math.cos(Math.PI / 4)}" cy="${200 - 140 * Math.sin(Math.PI / 4)}" r="4"/></svg>`;

/* ---------- Écran « Mon trajet » ---------- */
function vTrajet() {
  const c = current();
  if (!c) return vHome();
  const v = verdict(c), now = nowS();
  const fav = { type: 'route', a: c.from, b: c.to }, rev = { type: 'route', a: c.to, b: c.from };
  const tk = takenState();
  const board = v.list.slice(0, 6).map(d => {
    const isNext = v.firstReal && d.num === v.firstReal.num;
    const isTaken = tk && tk.num === d.num;
    const state = d.canceled ? 'Supprimé' : d.aDelay >= 60 || d.dDelay >= 60 ? `+${mins(Math.max(d.dDelay, d.aDelay))} min` : 'À l’heure';
    return `<button class="row" data-status="${d.st}" data-dep="${esc(d.num)}"${isNext ? ' data-next' : ''}>
      <span class="row__t${d.canceled ? ' strike' : ''}">${fmtT(d.depSch)}</span>
      <span class="row__mid"><span class="row__arr">${d.canceled ? '—' : (d.dDelay >= 60 ? `part ${fmtT(d.dep)} · ` : '') + 'arr. ' + fmtT(d.arr)}</span><span class="row__k">${esc(d.kind)} ${esc(d.num)}${isTaken ? ' · <b>mon train</b>' : isNext && v.st !== 'ok' ? ' · <b>prochain départ réel</b>' : ''}</span></span>
      <span class="row__v">${!d.canceled && voie(d.num, c.from) ? `<small>voie</small>${esc(voie(d.num, c.from))}` : ''}</span>
      <span class="row__s">${state}</span></button>`;
  }).join('');
  const sits = routeSits(c, v.list);
  return `${sourceNote()}
  <header class="route">
    <a class="back" href="#accueil">← Mes favoris</a>
    <h1 class="route__h"><span>${esc(stName(c.from))}</span><span class="arrow">→</span><span>${esc(stName(c.to))}</span></h1>
    <div class="route__ctl"><button class="swap" id="favtg" aria-pressed="${isFav(fav)}">${icon('star', 16)}<span>${isFav(fav) ? 'Dans mes favoris' : 'Ajouter aux favoris'}</span></button>
    <a class="swap" href="#trajet-${esc(c.to)}-${esc(c.from)}">${swapIcon}<span>Sens inverse${isFav(rev) ? '' : ''}</span></a></div>
  </header>
  ${tk ? takenCard(tk) : ''}
  <section class="verdict" data-status="${tk && tk.focus ? tk.st : v.st}">${radar()}
    <p class="verdict__big">${tk && tk.focus ? tk.big : v.big}</p><p class="verdict__sub">${tk && tk.focus ? tk.sub : v.sub}</p></section>
  <section class="block"><div class="block__h"><h2>Prochains départs</h2><span class="rr-time">${S.M.source === 'live' ? 'mis à jour ' + fmtT(S.M.at / 1000) : ''}</span></div>
    <div class="board">${board || '<p class="muted">Aucun train direct dans le flux pour les prochaines heures.</p>'}</div>
    <p class="hint">Touchez un train pour le détail, ou pour le suivre et être prévenu de l’heure de départ. ${S.plat.at ? `Voies : écrans en gare SNCF, ${S.plat.src === 'direct' ? 'lues en direct' : 'relevées'} à ${fmtT(S.plat.at / 1000)} ; elles peuvent changer, vérifiez en gare.` : 'Voies : affichées dès que la SNCF les publie.'}</p></section>
  ${sits.length ? `<section class="block"><div class="block__h"><h2>À savoir sur ce trajet</h2></div><div class="msgs">${sits.map(s => `<button class="msg" data-status="${s.status}" data-sit="${esc(s.id)}"><span class="msg__i">${icon(s.status)}</span><span>${s.forNum ? `<b>Train ${esc(s.forNum)}</b> · ` : ''}${esc(s.title.length > 110 ? s.title.slice(0, 108) + '…' : s.title)}</span></button>`).join('')}</div></section>` : ''}
  ${roadBlock(c.to)}
  ${relBlock(c)}`;
}
const stShort = u => { const n = stName(u); return n.length > 16 ? n.split(/[ -]/)[0] : n; };
const swapIcon = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h9.5M10 2.5L12.5 5 10 7.5"/><path d="M13 11H3.5M6 8.5L3.5 11 6 13.5"/></svg>';
function relBlock(c) {
  const R = reliability(c.from, c.to);
  let body;
  if (!R) body = `<p class="muted">${esc(S.statsErr || 'Chargement de l’historique…')}</p>`;
  else if (!R.days || !R.slots.length) body = `<p class="muted">RailRadar archive le flux temps réel toutes les 20 minutes depuis le 16 décembre 2026. Les premiers chiffres de ponctualité de ce trajet apparaîtront ici dès qu’une journée complète sera archivée, et deviendront fiables après une à deux semaines.</p>`;
  else body = `<div class="rel">${R.slots.map(s => {
    const pct = Math.round(s.ok / s.n * 100), enough = s.n >= 8;
    return `<div class="rel__row"><span class="rel__l">${s.l}<small>${s.h0} h – ${s.h1 === 24 ? 'minuit' : s.h1 + ' h'}</small></span>
      <span class="rel__bar"><i style="width:${enough ? pct : 0}%" data-q="${pct >= 90 ? 'ok' : pct >= 75 ? 'delay' : 'major'}"></i></span>
      <span class="rel__v">${enough ? pct + ' %' : '—'}<small>${enough ? `${s.canc ? s.canc + ' suppr. · ' : ''}${s.n} passages` : 'trop peu de données'}</small></span></div>`;
  }).join('')}</div><p class="hint">Part des trains arrivés avec moins de 5 min de retard, sur ${R.days} jour${R.days > 1 ? 's' : ''} archivé${R.days > 1 ? 's' : ''} depuis le ${esc(R.since || '')}. Calcul RailRadar à partir du flux temps réel SNCF.</p>`;
  return `<section class="block"><div class="block__h"><h2>Ce trajet est-il fiable ?</h2></div>${body}</section>`;
}
function mountTrajet() {
  const main = $('#main');
  const fb = $('#favtg'); fb && (fb.onclick = () => { const c = current(); toggleFav({ type: 'route', a: c.from, b: c.to }); });
  const cc = current(); cc && loadTomTom(cc.to);
  main.addEventListener('click', e => {
    const d = e.target.closest('[data-dep]'); if (d) return openTrain(d.dataset.dep, true);
    const s = e.target.closest('[data-sit]'); if (s) return openSit(s.dataset.sit);
    const k = e.target.closest('[data-taken]'); if (k) { if (k.dataset.taken === 'stop') { S.taken = null; store.set('taken', null); render(); toast('Suivi arrêté', 'ok'); } else if (k.dataset.taken === 'share') shareTrip(S.taken); else openTrain(S.taken.num, true); }
  });
}

/* ---------- À venir sur mes trajets : grèves, travaux ----------
   Un message officiel compte s'il cite un train qui fait habituellement ce trajet
   (trains du jour + historique archivé), ou, sans liste de trains, l'une des deux gares. */
function usualNums(a, b) {
  const nums = new Set(), A = new Set(), B = new Set();
  for (const s of S.M.stations.values()) { if (sameSt(s.uic, a)) A.add(s.uic); if (sameSt(s.uic, b)) B.add(s.uic); }
  for (const t of S.M.trains) { const i = t.stops.findIndex(x => A.has(x.uic)); if (i >= 0 && t.stops.some((x, k) => k > i && B.has(x.uic))) nums.add(t.num); }
  for (const [num, t] of Object.entries((S.stats && S.stats.trains) || {})) { const i = t.s.findIndex(x => A.has(x[0])); if (i >= 0 && t.s.some((x, k) => k > i && B.has(x[0]))) nums.add(num); }
  return nums;
}
const sitTag = s => /mouvement social|greve/.test(norm(s.title + ' ' + s.detail)) ? 'Grève' : (s.status === 'works' || /travaux/.test(norm(s.title + ' ' + s.detail))) ? 'Travaux' : s.upcoming ? 'À venir' : 'En cours';
function comingSits() {
  const now = nowMs(), out = new Map();
  for (const f of S.favs) {
    if (f.type !== 'route') continue;
    const nums = usualNums(f.a, f.b);
    for (const s of S.M.sits) {
      if (s.end < now || s.status === 'unknown') continue;
      const tag = sitTag(s); if (tag !== 'Grève' && tag !== 'Travaux') continue;
      const hit = s.trainNums.length ? s.trainNums.some(n => nums.has(n)) : s.stations.some(x => sameSt(x.uic, f.a) || sameSt(x.uic, f.b));
      if (!hit) continue;
      const k = s.title; if (!out.has(k)) out.set(k, { s, tag, routes: [] });
      const r = `${stName(f.a)} → ${stName(f.b)}`; if (!out.get(k).routes.includes(r)) out.get(k).routes.push(r);
    }
  }
  return Array.from(out.values()).sort((x, y) => (y.tag === 'Grève') - (x.tag === 'Grève')).slice(0, 5);
}
function comingBlock() {
  const l = comingSits(); if (!l.length) return '';
  return `<section class="block"><div class="block__h"><h2>À venir sur vos trajets</h2></div><div class="msgs">${l.map(x => `<button class="msg" data-status="${x.s.status === 'unknown' ? 'works' : x.s.status}" data-sit="${esc(x.s.id)}"><span class="msg__i">${icon(x.tag === 'Grève' ? 'major' : 'works')}</span><span><span class="tag">${x.tag}</span>${esc(x.s.title.length > 120 ? x.s.title.slice(0, 118) + '…' : x.s.title)}<small class="msg__r">${esc(x.routes.join(' · '))}</small></span></button>`).join('')}</div>
    <p class="hint">Messages officiels SNCF qui citent vos trains habituels ou vos gares. Vous êtes prévenu dès qu’un nouveau message apparaît.</p></section>`;
}
function sitAlerts(first) {
  if (S.cfg.alerts === 'off') return;
  const seen = S.notified.sits || {}, l = comingSits(), now = Date.now();
  for (const x of l) {
    if (seen[x.s.id]) continue; seen[x.s.id] = now;
    if (first && !S.notified.sitsInit) continue; // premier lancement : on ne réveille pas pour l'existant
    const msg = `${x.tag} · ${x.routes[0]} : ${x.s.title}`;
    toast(msg, 'delay');
    try { if (S.M.source === 'live' && 'Notification' in window && Notification.permission === 'granted') new Notification('RailRadar', { body: msg, tag: 'sit' + x.s.id }); } catch (e) {}
  }
  for (const k in seen) if (now - seen[k] > 20 * 864e5) delete seen[k];
  S.notified.sits = seen; S.notified.sitsInit = 1; store.set('notified', S.notified);
}

/* ---------- Bilan de la semaine ----------
   À partir des journées archivées par le robot (branche data, un fichier par jour, déjà terminées).
   Chaque journée est résumée une fois pour vos trajets puis gardée sur l'appareil. */
const DAY_URL = d => `https://raw.githubusercontent.com/bdaurat/railradar/data/day/${d}.json`;
const dayShift = n => new Intl.DateTimeFormat('fr-CA', { timeZone: TZ }).format(new Date(nowMs() - n * 864e5));
const weekAgo = () => dayShift(7);
S.week = null; S.weekBusy = false;
async function loadWeek() {
  if (S.weekBusy || !S.M) return; S.weekBusy = true;
  const routes = S.favs.filter(f => f.type === 'route'), mine = store.get('mytrips', []);
  const cache = store.get('weekcache', {}), out = { days: 0, routes: {}, mine: [] };
  for (let n = 1; n <= 7; n++) {
    const d = dayShift(n);
    const need = routes.filter(f => !cache[d + '|' + favKey(f)]), needMine = mine.filter(x => x.day === d && !cache[d + '|t' + x.num]);
    if (need.length || needMine.length) {
      let day = null;
      try { const r = await fetch(DAY_URL(d), { cache: 'force-cache' }); if (r.ok) day = await r.json(); } catch (e) {}
      if (!day) { for (const f of need) cache[d + '|' + favKey(f)] = { none: 1 }; continue; }
      for (const f of need) {
        const A = new Set(), B = new Set(); for (const st of S.M.stations.values()) { if (sameSt(st.uic, f.a)) A.add(st.uic); if (sameSt(st.uic, f.b)) B.add(st.uic); }
        const sum = { n: 0, late: 0, big: 0, canc: 0, lost: 0 };
        for (const t of Object.values(day.trains)) {
          const i = t.s.findIndex(x => A.has(x[0])); if (i < 0) continue; const j = t.s.findIndex((x, k) => k > i && B.has(x[0])); if (j < 0) continue;
          sum.n++; if (t.c || t.s[i][3] || t.s[j][3]) { sum.canc++; continue; }
          const dl = t.s[j][2]; if (dl >= 300) { sum.late++; sum.lost += Math.round(dl / 60); } if (dl >= 1800) sum.big++;
        }
        cache[d + '|' + favKey(f)] = sum;
      }
      for (const x of needMine) { const t = day.trains[x.num]; if (!t) { cache[d + '|t' + x.num] = { none: 1 }; continue; }
        const j = t.s.findIndex(y => sameSt(y[0], x.to)); cache[d + '|t' + x.num] = { k: t.k, c: t.c, dl: j >= 0 ? t.s[j][2] : 0, num: x.num, day: d }; }
    }
    let any = false;
    for (const f of routes) { const v = cache[d + '|' + favKey(f)]; if (!v || v.none) continue; any = true; const R = out.routes[favKey(f)] || (out.routes[favKey(f)] = { f, n: 0, late: 0, big: 0, canc: 0, lost: 0 }); for (const k of ['n', 'late', 'big', 'canc', 'lost']) R[k] += v[k]; }
    for (const x of mine.filter(y => y.day === d)) { const v = cache[d + '|t' + x.num]; if (v && !v.none) out.mine.push(v); }
    if (any) out.days++;
  }
  for (const k of Object.keys(cache)) if (k.slice(0, 10) < dayShift(10)) delete cache[k];
  store.set('weekcache', cache); S.week = out; S.weekBusy = false;
  if (route() === 'accueil') render();
}
function weekBlock() {
  const W = S.week; if (!W) return '';
  const rows = Object.values(W.routes).filter(r => r.n);
  let body;
  if (!W.days) body = `<p class="muted" style="margin:12px 0 0">RailRadar archive le trafic depuis le 16 décembre 2026. Le bilan de vos 7 derniers jours se remplit jour après jour, à partir de demain.</p>`;
  else body = `<div class="week">${rows.map(r => `<div class="week__r"><b>${esc(stName(r.f.a))} → ${esc(stName(r.f.b))}</b>
      <div class="week__n"><span><i>${r.n}</i>trains</span><span data-status="delay"><i>${r.late}</i>en retard</span><span data-status="major"><i>${r.canc}</i>supprimés</span><span><i>${r.lost}</i>min perdues</span></div></div>`).join('')}</div>
    ${W.mine.length ? `<p class="week__mine">Vos trains suivis : ${W.mine.length}, dont ${W.mine.filter(x => x.c).length} supprimé(s) et ${W.mine.filter(x => !x.c && x.dl >= 300).length} en retard.${W.mine.filter(x => !x.c && x.dl >= 1800).map(x => ` Le ${esc(x.num)} du ${esc(x.day.slice(8))}/${esc(x.day.slice(5, 7))} est arrivé avec ${mins(x.dl)} min de retard : <a href="${G30_URL(x.k)}" target="_blank" rel="noopener">demander une compensation</a>.`).join('')}</p>` : ''}`;
  return `<section class="block"><div class="block__h"><h2>Bilan des 7 derniers jours</h2>${W.days ? `<span class="rr-time">${W.days} jour${W.days > 1 ? 's' : ''}</span>` : ''}</div>${body}
    <p class="hint">Tous les trains directs de vos trajets, retard à l’arrivée d’au moins 5 min. « Minutes perdues » : somme de ces retards. Pour un bilan de vos propres trains, touchez « Je prends ce train » avant de partir.</p></section>`;
}

/* ---------- Accueil : mes favoris ---------- */
function resolveFav(f) {
  const M = S.M; if (!M) return null;
  if (f.type === 'route') {
    if (!M.stations.get(f.a) || !M.stations.get(f.b)) return null;
    const v = verdict({ from: f.a, to: f.b }), x = v.first, r = v.firstReal, late = x ? Math.max(x.dDelay, x.aDelay) : 0;
    let note, chip;
    if (!x) { note = 'Aucun train direct dans les 6 prochaines heures'; chip = '—'; }
    else if (x.canceled) { note = `Le ${fmtT(x.depSch)} est supprimé${r ? ` · plan B ${fmtT(r.dep)}${voie(r.num, f.a) ? ' voie ' + voie(r.num, f.a) : ''}, arr. ${fmtT(r.arr)}` : ''}`; chip = 'Supprimé'; }
    else if (late >= 300) { note = `Le ${fmtT(x.depSch)} part à ${fmtT(x.dep)} · arr. ${fmtT(x.arr)}`; chip = `+${mins(late)} min`; }
    else { note = `Prochain ${fmtT(x.dep)}${voie(x.num, f.a) ? ' voie ' + voie(x.num, f.a) : ''}, ${inMin(x.dep - nowS())} · arr. ${fmtT(x.arr)}`; chip = 'À l’heure'; }
    const rt = roadTop(f.b); if (rt) note += ` · route : ${rt}`;
    return { f, kind: f.at ? `Trajet · dès ${f.at} h` : 'Trajet', name: `${stName(f.a)} → ${stName(f.b)}`, status: v.st, note, chip, v, href: `#trajet-${f.a}-${f.b}` };
  }
  if (f.type === 'station') {
    const s = M.stationInfo(f.id); if (!s) return null;
    const note = s.canceled ? `${s.canceled} suppression${s.canceled > 1 ? 's' : ''} · ${s.delayed} en retard` : s.delayed ? `${s.delayed} train${s.delayed > 1 ? 's' : ''} en retard sur ${s.calls.length}` : s.calls.length ? `${s.calls.length} passages dans les 3 h, à l’heure` : 'Aucun passage dans les 3 h';
    return { f, kind: 'Gare', name: s.name, status: s.calls.length ? s.status : 'unknown', note, chip: s.canceled ? 'Suppr.' : s.delayed ? 'Retards' : s.calls.length ? 'À l’heure' : '—' };
  }
  const t = (M.byNum.get(f.id) || [])[0];
  if (!t) return { f, kind: 'Train ' + f.id, name: 'Train ' + f.id, status: 'unknown', note: 'Ne circule pas dans le flux du jour', chip: '—' };
  return { f, kind: `${t.kind} ${t.num}`, name: `${t.origin} → ${t.dest}`, status: t.canceled ? 'major' : t.status, note: t.canceled ? 'Supprimé aujourd’hui' : t.delayNow >= 60 ? `Retard actuel ${mins(t.delayNow)} min` : 'À l’heure', chip: t.canceled ? 'Supprimé' : t.delayNow >= 60 ? `+${mins(t.delayNow)} min` : 'À l’heure' };
}
const dayLabel = () => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ }).format(new Date(nowMs()));
function vHome() {
  if (!S.favs.length) return vOnboard();
  const h = hourParis(), act = S.favs.filter(f => f.type === 'route' && (f.at || 0) <= h).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  const rows = S.favs.map((f, i) => Object.assign(resolveFav(f) || { f, kind: '', name: 'Favori introuvable', status: 'unknown', note: '', chip: '—' }, { i }))
    .sort((a, b) => (b.f === act) - (a.f === act));
  // Une grande gare a presque toujours un retard quelque part : le verdict du jour ne regarde que vos trajets et vos trains.
  const hit = rows.filter(r => r.f.type !== 'station' && (r.status === 'delay' || r.status === 'major')).sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status]);
  const tk = takenState();
  let st, big, sub;
  if (tk && tk.focus && !tk.missing) { st = tk.st; big = tk.big; sub = tk.sub; }
  else if (!hit.length) { st = 'ok'; big = 'Tout roule.'; sub = `Rien à signaler sur ${rows.length > 1 ? `vos ${rows.length} favoris` : 'votre favori'}.`; }
  else {
    const t = hit[0], more = hit.length > 1 ? ` Et ${hit.length - 1} autre${hit.length > 2 ? 's' : ''} favori${hit.length > 2 ? 's' : ''} perturbé${hit.length > 2 ? 's' : ''}.` : '';
    st = t.status; big = t.f.type === 'route' && t.v.first ? esc(t.v.big) : `${esc(t.kind)} : ${esc(t.chip.toLowerCase())}.`;
    sub = (t.f.type === 'route' && t.v.first ? `${esc(t.name)}. ${esc(t.v.sub)}` : `${esc(t.name)} · ${esc(t.note)}`) + more;
  }
  const single = S.favs.filter(f => f.type === 'route');
  const suggestBack = single.length === 1 && !isFav({ type: 'route', a: single[0].b, b: single[0].a }) ? single[0] : null;
  return `${sourceNote()}
  <p class="home__date">${esc(dayLabel())}</p>
  ${tk ? takenCard(tk) : ''}
  <section class="verdict" data-status="${st}">${radar()}<p class="verdict__big">${big}</p><p class="verdict__sub">${sub}</p></section>
  <section class="block"><div class="block__h"><h2>Mes favoris</h2><span class="rr-time">${S.M.source === 'live' ? 'mis à jour ' + fmtT(S.M.at / 1000) : ''}</span></div>
    <div class="favs">${rows.map(r => `<${r.href ? `a href="${r.href}"` : 'button'} class="fav" data-status="${r.status}" data-fav="${r.i}">
      <span class="fav__k">${esc(r.kind)}</span><span class="fav__n">${esc(r.name)}</span><span class="fav__note">${esc(r.note)}</span>
      <span class="fav__s">${esc(r.chip)}</span></${r.href ? 'a' : 'button'}>`).join('')}</div>
    ${suggestBack ? `<button class="addback" data-addback>+ Ajouter le retour ${esc(stName(suggestBack.b))} → ${esc(stName(suggestBack.a))}</button>` : ''}
    <button class="rr-btn" id="add" style="margin-top:14px">Ajouter un favori</button>
    <p class="hint">Un retour se crée comme un trajet : vous pouvez en avoir plusieurs, vers des gares différentes. L’heure à partir de laquelle chacun passe en premier se règle dans Réglages.</p></section>
  ${comingBlock()}
  ${weekBlock()}`;
}
function mountHome() {
  const m = $('#main'); if ($('#obgo')) return mountOnboard();
  const add = $('#add'); add && (add.onclick = openAdd);
  m.addEventListener('click', e => {
    const ab = e.target.closest('[data-addback]'); if (ab) { const r = S.favs.find(f => f.type === 'route'); toggleFav({ type: 'route', a: r.b, b: r.a }); return; }
    const k = e.target.closest('[data-taken]'); if (k) { if (k.dataset.taken === 'stop') { S.taken = null; store.set('taken', null); render(); toast('Suivi arrêté', 'ok'); } else if (k.dataset.taken === 'share') shareTrip(S.taken); else openTrain(S.taken.num, true); return; }
    const si = e.target.closest('[data-sit]'); if (si) return openSit(si.dataset.sit);
    const b = e.target.closest('button[data-fav]'); if (!b) return;
    const f = S.favs[+b.dataset.fav]; if (f.type === 'station') openStation(f.id); else if (f.type === 'train') { if (S.M.byNum.get(f.id)) openTrain(f.id); else toast('Ce train ne circule pas dans le flux du jour', 'unknown'); }
  });
}
function openAdd() {
  sheet(`${sheetHead('Ajouter un favori', 'Recherche', null)}
    <div class="rr-seg" id="addseg" style="margin:12px 0"><span class="rr-thumb"></span><button aria-pressed="true" data-k="route">Trajet</button><button aria-pressed="false" data-k="station">Gare</button><button aria-pressed="false" data-k="train">Train</button></div>
    <div id="addbody"></div>`);
  wireSheet(null);
  let kind = 'route', a = null;
  const seg = $('#addseg'), th = $('.rr-thumb', seg);
  const move = b => { th.style.left = b.offsetLeft + 'px'; th.style.width = b.offsetWidth + 'px'; };
  const body = () => {
    const ph = kind === 'train' ? 'Numéro de train (ex. 6194)' : kind === 'route' ? (a ? `Gare d’arrivée` : 'Gare de départ') : 'Nom de la gare';
    $('#addbody').innerHTML = `${a && kind === 'route' ? `<p class="muted" style="margin:0 0 8px">Départ : <b>${esc(a.name)}</b></p>` : ''}<label class="field"><span class="faint">${icon('search')}</span><input id="addq" placeholder="${esc(ph)}" autocomplete="off" inputmode="${kind === 'train' ? 'numeric' : 'text'}"></label><div class="list" id="addres" style="margin-top:6px"></div>`;
    const inp = $('#addq'), res = $('#addres');
    inp.oninput = () => {
      const q = inp.value.trim();
      if (kind === 'train') {
        const nums = q ? Array.from(S.M.byNum.keys()).filter(n => n.startsWith(q)).slice(0, 10) : [];
        res.innerHTML = nums.map(n => { const t = S.M.byNum.get(n)[0]; return `<button class="item" data-pick="${esc(n)}"><span class="item__t"><span class="rr-line">${esc(t.kind)} ${esc(n)}</span></span><span class="item__m">${esc(t.origin)} → ${esc(t.dest)}</span></button>`; }).join('') || (q ? `<button class="item" data-pick="${esc(q)}"><span class="item__t">Suivre le train ${esc(q)}</span><span class="item__m">Absent du flux du jour, il sera suivi dès qu’il circule.</span></button>` : '');
      } else res.innerHTML = S.M.searchStations(q, 8).map(s => `<button class="item" data-pick="${esc(s.uic)}"><span class="item__t">${esc(s.name)}</span></button>`).join('');
    };
    res.onclick = e => {
      const b = e.target.closest('[data-pick]'); if (!b) return; const v = b.dataset.pick;
      if (kind === 'train') addF({ type: 'train', id: v });
      else if (kind === 'station') addF({ type: 'station', id: v });
      else if (!a) { a = S.M.stations.get(v); body(); $('#addq').focus(); }
      else addF({ type: 'route', a: a.uic, b: v });
    };
    inp.focus();
  };
  const addF = f => { if (!isFav(f)) { S.favs.push(f); saveFavs(); } closeSheet(); toast('Ajouté aux favoris', 'ok'); render(); };
  seg.onclick = e => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; a = null; $$('button', seg).forEach(x => x.setAttribute('aria-pressed', x === b)); move(b); body(); };
  requestAnimationFrame(() => move($('[aria-pressed="true"]', seg))); body();
}

/* ---------- Mon train (suivi, alerte départ, G30, plan B) ---------- */
const G30_URL = kind => /INOUI|Intercit/i.test(kind) ? 'https://www.sncf-voyageurs.com/fr/contactez-nous/en-cas-de-retard/tgv-inoui-intercites/' : 'https://www.sncf-connect.com/aide/retard-de-votre-train-et-remboursement';
function tripState(tp) {
  const t = (S.M.byNum.get(tp.num) || [])[0]; if (!t) return { missing: true };
  const i = t.stops.findIndex(s => sameSt(s.uic, tp.from)); const j = t.stops.findIndex((s, k) => k > i && sameSt(s.uic, tp.to));
  if (i < 0 || j < 0) return { missing: true, t };
  const A = t.stops[i], B = t.stops[j], now = nowS();
  const depEst = A.dep || A.arr, arrEst = B.arr || B.dep;
  const canceled = t.canceled || A.skipped || B.skipped;
  const leave = depEst - (S.cfg.walk || 0) * 60;
  const phase = canceled ? 'canceled' : now > arrEst + 300 ? 'arrived' : now >= depEst ? 'onboard' : 'before';
  let pos = i; for (let k = i; k <= j; k++) if ((t.stops[k].dep || t.stops[k].arr) <= now) pos = k;
  const progress = phase === 'onboard' ? Math.min(1, Math.max(0, (now - depEst) / Math.max(60, arrEst - depEst))) : phase === 'arrived' ? 1 : 0;
  const status = canceled ? 'major' : B.delay >= 1800 ? 'major' : (B.delay >= 300 || A.delay >= 300) ? 'delay' : 'ok';
  return { t, i, j, A, B, depEst, depSch: depEst - A.delay, arrEst, arrSch: arrEst - B.delay, canceled, leave, phase, pos, progress, status, now };
}
function takenState() {
  if (!S.taken) return null;
  if (S.taken.day && S.taken.day !== todayKey()) { S.taken = null; store.set('taken', null); return null; }
  const st = tripState(S.taken); if (st.missing) return { num: S.taken.num, missing: true };
  let big, sub;
  if (st.phase === 'canceled') { big = 'Votre train est supprimé.'; sub = 'Le prochain départ réel est indiqué dans le tableau.'; }
  else if (st.phase === 'before') { const l = st.leave - st.now; big = l <= 0 ? 'Partez maintenant.' : `Partez ${inMin(l)}.`; const vo = voie(S.taken.num, st.A.uic); sub = `Départ ${st.A.delay >= 60 ? `estimé ${fmtT(st.depEst)} (+${mins(st.A.delay)} min)` : `à ${fmtT(st.depEst)}, à l’heure`}${vo ? `, voie ${vo}` : ', voie pas encore affichée'}. ${S.cfg.walk} min pour rejoindre la gare.`; }
  else if (st.phase === 'onboard') { big = `Arrivée ${fmtT(st.arrEst)}.`; sub = st.B.delay >= 60 ? `Prévue ${fmtT(st.arrSch)}, +${mins(st.B.delay)} min. Prochain arrêt : ${stName(st.t.stops[Math.min(st.pos + 1, st.j)].uic)}.` : `À l’heure. Prochain arrêt : ${stName(st.t.stops[Math.min(st.pos + 1, st.j)].uic)}.`; }
  else { big = `Arrivé à ${fmtT(st.arrEst)}.`; sub = st.B.delay >= 60 ? `Avec ${mins(st.B.delay)} min de retard.` : 'À l’heure.'; }
  return Object.assign(st, { num: S.taken.num, big: esc(big), sub: esc(sub), st: st.status, focus: st.phase !== 'arrived' });
}
function takenCard(tk) {
  if (tk.missing) return `<section class="taken"><span>Mon train ${esc(tk.num)} n’est plus dans le flux.</span><button class="rr-iconbtn" data-taken="stop" aria-label="Arrêter">${icon('close')}</button></section>`;
  const g30 = !tk.canceled && tk.B.delay >= 1800 ? `<a class="g30" href="${G30_URL(tk.t.kind)}" target="_blank" rel="noopener"><b>${mins(tk.B.delay)} min de retard à l’arrivée : demandez votre compensation.</b><span>${/INOUI|Intercit/i.test(tk.t.kind) ? 'Garantie G30 (TGV INOUI, Intercités).' : 'Règles selon le train (TER : régionales, OUIGO : propres).'} Retard calculé par RailRadar d’après le flux ; la décision revient au transporteur.</span></a>` : '';
  return `<section class="taken" data-status="${tk.st}">
    <div class="taken__top"><span class="rr-overline">Mon train</span><span class="rr-line">${esc(tk.t.kind)} ${esc(tk.num)}</span><span class="grow"></span>
      <button class="rr-iconbtn" data-taken="share" aria-label="Partager le suivi">${icon('share')}</button><button class="rr-iconbtn" data-taken="stop" aria-label="Ne plus suivre">${icon('close')}</button></div>
    <div class="taken__bar"><i style="width:${Math.round(tk.progress * 100)}%"></i></div>
    <div class="taken__ends rr-time"><span>${fmtT(tk.depEst)} ${esc(stName(tk.A.uic))}</span><span>${esc(stName(tk.B.uic))} ${fmtT(tk.arrEst)}</span></div>${g30}</section>`;
}
function shareLink(tp) { return 'https://bdaurat.github.io/railradar/#suivi-' + tp.num + '-' + tp.from + '-' + tp.to; }
async function shareTrip(tp) {
  const url = shareLink(tp), text = `Suivez mon train ${tp.num} (${stName(tp.from)} → ${stName(tp.to)}) en direct`;
  try { if (navigator.share) { await navigator.share({ title: 'RailRadar', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Lien de suivi copié', 'ok'); } catch (e) { toast('Copie impossible ici : ' + url, 'unknown'); }
}
function takeTrain(num) {
  const c = current(); if (!c) return;
  S.taken = { num, from: c.from, to: c.to, day: todayKey() }; store.set('taken', S.taken);
  const log = store.get('mytrips', []).filter(x => x.day >= weekAgo()); if (!log.some(x => x.day === S.taken.day && x.num === num)) log.push(S.taken); store.set('mytrips', log);
  closeSheet(); toast('Train suivi : on vous dira quand partir', 'ok'); render();
}

/* ---------- Alertes silencieuses : seulement si ça change le départ ---------- */
/* Une « décision » par trajet favori (prochain départ des 3 h) + le train suivi.
   Mode « si ça change » : on ne prévient que d'un nouveau problème ou d'un retour à la normale. */
function decisions() {
  const out = [];
  const tk = takenState();
  if (tk && !tk.missing && tk.phase === 'before') out.push({ id: 'taken', key: `${tk.num}:${tk.canceled ? 'X' : Math.floor(tk.A.delay / 300)}`, bad: tk.canceled || tk.A.delay >= 300, msg: tk.canceled ? `Votre ${fmtT(tk.depSch)} est supprimé.` : tk.A.delay >= 300 ? `Votre ${fmtT(tk.depSch)} part avec ${mins(tk.A.delay)} min de retard (${fmtT(tk.depEst)}).` : `Votre ${fmtT(tk.depSch)} est de nouveau à l’heure.` });
  for (const f of S.favs) {
    if (f.type !== 'route') continue;
    const v = verdict({ from: f.a, to: f.b }), x = v.first; if (!x || x.depSch - nowS() > 3 * 3600) continue;
    out.push({ id: favKey(f), key: `${x.num}:${x.canceled ? 'X' : Math.floor(Math.max(x.dDelay, x.aDelay) / 300)}`, bad: v.st !== 'ok', msg: `${stName(f.a)} → ${stName(f.b)} : ${v.big.replace(/\.$/, '')}. ${v.sub}` });
  }
  return out;
}
function smartAlert(first) {
  if (S.cfg.alerts === 'off') return;
  const prevAll = S.notified.dec || {}, next = {};
  for (const d of decisions()) {
    next[d.id] = { key: d.key, bad: d.bad };
    const prev = prevAll[d.id];
    if (first || !prev || prev.key === d.key) continue;
    if (!d.bad && !(prev.bad || S.cfg.alerts === 'all')) continue;
    toast(d.msg, d.bad ? 'delay' : 'ok');
    try { if (S.M.source === 'live' && 'Notification' in window && Notification.permission === 'granted') new Notification('RailRadar', { body: d.msg, tag: d.id }); } catch (e) {}
  }
  S.notified.dec = next; store.set('notified', S.notified);
}
function departureCheck() {
  const tk = takenState(); if (!tk || tk.missing || tk.phase !== 'before') return;
  const big = $('.verdict__big'); if (big && route() === 'accueil') { const l = tk.leave - tk.now; big.textContent = l <= 0 ? 'Partez maintenant.' : `Partez ${inMin(l)}.`; }
  const key = 'leave:' + tk.num + ':' + todayKey();
  if (tk.leave - tk.now <= 0 && !S.notified[key] && S.cfg.alerts !== 'off') {
    S.notified[key] = Date.now(); store.set('notified', S.notified);
    const msg = `Partez maintenant : le ${fmtT(tk.depSch)} part à ${fmtT(tk.depEst)} de ${stName(tk.A.uic)}.`;
    toast(msg, 'delay');
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('RailRadar', { body: msg, tag: key }); } catch (e) {}
  }
}
setInterval(departureCheck, 20000);

/* ---------- Premier lancement ---------- */
let ob = { a: null, b: null };
function vOnboard() {
  return `${sourceNote()}<section class="onboard">${radar()}
    <p class="rr-overline">Bienvenue</p>
    <h1 class="onboard__h">Quel train prenez-vous souvent&nbsp;?</h1>
    <p class="lead">Indiquez votre trajet. RailRadar vous dit chaque jour s’il roule, quand partir, et quoi faire si ça coince.</p>
    <div class="obf"><label class="field"><span class="obf__k">De</span><input id="oba" placeholder="Gare de départ" autocomplete="off" value="${esc(ob.a ? ob.a.name : '')}"></label><div class="list sug" id="sga"></div>
    <label class="field"><span class="obf__k">À</span><input id="obb" placeholder="Gare d’arrivée" autocomplete="off" value="${esc(ob.b ? ob.b.name : '')}"></label><div class="list sug" id="sgb"></div></div>
    <button class="rr-btn rr-btn--primary big" id="obgo" ${ob.a && ob.b ? '' : 'disabled'}>C’est mon trajet</button>
    <p class="hint">Ensuite, ajoutez vos retours, d’autres trajets, des gares ou des trains précis.</p></section>`;
}
function mountOnboard() {
  const wire = (k, inp, sug) => {
    inp.oninput = () => { ob[k] = null; $('#obgo').disabled = true; sug.innerHTML = S.M.searchStations(inp.value, 5).map(s => `<button class="item sug__i" data-u="${esc(s.uic)}"><span class="item__t">${esc(s.name)}</span></button>`).join(''); };
    sug.onclick = e => { const b = e.target.closest('[data-u]'); if (!b) return; ob[k] = S.M.stations.get(b.dataset.u); inp.value = ob[k].name; sug.innerHTML = ''; $('#obgo').disabled = !(ob.a && ob.b); if (k === 'a' && !ob.b) $('#obb').focus(); };
  };
  wire('a', $('#oba'), $('#sga')); wire('b', $('#obb'), $('#sgb'));
  $('#obgo').onclick = () => { if (!ob.a || !ob.b) return; S.favs.push({ type: 'route', a: ob.a.uic, b: ob.b.uic }); ob = { a: null, b: null }; saveFavs(); render(); };
}

/* ---------- Fiche train ---------- */
function openTrain(num, fromBoard) {
  const t = (S.M.byNum.get(num) || [])[0]; if (!t) return toast('Train introuvable dans le flux', 'unknown');
  const now = nowS(), c = current();
  const items = t.stops.map((s, i) => {
    const tt = s.dep || s.arr, past = tt < now;
    const st = s.skipped ? 'major' : s.delay >= 1800 ? 'major' : s.delay >= 300 ? 'delay' : 'ok';
    const mine = c && (sameSt(s.uic, c.from) || sameSt(s.uic, c.to));
    return `<li data-status="${st}"><span class="rr-time" style="color:${past ? 'var(--ink-faint)' : 'var(--ink)'}">${fmtT(tt)}</span><span class="dot" style="--c:var(--status-${st})"></span>
      <span class="${s.skipped ? 'skip' : ''}" style="font-weight:${mine || i === 0 || i === t.stops.length - 1 ? 700 : 500}">${esc(s.name || 'Arrêt ' + s.uic)}${mine ? ' <span class="rr-line">mon arrêt</span>' : ''}</span>
      <span class="delay" style="color:var(--c)">${s.skipped ? 'Non desservi' : (s.delay >= 60 ? '+' + mins(s.delay) : '') + (voie(t.num, s.uic) && !past ? `<span class="tv">v. ${esc(voie(t.num, s.uic))}</span>` : '')}</span></li>`;
  }).join('');
  const onRoute = c && t.stops.some(s => sameSt(s.uic, c.from)) && t.stops.some(s => sameSt(s.uic, c.to));
  const taken = S.taken && S.taken.num === num;
  sheet(`${sheetHead(`${t.origin} → ${t.dest}`, `${t.kind} ${t.num}`, { type: 'train', id: num })}
    <div class="tags">${pill(t.canceled ? 'major' : t.status, t.canceled ? 'Supprimé' : t.delayNow >= 300 ? 'Retard ' + mins(t.delayNow) + ' min' : 'À l’heure')}</div>
    ${onRoute && !t.canceled ? (taken ? `<p class="muted">Vous suivez ce train.</p>` : `<button class="rr-btn rr-btn--primary big" id="take" style="margin:12px 0">Je prends ce train</button><p class="hint" style="margin-top:0">On vous dira quand partir (${S.cfg.walk} min pour rejoindre la gare), on vous préviendra s’il change, et vous pourrez partager son suivi.</p>`) : ''}
    ${t.sits.length ? `<div class="msgs" style="margin:12px 0">${t.sits.map(s => `<button class="msg" data-status="${s.status}" data-sit="${esc(s.id)}"><span class="msg__i">${icon(s.status)}</span><span>${esc(s.title)}</span></button>`).join('')}</div>` : ''}
    <ol class="timeline">${items}</ol>
    <p class="hint">Horaires estimés en temps réel, retard inclus. Heure de Paris.</p>`);
  wireSheet({ type: 'train', id: num });
  const tb = $('#take'); tb && (tb.onclick = () => takeTrain(num));
}

/* ---------- Réseau : perturbations, carte, gares ---------- */
function vReseau() {
  const tabs = [['perturbations', 'Perturbations'], ['carte', 'Carte'], ['gares', 'Gares']];
  let body = '';
  if (S.rtab === 'perturbations') body = `<div class="toolbar" id="flt">${[['all', 'Tout'], ['major', 'Graves'], ['delay', 'Retards'], ['works', 'Travaux'], ['late', 'Trains en retard']].map(([k, l]) => `<button class="rr-chip" data-f="${k}" aria-pressed="${S.filter === k}">${l} <span class="rr-count" data-n="${k}"></span></button>`).join('')}</div>
    <label class="field" style="margin-bottom:12px"><span class="faint">${icon('search')}</span><input id="q" placeholder="Gare, train, mot-clé" value="${esc(S.q)}" autocomplete="off"></label><div class="list" id="evlist"></div>`;
  if (S.rtab === 'carte') body = `<div class="mapbox" id="mapbox"><canvas id="cv"></canvas><div class="sweep" aria-hidden="true"></div>
    <div class="legend">${pill('ok', 'À l’heure', true)}${pill('delay', 'Retard', true)}${pill('major', 'Grave', true)}</div><div class="maptip" id="tip" hidden></div>
    <div class="mapctl"><button id="zin" aria-label="Zoom avant">+</button><button id="zout" aria-label="Zoom arrière">−</button><button id="zfit" aria-label="Recentrer">${icon('pin', 18)}</button></div></div>
    <p class="hint">Chaque point est une gare, chaque trait un train. Touchez une gare.</p>`;
  if (S.rtab === 'gares') body = `<label class="field"><span class="faint">${icon('search')}</span><input id="gq" placeholder="Chercher une gare" autocomplete="off"></label>
    <div class="list" id="gres" style="margin-top:10px"></div>
    <button class="rr-btn" id="loc" style="margin-top:14px">${icon('pin')} Gares près de moi</button><div id="near"></div>`;
  return `${sourceNote()}<h1 class="page__h">Le réseau</h1>
  <div class="rr-seg" id="rtabs" style="margin-bottom:16px"><span class="rr-thumb"></span>${tabs.map(([k, l]) => `<button data-t="${k}" aria-pressed="${S.rtab === k}">${l}</button>`).join('')}</div>${body}`;
}
function mountReseau() {
  const seg = $('#rtabs'), th = $('.rr-thumb', seg);
  requestAnimationFrame(() => { const b = $('[aria-pressed="true"]', seg); th.style.left = b.offsetLeft + 'px'; th.style.width = b.offsetWidth + 'px'; });
  seg.onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; S.rtab = b.dataset.t; render(); };
  if (S.rtab === 'perturbations') mountEvents();
  if (S.rtab === 'carte') mountMap();
  if (S.rtab === 'gares') {
    const res = $('#gres');
    $('#gq').oninput = e => { res.innerHTML = S.M.searchStations(e.target.value, 8).map(s => { const i = S.M.stationInfo(s.uic); return `<button class="item" data-status="${i.status}" data-station="${esc(s.uic)}"><span class="item__icon">${icon(i.status)}</span><span class="item__t">${esc(s.name)}</span><span class="item__m">${i.delayed} en retard sur ${i.calls.length} passages (3 h)</span></button>`; }).join(''); };
    bindItems(res);
    $('#loc').onclick = () => {
      if (!navigator.geolocation) return toast('Localisation indisponible ici', 'unknown');
      navigator.geolocation.getCurrentPosition(p => near(p.coords.latitude, p.coords.longitude), () => toast('Localisation refusée ou indisponible dans cette fenêtre', 'unknown'), { timeout: 10000, maximumAge: 300000 });
    };
  }
}
function near(lat, lon) {
  const R = 6371, d2r = Math.PI / 180, seen = new Set();
  const dist = s => 2 * R * Math.asin(Math.sqrt(Math.sin((s.lat - lat) * d2r / 2) ** 2 + Math.cos(lat * d2r) * Math.cos(s.lat * d2r) * Math.sin((s.lon - lon) * d2r / 2) ** 2));
  const list = Array.from(S.M.stations.values()).filter(s => S.M.hub(s.uic) > 0).map(s => [dist(s), s]).filter(x => x[0] < 40).sort((a, b) => a[0] - b[0]).filter(x => !seen.has(x[1].name) && seen.add(x[1].name)).slice(0, 10);
  $('#near').innerHTML = `<div class="list" style="margin-top:12px">${list.map(([d, s]) => { const i = S.M.stationInfo(s.uic); return `<button class="item" data-status="${i.status}" data-station="${esc(s.uic)}"><span class="item__icon">${icon(i.status)}</span><span class="item__t">${esc(s.name)}</span><span class="item__m">${d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1).replace('.', ',') + ' km'} · ${i.delayed} en retard</span></button>`; }).join('') || '<p class="muted">Aucune gare suivie à moins de 40 km.</p>'}</div>`;
  bindItems($('#near'));
}
function bindItems(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-train],[data-station],[data-sit]'); if (!b) return;
    if (b.dataset.train) openTrain(b.dataset.train); else if (b.dataset.station) openStation(b.dataset.station); else openSit(b.dataset.sit);
  });
}

/* ---------- Réglages ---------- */
function vSettings() {
  const c = S.cfg, perm = 'Notification' in window ? Notification.permission : 'indisponible';
  const seg = (k, opts, v) => `<div class="rr-seg" data-seg="${k}"><span class="rr-thumb"></span>${opts.map(([val, l]) => `<button aria-pressed="${String(v) === String(val)}" data-v="${val}">${l}</button>`).join('')}</div>`;
  const tj = S.favs.map((f, i) => { const r = resolveFav(f); return `<div class="tjrow"><div><small class="kindl">${esc(r ? r.kind : '')}</small><b>${esc(r ? r.name : favKey(f))}</b></div>
    <div class="tjrow__ctl">${f.type === 'route' ? `<select class="sel" data-at="${i}" aria-label="Mis en avant dans le widget à partir de">${[0, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(h => `<option value="${h}"${h === (f.at || 0) ? ' selected' : ''}>${h ? 'dès ' + h + ' h' : 'le matin'}</option>`).join('')}</select>` : ''}${i ? `<button class="rr-iconbtn" data-up="${i}" aria-label="Monter">↑</button>` : ''}<button class="rr-iconbtn" data-del="${i}" aria-label="Supprimer">${icon('close')}</button></div></div>`; }).join('');
  return `<h1 class="page__h">Réglages</h1>
  <section class="block"><div class="block__h"><h2>Mes favoris</h2></div><p class="hint" style="margin:8px 0 0">Pour chaque trajet, choisissez à partir de quelle heure il passe en premier, dans le widget comme ici. Par exemple l’aller le matin, le retour dès 16 h.</p>${tj || '<p class="muted">Aucun favori.</p>'}<button class="rr-btn" id="addtj" style="margin-top:12px">Ajouter un favori</button></section>
  <section class="block"><div class="block__h"><h2>Alertes</h2></div>
    <div class="setrow"><div>Quand me prévenir<small>${c.alerts === 'smart' ? 'Seulement si votre prochain train ou le train suivi change : retard, suppression, retour à la normale.' : c.alerts === 'all' ? 'À chaque changement sur votre trajet.' : 'Jamais.'}</small></div>${seg('alerts', [['smart', 'Si ça change'], ['all', 'Tout'], ['off', 'Jamais']], c.alerts)}</div>
    <div class="setrow"><div>Temps pour rejoindre la gare<small>Pour « Partez maintenant ».</small></div>${seg('walk', [[5, '5'], [10, '10'], [15, '15'], [20, '20'], [30, '30 min']], c.walk)}</div>
    <div class="setrow"><div>Notifications de l’iPhone<small>${perm === 'granted' ? 'Autorisées.' : perm === 'denied' ? 'Refusées dans les réglages du navigateur.' : perm === 'indisponible' ? 'Ajoutez RailRadar à l’écran d’accueil (Safari, Partager) pour les activer. Elles arrivent quand l’app est ouverte ou en arrière-plan récent.' : 'Pas encore autorisées.'}</small></div>${perm === 'default' ? '<button class="rr-btn" id="perm">Autoriser</button>' : ''}</div></section>
  <section class="block"><div class="block__h"><h2>Trafic routier détaillé</h2><span class="rr-time">facultatif</span></div>
    <p class="hint" style="margin:8px 0">Par défaut, RailRadar utilise Bison Futé (grands axes). Avec une clé TomTom gratuite, il voit aussi les rues et les autoroutes à péage autour de vos gares d’arrivée.</p>
    <ol class="ttsteps"><li>Créez un compte gratuit sur <a href="https://developer.tomtom.com/user/register" target="_blank" rel="noopener">developer.tomtom.com</a> (sans carte bancaire).</li><li>Dans votre tableau de bord, copiez la clé « API Key » proposée.</li><li>Collez-la ici :</li></ol>
    <div class="setrow" style="border:0"><label class="field" style="flex:1"><input id="ttkey" placeholder="Clé TomTom" autocomplete="off" spellcheck="false" value="${esc(c.ttkey || '')}"></label><button class="rr-btn" id="ttsave">${c.ttkey ? 'Mettre à jour' : 'Enregistrer'}</button></div>
    <p class="hint" style="margin-top:0">La clé reste sur cet appareil. ${c.ttkey ? `Demandes ce mois-ci : ${(store.get('ttq', {}).m === todayKey().slice(0, 7) ? store.get('ttq', {}).n : 0)} sur 2 500 gratuites.` : ''}</p></section>
  <section class="block"><div class="block__h"><h2>Affichage</h2></div>
    <div class="setrow"><div>Thème</div>${seg('theme', [['auto', 'Auto'], ['dark', 'Nuit'], ['light', 'Jour']], c.theme)}</div></section>
  <section class="block"><a class="item" href="#iphone" style="text-decoration:none;color:inherit"><span class="item__icon" data-status="ok">${icon('star')}</span><span class="item__t">Widget iPhone</span><span class="item__m">Votre trajet sur l’écran d’accueil, qui passe au plan B en cas de problème</span><span class="item__r">${icon('chevron')}</span></a></section>
  <section class="block"><div class="block__h"><h2>Sources</h2></div><p class="hint" style="margin-top:0">Temps réel : flux GTFS-RT et SIRI SX de la SNCF, via transport.data.gouv.fr (${S.M.source === 'live' ? 'direct' : 'instantané figé'}). Fiabilité : archive RailRadar du même flux, toutes les 20 min. Les RER et Transilien ne sont pas couverts. RailRadar est un outil indépendant, sans lien avec la SNCF.</p></section>`;
}
function mountSettings() {
  $$('[data-seg]').forEach(seg => {
    const th = $('.rr-thumb', seg), move = b => { th.style.left = b.offsetLeft + 'px'; th.style.width = b.offsetWidth + 'px'; };
    requestAnimationFrame(() => move($('[aria-pressed="true"]', seg)));
    seg.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('[data-v]', seg).forEach(x => x.setAttribute('aria-pressed', x === b)); move(b);
      const k = seg.dataset.seg, v = b.dataset.v; S.cfg[k] = (k === 'theme' || k === 'alerts') ? v : +v; store.set('cfg', S.cfg); if (k === 'theme') applyTheme(); if (k === 'alerts') render(); };
  });
  const m = $('#main');
  m.onchange = e => { const a = e.target.closest('[data-at]'); if (a) { const f = S.favs[+a.dataset.at]; f.at = +a.value || 0; if (!f.at) delete f.at; saveFavs(); toast(f.at ? `Mis en avant à partir de ${f.at} h` : 'Mis en avant dès le matin', 'ok'); } };
  m.onclick = e => {
    const u = e.target.closest('[data-up]'); if (u) { const i = +u.dataset.up; [S.favs[i - 1], S.favs[i]] = [S.favs[i], S.favs[i - 1]]; saveFavs(); render(); return; }
    const d = e.target.closest('[data-del]'); if (d) { S.favs.splice(+d.dataset.del, 1); saveFavs(); render(); return; }
    if (e.target.closest('#addtj')) openAdd();
  };
  const ts = $('#ttsave'); ts && (ts.onclick = () => { S.cfg.ttkey = $('#ttkey').value.trim(); store.set('cfg', S.cfg); S.tt = {}; toast(S.cfg.ttkey ? 'Clé TomTom enregistrée' : 'Clé TomTom retirée', 'ok'); render(); });
  const p = $('#perm'); p && (p.onclick = async () => { try { await Notification.requestPermission(); } catch (e) {} render(); });
}

/* ---------- Suivi partagé ---------- */
function followParams() { const m = /^suivi-(\d+)-(\d{8})-(\d{8})$/.exec(location.hash.slice(1)); return m ? { num: m[1], from: m[2], to: m[3] } : null; }
function vFollow() {
  const tp = followParams(); if (!tp) return '<p class="muted">Lien de suivi invalide.</p>';
  const st = tripState(tp);
  if (st.missing) return `<h1 class="page__h">Train ${esc(tp.num)}</h1><p class="muted">Ce train n’apparaît pas (ou plus) dans le flux temps réel. Le trajet est peut-être terminé.</p>`;
  const { t, A, B } = st;
  const stops = t.stops.slice(st.i, st.j + 1).map((s, k) => {
    const idx = st.i + k, passed = idx <= st.pos && st.phase !== 'before', tt = s.dep || s.arr;
    const c = s.skipped ? 'major' : s.delay >= 1800 ? 'major' : s.delay >= 300 ? 'delay' : 'ok';
    return `<li><span class="rr-time" style="color:${passed ? 'var(--ink-faint)' : 'var(--ink)'}">${fmtT(tt)}</span><span class="dot" style="--c:var(--status-${c})${idx === st.pos && st.phase === 'onboard' ? ';background:var(--status-' + c + ')' : ''}"></span><span class="${s.skipped ? 'skip' : ''}" style="font-weight:${k === 0 || idx === st.j ? 700 : 500}">${esc(s.name || 'Arrêt')}</span><span class="delay" style="color:var(--status-${c})">${s.delay >= 60 ? '+' + mins(s.delay) : ''}</span></li>`;
  }).join('');
  const big = st.canceled ? 'Train supprimé.' : st.phase === 'arrived' ? `Arrivé à ${fmtT(st.arrEst)}.` : st.phase === 'onboard' ? `Arrivée prévue ${fmtT(st.arrEst)}.` : `Départ ${fmtT(st.depEst)}, arrivée ${fmtT(st.arrEst)}.`;
  return `${sourceNote()}<header class="route"><div class="route__lbl">Suivi partagé · ${esc(t.kind)} ${esc(t.num)}</div>
    <h1 class="route__h"><span>${esc(stName(A.uic))}</span><span class="arrow">→</span><span>${esc(stName(B.uic))}</span></h1></header>
    <section class="verdict" data-status="${st.status}">${radar()}<p class="verdict__big">${big}</p><p class="verdict__sub">${st.canceled ? '' : B.delay >= 60 ? `${mins(B.delay)} min de retard à l’arrivée.` : 'À l’heure.'}</p>
      <div class="taken__bar" style="margin-top:14px"><i style="width:${Math.round(st.progress * 100)}%"></i></div></section>
    <section class="block"><div class="block__h"><h2>Arrêts</h2></div><ol class="timeline">${stops}</ol>
    <p class="hint">Mis à jour automatiquement à partir du flux temps réel SNCF. RailRadar est un outil indépendant.</p><a class="rr-btn" href="#accueil" style="text-decoration:none">Découvrir RailRadar</a></section>`;
}

/* ---------- Fiches (bottom sheet) ---------- */
function sheet(html) {
  let sc = $('#scrim'), sh = $('#sheet');
  sh.innerHTML = `<div class="sheet__grab"></div>${html}`;
  sc.hidden = false; sh.hidden = false;
  requestAnimationFrame(() => { sc.dataset.open = 'true'; sh.dataset.open = 'true'; });
  sh.scrollTop = 0;
  const close = $('[data-close]', sh); close && close.focus();
}
function closeSheet() {
  const sc = $('#scrim'), sh = $('#sheet');
  sc.dataset.open = 'false'; sh.dataset.open = 'false';
  setTimeout(() => { if (sh.dataset.open !== 'true') { sc.hidden = true; sh.hidden = true; } }, 450);
}
const sheetHead = (title, sub, fav) => `<div class="sheet__head"><div style="flex:1"><div class="rr-overline" style="margin-bottom:4px">${esc(sub)}</div><h3>${esc(title)}</h3></div>
  ${fav ? `<button class="rr-iconbtn" data-favtoggle aria-label="Favori" aria-pressed="${isFav(fav)}" style="width:44px;height:44px">${icon('star', 20)}</button>` : ''}
  <button class="rr-iconbtn" data-close aria-label="Fermer" style="width:44px;height:44px">${icon('close', 20)}</button></div>`;
function wireSheet(fav) {
  const sh = $('#sheet');
  sh.onclick = e => {
    if (e.target.closest('[data-close]')) return closeSheet();
    if (fav && e.target.closest('[data-favtoggle]')) { toggleFav(fav); const t = $('[data-favtoggle]', sh); t && t.setAttribute('aria-pressed', isFav(fav)); return; }
    const b = e.target.closest('[data-train],[data-station],[data-sit]'); if (!b) return;
    if (b.dataset.train) openTrain(b.dataset.train); else if (b.dataset.station) openStation(b.dataset.station); else openSit(b.dataset.sit);
  };
}
function openStation(uic) {
  const s = S.M.stationInfo(uic); if (!s) return;
  const rows = s.calls.slice(0, 40).map(c => {
    const t = c.tr, dep = c.stop.dep || c.stop.arr, last = c.i === t.stops.length - 1;
    const st = t.canceled || c.stop.skipped ? 'major' : c.stop.delay >= 1800 ? 'major' : c.stop.delay >= 300 ? 'delay' : 'ok';
    return `<button class="item" data-status="${st}" data-train="${esc(t.num)}" style="padding:10px 12px">
      <span class="rr-time" style="color:var(--ink);font-size:14px;width:44px">${fmtT(dep - (c.stop.delay || 0))}</span>
      <span class="item__t"><span class="rr-line">${esc(t.kind)} ${esc(t.num)}</span>${last ? 'Arrivée de ' + esc(t.origin) : esc(t.dest)}</span>
      <span class="item__r"><span class="delay">${t.canceled ? 'Supprimé' : c.stop.skipped ? 'Non desservi' : delayTxt(c.stop.delay)}</span></span>
      <span class="item__m">${[c.stop.delay >= 60 ? 'Estimé ' + fmtT(dep) : '', voie(t.num, uic) ? 'Voie ' + voie(t.num, uic) : ''].filter(Boolean).join(' · ')}</span></button>`;
  }).join('');
  sheet(`${sheetHead(s.name, 'Gare', { type: 'station', id: uic })}
    <div class="tags">${pill(s.status)}<span class="rr-data rr-data--confirmed">${S.M.source === 'live' ? 'Direct' : 'Instantané'} · ${fmtT(S.M.at / 1000)}</span></div>
    <dl class="kv"><dt>Passages (3 h)</dt><dd>${s.calls.length}</dd><dt>En retard</dt><dd>${s.delayed}</dd><dt>Supprimés / non desservis</dt><dd>${s.canceled}</dd></dl>
    ${s.sits.length ? `<h2 style="margin-top:12px">Messages</h2><div class="list">${s.sits.map(sitItem).join('')}</div>` : ''}
    <h2 style="margin-top:16px">Départs et passages</h2><div class="list">${rows || '<div class="empty">Aucun train dans le flux pour les 3 prochaines heures. Le flux temps réel ne couvre que les trains ayant une information du jour.</div>'}</div>`);
  wireSheet({ type: 'station', id: uic });
}

function openSit(id) {
  const s = S.M.sits.find(x => x.id === id); if (!s) return;
  sheet(`${sheetHead(s.title, SIT_LABEL[s.status] + (s.region ? ' · ' + s.region : ''), null)}
    <div class="tags">${pill(s.status, SIT_LABEL[s.status])}<span class="rr-data rr-data--confirmed">SIRI SX</span></div>
    <p class="detail">${esc(s.detail)}</p>
    <dl class="kv"><dt>Début</dt><dd>${fmtD(s.start)}</dd><dt>Fin prévue</dt><dd>${isFinite(s.end) ? fmtD(s.end) : '—'}</dd><dt>Publié</dt><dd>${fmtD(s.created)}</dd></dl>
    ${s.trains.length ? `<h2 style="margin-top:8px">Trains concernés</h2><div class="list">${s.trains.slice(0, 30).map(trainItem).join('')}</div>` : s.trainNums.length ? `<div class="tags">${s.trainNums.slice(0, 40).map(n => `<span class="rr-line">${esc(n)}</span>`).join('')}</div>` : ''}
    ${s.stations.length ? `<h2>Gares concernées</h2><div class="tags">${s.stations.slice(0, 40).map(x => `<button class="rr-line" data-station="${esc(x.uic)}">${esc(x.name)}</button>`).join('')}</div>` : ''}`);
  wireSheet(null);
}


const where = s => s.stations.length ? s.stations.slice(0, 3).map(x => x.name).join(', ') + (s.stations.length > 3 ? ` +${s.stations.length - 3}` : '') : s.trainNums.length ? `Train${s.trainNums.length > 1 ? 's' : ''} ${s.trainNums.slice(0, 4).join(', ')}${s.trainNums.length > 4 ? '…' : ''}` : 'Message général';
const sitItem = s => `<button class="item" data-status="${s.status}" data-sit="${esc(s.id)}">
  <span class="item__icon">${icon(s.status)}</span>
  <span class="item__t">${esc(s.title.length > 90 ? s.title.slice(0, 88) + '…' : s.title)}</span>
  <span class="item__r"><span class="rr-time">${s.upcoming ? fmtD(s.start) : fmtT(s.start / 1000)}</span></span>
  <span class="item__m">${esc(where(s))}</span></button>`;


const trainItem = t => `<button class="item" data-status="${t.status}" data-train="${esc(t.num)}">
  <span class="item__icon">${icon(t.canceled ? 'major' : t.status)}</span>
  <span class="item__t"><span class="rr-line">${esc(t.kind)} ${esc(t.num)}</span></span>
  <span class="item__r"><span class="delay">${t.canceled ? 'Supprimé' : delayTxt(t.delayNow)}</span></span>
  <span class="item__m">${esc(t.origin)} → ${esc(t.dest)}</span></button>`;

function mountMap() {
  const M = S.M, cv = $('#cv'), box = $('#mapbox'), ctx = cv.getContext('2d');
  const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();
  const proj = (lat, lon) => [(lon - 2.4) * Math.cos(46.5 * Math.PI / 180), -(lat - 46.6)];
  const fr = []; for (const s of M.stations.values()) if (s.lat > 41 && s.lat < 51.5 && s.lon > -5.5 && s.lon < 10) fr.push(s);
  const segs = [];
  for (const t of M.trains) { let p = null; for (const s of t.stops) { const st = M.stations.get(s.uic); if (!st) continue; const q = proj(st.lat, st.lon); if (p) segs.push([p[0], p[1], q[0], q[1], t.canceled ? 2 : s.delay >= 1800 ? 2 : s.delay >= 300 ? 1 : 0]); p = q; } }
  const info = new Map(); const sInfo = uic => { if (!info.has(uic)) info.set(uic, M.stationInfo(uic)); return info.get(uic); };
  const active = fr.filter(s => M.hub(s.uic) > 0);
  let W, H, k, cx = 0, cy = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
  const fit = () => { W = box.clientWidth; H = box.clientHeight; k = Math.min(W / 11, H / 9.6); cx = 0.2; cy = 0.2; };
  const toScr = (x, y) => [W / 2 + (x - cx) * k, H / 2 + (y - cy) * k];
  function draw() {
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const col = [css('--map-rail'), css('--status-delay'), css('--status-major')];
    ctx.lineCap = 'round';
    for (const lvl of [0, 1, 2]) {
      ctx.strokeStyle = col[lvl]; ctx.lineWidth = lvl ? 2 : 1; ctx.globalAlpha = lvl ? .9 : .55; ctx.beginPath();
      for (const s of segs) if (s[4] === lvl) { const a = toScr(s[0], s[1]), b = toScr(s[2], s[3]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = css('--map-rail');
    for (const s of fr) { const p = toScr(...proj(s.lat, s.lon)); if (p[0] < -5 || p[1] < -5 || p[0] > W + 5 || p[1] > H + 5) continue; ctx.fillRect(p[0] - .75, p[1] - .75, 1.5, 1.5); }
    const sc = { ok: css('--status-ok'), delay: css('--status-delay'), major: css('--status-major'), works: css('--status-works'), unknown: css('--ink-muted') };
    const ring = css('--surface');
    for (const s of active) {
      const p = toScr(...proj(s.lat, s.lon)); if (p[0] < -10 || p[1] < -10 || p[0] > W + 10 || p[1] > H + 10) continue;
      const n = M.hub(s.uic), i = sInfo(s.uic); const r = Math.min(6, 1 + Math.sqrt(n) * .3) * Math.min(1.8, Math.max(.6, k / 60));
      ctx.beginPath(); ctx.arc(p[0], p[1], r + 1.2, 0, 7); ctx.fillStyle = ring; ctx.fill();
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7); ctx.fillStyle = sc[i ? i.status : 'unknown']; ctx.fill();
    }
    if (k > 90) { ctx.font = '600 12px ' + css('--font-sans'); ctx.fillStyle = css('--ink'); for (const s of active) { if (M.hub(s.uic) < 6) continue; const p = toScr(...proj(s.lat, s.lon)); if (p[0] > 0 && p[1] > 0 && p[0] < W && p[1] < H) ctx.fillText(s.name, p[0] + 8, p[1] + 4); } }
  }
  const nearest = (mx, my) => { let best = null, bd = 22 * 22; for (const s of active) { const p = toScr(...proj(s.lat, s.lon)); const d = (p[0] - mx) ** 2 + (p[1] - my) ** 2; if (d < bd) { bd = d; best = s; } } return best; };
  const tip = $('#tip');
  const pts = new Map(); let moved = false, pinch = 0;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); moved = false; });
  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) { const s = nearest(e.offsetX, e.offsetY); tip.hidden = !s; if (s) { const i = sInfo(s.uic); tip.textContent = `${s.name} · ${LABEL[i.status]} · ${i.delayed} en retard`; } return; }
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pts.size === 2) { const [a, b] = Array.from(pts.values()); const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; moved = true; return; }
    const dx = e.offsetX - prev[0], dy = e.offsetY - prev[1]; if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
    cx -= dx / k; cy -= dy / k; draw();
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; if (!moved && e.type === 'pointerup') { const s = nearest(e.offsetX, e.offsetY); if (s) openStation(s.uic); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  const zoomAt = (mx, my, f) => { const nk = Math.max(20, Math.min(900, k * f)); const wx = cx + (mx - W / 2) / k, wy = cy + (my - H / 2) / k; k = nk; cx = wx - (mx - W / 2) / k; cy = wy - (my - H / 2) / k; draw(); };
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  $('#zin').onclick = () => zoomAt(W / 2, H / 2, 1.5); $('#zout').onclick = () => zoomAt(W / 2, H / 2, 1 / 1.5); $('#zfit').onclick = () => { fit(); draw(); };
  fit(); draw();
  const ro = new ResizeObserver(() => { const ok = k; const oW = W; W = box.clientWidth; H = box.clientHeight; if (!oW) fit(); draw(); }); ro.observe(box);
}


function mountEvents() {
  const M = S.M, list = $('#evlist');
  const counts = { all: M.active.length, major: 0, delay: 0, works: 0, unknown: 0, late: M.trains.filter(t => t.canceled || t.delayNow >= 300).length, soon: M.sits.filter(s => s.upcoming).length };
  M.active.forEach(s => counts[s.status]++);
  $$('[data-n]').forEach(x => x.textContent = counts[x.dataset.n]);
  const draw = () => {
    const q = norm(S.q);
    let html = '';
    if (S.filter === 'late') {
      const ts = M.trains.filter(t => t.canceled || t.delayNow >= 300).filter(t => !q || norm(`${t.num} ${t.kind} ${t.origin} ${t.dest}`).includes(q)).sort((a, b) => (b.canceled - a.canceled) || b.delayNow - a.delayNow);
      html = ts.slice(0, 200).map(trainItem).join('');
    } else {
      const pool = S.filter === 'soon' ? M.sits.filter(s => s.upcoming) : M.active.filter(s => S.filter === 'all' || s.status === S.filter);
      const ss = pool.filter(s => !q || norm(`${s.title} ${s.detail} ${s.trainNums.join(' ')} ${s.stations.map(x => x.name).join(' ')}`).includes(q))
        .sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status] || b.created - a.created);
      html = ss.slice(0, 200).map(sitItem).join('');
    }
    list.innerHTML = html || '<div class="empty">Rien à afficher pour ce filtre.</div>';
  };
  $('#flt').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; S.filter = b.dataset.f; $$('#flt .rr-chip').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); };
  $('#q').oninput = e => { S.q = e.target.value; draw(); };
  bindItems(list); draw();
}

let toastT;
function toast(msg, st) {
  const t = $('#toast'); t.innerHTML = `<span style="color:var(--c)" data-status="${st || 'ok'}">${icon(st || 'ok')}</span><span>${esc(msg)}</span>`;
  t.querySelector('[data-status]').style.color = `var(--status-${st || 'ok'})`;
  t.dataset.open = 'true'; clearTimeout(toastT); toastT = setTimeout(() => t.dataset.open = 'false', 3600);
}


let widgetCode = '';
const favParam = () => (S.favs.slice(0, 6).map(f => f.type === 'route' ? `${stName(f.a)} > ${stName(f.b)}${f.at ? ' @' + f.at : ''}` : f.type === 'station' ? stName(f.id) : f.id).join('; ') || 'Lyon Part Dieu > Grenoble; Grenoble > Lyon Part Dieu') + ((S.cfg.ttkey || '').trim() ? '; tomtom:' + S.cfg.ttkey.trim() : '');
function vIphone() {
  const step = (n, t, body) => `<li class="step"><span class="step__n">${n}</span><div><b>${t}</b><div class="muted" style="font-size:14px;margin-top:2px">${body}</div></div></li>`;
  return `<h1 class="page__h">Widget iPhone</h1><p class="lead">Vos favoris sur l’écran d’accueil, avec le même bandeau que l’app : « Tout roule » quand tout va bien, sinon le problème et le plan B. Il passe par l’app gratuite Scriptable.</p>
  <div class="grid2"><section class="panel"><ol class="steps">
    ${step(1, 'Installer Scriptable', 'Gratuite sur l’App Store. <a href="https://apps.apple.com/app/scriptable/id1405459188">Ouvrir l’App Store</a>')}
    ${step(2, 'Copier le script', `<button class="rr-btn rr-btn--primary" id="copyscript" style="margin-top:8px" disabled>Copier le script RailRadar</button>`)}
    ${step(3, 'Le coller dans Scriptable', 'Ouvrez Scriptable, touchez <b>+</b> en haut à droite, collez, puis touchez le titre pour le renommer « RailRadar ». Touchez ▶︎ pour vérifier.')}
    ${step(4, 'Ajouter le widget', 'Appui long sur l’écran d’accueil, <b>+</b> en haut à gauche, cherchez Scriptable, choisissez une taille, puis <b>Ajouter le widget</b>.')}
    ${step(5, 'Le relier à vos favoris', `Appui long sur le widget, <b>Modifier le widget</b> : Script = RailRadar, et dans <b>Parameter</b> collez :<div class="param" id="param">${esc(favParam())}</div><button class="rr-btn" id="copyparam">Copier le paramètre</button>${(S.cfg.ttkey || '').trim() ? '<p class="hint">Votre clé TomTom est incluse à la fin : le widget détaille aussi les bouchons des rues autour de votre gare d’arrivée. Ne partagez pas ce paramètre.</p>' : ''}`)}
  </ol></section>
  <section><div class="panel"><div class="rr-overline">Format du paramètre</div>
    <dl class="kv"><dt>Trajet</dt><dd>Givors &gt; Lyon Part Dieu</dd><dt>Retour</dt><dd>Lyon Part Dieu &gt; Givors @16<br><span class="faint">« @16 » : mis en avant à partir de 16 h</span></dd><dt>Gare</dt><dd>Lyon Part Dieu</dd><dt>Train</dt><dd>6194</dd><dt>Plusieurs</dt><dd>séparés par « ; »</dd></dl>
    <p class="faint" style="font-size:13px;margin:0">Le paramètre proposé reprend vos favoris. Le widget affiche le trajet de l’heure (aller le matin, retour dès l’heure choisie), sauf si un autre trajet a un souci dans les 2 h. iOS actualise les widgets environ toutes les 5 à 15 minutes. Toucher le widget ouvre RailRadar.</p></div>
  </section></div>`;
}
function mountIphone() {
  const b = $('#copyscript');
  const ready = () => { b.disabled = false; };
  if (widgetCode) ready(); else fetch('widget/RailRadar.js?v=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : Promise.reject()).then(t => { widgetCode = t; ready(); }).catch(() => { b.textContent = 'Script indisponible ici'; });
  const copy = async (txt, okMsg) => { try { await navigator.clipboard.writeText(txt); toast(okMsg, 'ok'); } catch (e) { toast('Copie refusée ici. Ouvrez RailRadar dans Safari.', 'unknown'); } };
  b.onclick = () => copy(widgetCode, 'Script copié. Collez-le dans Scriptable.');
  $('#copyparam').onclick = () => copy(favParam(), 'Paramètre copié');
}


/* ---------- Démarrage ---------- */
let timer;
function schedule() { clearInterval(timer); timer = setInterval(() => { if (!S.liveBlocked && document.visibilityState === 'visible') load(false); }, 60000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.M && S.M.source === 'live' && Date.now() - S.M.at > 90000) load(false); });
async function boot() {
  applyTheme();
  $('#nav').innerHTML = [['accueil', 'Favoris'], ['reseau', 'Réseau'], ['reglages', 'Réglages']].map(([r, l]) => `<a href="#${r}" data-r="${r}">${navIcon(r === 'accueil' ? 'trajet' : r)}<span>${l}</span></a>`).join('');
  $('#brand').innerHTML = mark(28) + '<span class="rr-wordmark">Rail<b>Radar</b></span>';
  $('#refresh').innerHTML = icon('refresh', 18); $('#refresh').onclick = () => load(true);
  if ('documentPictureInPicture' in window && matchMedia('(pointer: fine)').matches) { const pb = $('#pip'); pb.hidden = false; pb.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6"/><rect x="8" y="8" width="4.6" height="3.6" rx=".8" fill="currentColor"/></svg>'; pb.onclick = openPip; }
  $('#scrim').onclick = closeSheet;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
  window.addEventListener('hashchange', () => { closeSheet(); render(); window.scrollTo(0, 0); });
  render();
  try { S.stations = await (await fetch('stations.json')).json(); } catch (e) { $('#main').innerHTML = '<p class="muted">Impossible de charger la liste des gares.</p>'; return; }
  loadStats().then(() => { if (route() === 'trajet' && S.M) render(); });
  Promise.all([loadPlatforms(), loadRoad()]).then(() => S.M && render());
  const wk = setInterval(() => { if (S.M) { clearInterval(wk); loadWeek(); } }, 1000);
  setInterval(() => { if (document.hidden) return; loadPlatforms(); loadRoad(); if (platformsNeeded()) loadPlatformsLive(); }, 120000);
  await load(false); schedule();
}
boot();
}
