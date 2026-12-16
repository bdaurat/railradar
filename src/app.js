/* ===== RailRadar — interface ===== */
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
const delayTxt = d => d >= 60 ? `+${mins(d)} min` : (d <= -60 ? `${mins(d)} min` : 'à l’heure');
const NAV_ICONS = {
  accueil: '<path d="M2.5 7.5L8 3l5.5 4.5V13a.5.5 0 0 1-.5.5H9.6V10H6.4v3.5H3a.5.5 0 0 1-.5-.5z"/>',
  perturbations: '<path d="M8 2l6.2 11H1.8z"/><path d="M8 6.6v3"/><path d="M8 11.6v.1"/>',
  carte: '<path d="M1.8 4l4-1.6 4.4 1.6 4-1.6v9.6l-4 1.6-4.4-1.6-4 1.6z"/><path d="M5.8 2.4v9.6M10.2 4v9.6"/>',
  autour: '<circle cx="8" cy="8" r="2.2"/><circle cx="8" cy="8" r="5.8"/><path d="M8 .8v2M8 13.2v2M.8 8h2M13.2 8h2"/>',
  plus: '<circle cx="3.4" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.6" cy="8" r="1"/>'
};
const navIcon = k => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICONS[k]}</svg>`;

/* ---------- État ---------- */
const DEFAULT_FAVS = [
  { type: 'station', id: '87723197' },
  { type: 'route', a: '87723197', b: '87747006' },
  { type: 'station', id: '87686006' }
];
const S = {
  M: null, stations: null, favs: store.get('favs', DEFAULT_FAVS), cfg: Object.assign({ theme: 'auto', refresh: 60, notify: true, threshold: 10, notifyWorks: false, walk: 15 }, store.get('cfg', {})),
  liveBlocked: false, loading: false, lastError: '', filter: 'all', q: '', here: null, notified: store.get('notified', {})
};
const saveFavs = () => store.set('favs', S.favs);
const favKey = f => f.type === 'route' ? `r:${f.a}:${f.b}` : `${f.type[0]}:${f.id}`;
const isFav = f => S.favs.some(x => favKey(x) === favKey(f));
function toggleFav(f) { if (isFav(f)) S.favs = S.favs.filter(x => favKey(x) !== favKey(f)); else S.favs.push(f); saveFavs(); toast(isFav(f) ? 'Ajouté aux favoris' : 'Retiré des favoris', 'ok'); render(); }

function applyTheme() {
  const t = S.cfg.theme, root = document.documentElement;
  if (t === 'auto') { if (root.dataset.rrTheme) { root.removeAttribute('data-theme'); delete root.dataset.rrTheme; } }
  else { root.setAttribute('data-theme', t); root.dataset.rrTheme = '1'; }
}

/* ---------- Chargement ---------- */
async function load(manual) {
  if (S.loading) return; S.loading = true; updateTop();
  const prog = $('#prog i');
  let raw = null;
  try {
    if (!S.liveBlocked) {
      const [ab, sx] = await Promise.all([
        fetchWithProgress(FEEDS.tu, 'ab', n => prog && (prog.style.width = Math.min(60, n / 9000) + '%')),
        fetchWithProgress(FEEDS.sx, 'text', n => prog && (prog.style.width = Math.min(95, 60 + n / 70000) + '%'))
      ]);
      raw = Object.assign({ kind: 'live' }, decodeTripUpdates(ab), parseSX(sx));
    }
  } catch (e) { S.liveBlocked = true; S.lastError = String(e && e.message || e); }
  if (!raw) {
    try { raw = await (await fetch('snapshot.json')).json(); }
    catch (e) { S.lastError = 'Aucune source disponible'; }
  }
  if (raw) {
    const prev = S.M;
    S.M = buildModel(raw, S.stations, raw.kind === 'live' ? Date.now() : raw.tuTimestamp * 1000);
    record(prev);
    if (prev) notifyCheck();
    setTimeout(departureCheck, 50);
  }
  S.loading = false; render();
  if (manual) toast(S.M && S.M.source === 'live' ? 'Données à jour' : 'Instantané : pas de nouvelle donnée', S.M && S.M.source === 'live' ? 'ok' : 'unknown');
}
const nowMs = () => S.M && S.M.source !== 'live' ? S.M.tuAt : Date.now();

/* ---------- Favoris : résolution ---------- */
function resolveFav(f) {
  const M = S.M;
  if (f.type === 'station') {
    const s = M.stationInfo(f.id); if (!s) return null;
    const note = s.canceled ? `${s.canceled} suppression${s.canceled > 1 ? 's' : ''} · ${s.delayed} en retard` : s.delayed ? `${s.delayed} train${s.delayed > 1 ? 's' : ''} en retard sur ${s.calls.length}` : `${s.calls.length} passages prévus, à l’heure`;
    return { f, kind: 'Gare', name: s.name, status: s.status, note, open: () => openStation(f.id) };
  }
  if (f.type === 'route') {
    const r = M.routeInfo(f.a, f.b); if (!r) return null;
    const note = r.trips.length ? (r.canceled ? `${r.canceled} suppression(s)` : r.delayed ? `${r.delayed} train(s) en retard sur ${r.trips.length}` : `${r.trips.length} trains, à l’heure`) : 'Aucun train dans les 6 h';
    return { f, kind: 'Trajet', name: `${r.a.name} → ${r.b.name}`, status: r.trips.length ? r.status : 'unknown', note, open: () => openRoute(f.a, f.b) };
  }
  if (f.type === 'train') {
    const t = (M.byNum.get(f.id) || [])[0];
    if (!t) return { f, kind: 'Train', name: 'Train ' + f.id, status: 'unknown', note: 'Pas de circulation dans le flux aujourd’hui', open: () => toast('Ce train n’apparaît pas dans le flux du jour', 'unknown') };
    return { f, kind: t.kind + ' ' + t.num, name: `${t.origin} → ${t.dest}`, status: t.status, note: t.canceled ? 'Supprimé' : delayTxt(t.delayNow), open: () => openTrain(t.num) };
  }
}
const favRows = () => S.favs.map(resolveFav).filter(Boolean);

/* ---------- Rendu : cadre ---------- */
const ROUTES = ['accueil', 'perturbations', 'carte', 'autour', 'plus', 'historique', 'reglages', 'widget', 'iphone'];
const route = () => { const h = location.hash.slice(1); return h.startsWith('suivi-') ? 'suivi' : ROUTES.includes(h) ? h : 'accueil'; };
function updateTop() {
  const b = $('#srcbtn'); if (!b) return;
  if (!S.M) { b.innerHTML = '<span class="rr-time">Chargement…</span>'; return; }
  const live = S.M.source === 'live';
  b.innerHTML = `<span class="rr-fresh"><span class="rr-live"${live ? '' : ' data-stale="true"'}></span><span class="rr-time">${live ? 'Direct' : 'Instantané'} · ${fmtD(S.M.at).replace(/^.*?(\d\d:\d\d)$/, '$1')}</span></span>`;
  const r = $('#refresh'); r && r.classList.toggle('rr-spin', S.loading);
  const br = $('#brand'); br && br.classList.toggle('is-scanning', S.loading);
}
function render() {
  const r = route();
  document.body.classList.toggle('widget-mode', r === 'widget');
  $$('.nav a').forEach(a => a.setAttribute('aria-current', a.dataset.r === r || (a.dataset.r === 'plus' && ['plus', 'historique', 'reglages', 'iphone'].includes(r)) ? 'page' : 'false'));
  updateTop();
  const main = $('#main');
  if (!S.M) { main.innerHTML = `<div class="loading"><div class="splash is-scanning">${mark(72)}<span class="rr-wordmark" style="font-size:28px">Rail<b>Radar</b></span></div><div>Lecture des flux temps réel…</div><div class="bar" id="prog"><i></i></div></div>`; return; }
  const html = ({ accueil: vHome, perturbations: vEvents, carte: vMap, autour: vAround, plus: vMore, historique: vHistory, reglages: vSettings, widget: vWidget, iphone: vIphone, suivi: vFollow })[r]();
  main.innerHTML = `<div class="view">${html}</div>`;
  ({ carte: mountMap, perturbations: mountEvents, accueil: mountHome, widget: mountWidget, reglages: mountSettings, autour: mountAround, iphone: mountIphone, suivi: mountFollow })[r]?.();
}
const sourceBanner = () => S.M.source === 'live' ? '' :
  `<div class="banner">${icon('unknown')}<span><b style="color:var(--ink)">Instantané réel, figé au ${fmtD(S.M.at)}.</b> Cette fenêtre (aperçu Claude) n’a pas le droit d’interroger les flux en direct. Les données sont vraies mais ne bougent pas. Une fois l’app hébergée, elle passe automatiquement en direct.</span></div>`;

/* ---------- Accueil ---------- */
function vHome() {
  const M = S.M, rows = favRows();
  const g = rows.length ? worst(rows.map(r => r.status === 'unknown' ? 'ok' : r.status)) : 'ok';
  const hit = rows.filter(r => r.status !== 'ok' && r.status !== 'unknown');
  const head = { ok: 'Trafic normal sur vos favoris', delay: 'Trafic perturbé sur vos favoris', major: 'Perturbation importante sur vos favoris', works: 'Travaux sur vos favoris' }[g];
  const top = hit.sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status])[0];
  const st = M.stats;
  const late = M.trains.filter(t => !t.canceled && t.running).sort((a, b) => b.delayNow - a.delayNow).slice(0, 5);
  return `${sourceBanner()}${tripCard()}
  <div class="grid2">
    <section>
      <div class="hero" data-status="${g}">${radarBg()}
        <div class="hero__state"><div>${pill(g)}<p class="hero__h">${head}</p></div>
          <div class="rr-metric">${hit.length}<small>favori${hit.length > 1 ? 's' : ''} touché${hit.length > 1 ? 's' : ''}</small></div></div>
        ${top ? `<button class="rr-alert" data-status="${top.status}" data-fav="${S.favs.indexOf(top.f)}" style="border:0;width:calc(100% - 16px);text-align:left"><span class="rr-alert__icon">${icon(top.status)}</span><span><span class="rr-alert__title">${esc(top.name)}</span><br><span class="rr-alert__meta">${esc(top.note)}</span></span></button>` :
          `<div class="rr-alert" data-status="ok" style="cursor:default"><span class="rr-alert__icon">${icon('ok')}</span><span class="rr-alert__meta">Aucune perturbation détectée sur vos ${rows.length} favoris.</span></div>`}
        <div class="hero__foot"><span class="rr-data rr-data--confirmed">${M.source === 'live' ? 'Flux officiel en direct' : 'Flux officiel · instantané'}</span><span class="rr-time">Màj ${fmtD(M.at)}</span></div>
      </div>
      <h2 style="display:flex;align-items:center;justify-content:space-between">Mes favoris <button class="rr-btn rr-btn--primary" id="add" style="height:36px">Ajouter</button></h2>
      <div class="list" id="favs">${rows.length ? rows.map((r, i) => `
        <button class="item" data-status="${r.status}" data-fav="${S.favs.indexOf(r.f)}">
          <span class="item__icon">${icon(r.status)}</span>
          <span class="item__t"><span class="rr-line">${esc(r.kind)}</span>${esc(r.name)}</span>
          <span class="item__r">${pill(r.status, null, true)}</span>
          <span class="item__m">${esc(r.note)}</span>
        </button>`).join('') : '<div class="empty">Aucun favori. Ajoutez une gare, un trajet ou un numéro de train.</div>'}</div>
    </section>
    <section>
      <h2 style="margin-top:0">Le réseau en ce moment</h2>
      <div class="kpis">
        <div class="kpi"><b>${st.running}</b><span>trains en circulation suivis</span></div>
        <div class="kpi" data-status="delay"><b>${st.delayed}</b><span>en retard de 5 min ou plus</span></div>
        <div class="kpi" data-status="major"><b>${st.canceled}</b><span>trains supprimés</span></div>
        <div class="kpi" data-status="works"><b>${st.works}</b><span>messages travaux actifs</span></div>
      </div>
      <h2>Plus gros retards en cours</h2>
      <div class="list">${late.map(t => trainItem(t)).join('') || '<div class="empty">Aucun retard notable.</div>'}</div>
      <a class="item" href="#iphone" data-status="ok" style="text-decoration:none;color:inherit;margin-top:16px;border-color:var(--brand)"><span class="item__icon" style="background:var(--brand-soft);color:var(--brand-ink)">${icon('star')}</span><span class="item__t">Widget iPhone</span><span class="item__m">Copier le script et l’installer en 5 étapes</span><span class="item__r">${icon('chevron')}</span></a>
      <p class="faint" style="font-size:12px;margin-top:14px">Source : flux GTFS-RT et SIRI SX publiés par la SNCF sur transport.data.gouv.fr. RailRadar est un outil indépendant, sans lien avec la SNCF.</p>
    </section>
  </div>`;
}
const radarBg = () => `<svg class="hero__radar" viewBox="0 0 400 260" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">${[70, 130, 190, 250, 310].map((r, i) => `<path d="M${400 - r} 260a${r} ${r} 0 0 1 ${2 * r} 0" style="animation-delay:${i * 90}ms"/>`).join('')}<line x1="400" y1="260" x2="${400 - 300 * Math.cos(Math.PI / 5)}" y2="${260 - 300 * Math.sin(Math.PI / 5)}"/></svg>`;
const trainItem = t => `<button class="item" data-status="${t.status}" data-train="${esc(t.num)}">
  <span class="item__icon">${icon(t.canceled ? 'major' : t.status)}</span>
  <span class="item__t"><span class="rr-line">${esc(t.kind)} ${esc(t.num)}</span></span>
  <span class="item__r"><span class="delay">${t.canceled ? 'Supprimé' : delayTxt(t.delayNow)}</span></span>
  <span class="item__m">${esc(t.origin)} → ${esc(t.dest)}</span></button>`;
function bindItems(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-fav],[data-train],[data-station],[data-sit]'); if (!b) return;
    if (b.dataset.fav != null) { const r = resolveFav(S.favs[+b.dataset.fav]); r && r.open(); }
    else if (b.dataset.train) openTrain(b.dataset.train);
    else if (b.dataset.station) openStation(b.dataset.station);
    else if (b.dataset.sit) openSit(b.dataset.sit);
  });
}
function mountHome() { bindItems($('#main')); $('#add').onclick = openAdd; mountTrip(); }

/* ---------- Perturbations ---------- */
function vEvents() {
  return `${sourceBanner()}<h1>Perturbations</h1><p class="lead">Messages officiels actifs et trains en difficulté, classés par gravité.</p>
  <div class="toolbar"><label class="field" style="max-width:420px"><span class="faint">${icon('search')}</span><input id="q" placeholder="Gare, train, mot-clé…" value="${esc(S.q)}" autocomplete="off"></label></div>
  <div class="toolbar" id="flt">${[['all', 'Tout'], ['major', 'Graves'], ['delay', 'Retards'], ['works', 'Travaux'], ['unknown', 'Infos'], ['late', 'Trains en retard'], ['soon', 'À venir']].map(([k, l]) => `<button class="rr-chip" data-f="${k}" aria-pressed="${S.filter === k}">${l} <span class="rr-count" data-n="${k}"></span></button>`).join('')}</div>
  <div class="list" id="evlist"></div>`;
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
const where = s => s.stations.length ? s.stations.slice(0, 3).map(x => x.name).join(', ') + (s.stations.length > 3 ? ` +${s.stations.length - 3}` : '') : s.trainNums.length ? `Train${s.trainNums.length > 1 ? 's' : ''} ${s.trainNums.slice(0, 4).join(', ')}${s.trainNums.length > 4 ? '…' : ''}` : 'Message général';
const sitItem = s => `<button class="item" data-status="${s.status}" data-sit="${esc(s.id)}">
  <span class="item__icon">${icon(s.status)}</span>
  <span class="item__t">${esc(s.title.length > 90 ? s.title.slice(0, 88) + '…' : s.title)}</span>
  <span class="item__r"><span class="rr-time">${s.upcoming ? fmtD(s.start) : fmtT(s.start / 1000)}</span></span>
  <span class="item__m">${esc(where(s))}</span></button>`;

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
    if (fav && e.target.closest('[data-favtoggle]')) { toggleFav(fav); const b = $('[data-favtoggle]', sh); b && b.setAttribute('aria-pressed', isFav(fav)); return; }
    const b = e.target.closest('[data-train],[data-station],[data-sit]'); if (!b) return;
    if (b.dataset.train) openTrain(b.dataset.train); else if (b.dataset.station) openStation(b.dataset.station); else openSit(b.dataset.sit);
  };
}
function openStation(uic) {
  const s = S.M.stationInfo(uic); if (!s) return;
  const fav = { type: 'station', id: uic };
  const rows = s.calls.slice(0, 40).map(c => {
    const t = c.tr, dep = c.stop.dep || c.stop.arr, last = c.i === t.stops.length - 1;
    const st = t.canceled || c.stop.skipped ? 'major' : c.stop.delay >= 1800 ? 'major' : c.stop.delay >= 300 ? 'delay' : 'ok';
    return `<button class="item" data-status="${st}" data-train="${esc(t.num)}" style="padding:10px 12px">
      <span class="rr-time" style="color:var(--ink);font-size:14px;width:44px">${fmtT(dep - (c.stop.delay || 0))}</span>
      <span class="item__t"><span class="rr-line">${esc(t.kind)} ${esc(t.num)}</span>${last ? 'Arrivée de ' + esc(t.origin) : esc(t.dest)}</span>
      <span class="item__r"><span class="delay">${t.canceled ? 'Supprimé' : c.stop.skipped ? 'Non desservi' : delayTxt(c.stop.delay)}</span></span>
      <span class="item__m">${c.stop.delay >= 60 ? 'Prévu ' + fmtT(dep) : ''}</span></button>`;
  }).join('');
  sheet(`${sheetHead(s.name, 'Gare', fav)}
    <div class="tags">${pill(s.status)}<span class="rr-data rr-data--confirmed">${S.M.source === 'live' ? 'Direct' : 'Instantané'} · ${fmtT(S.M.at / 1000)}</span></div>
    <dl class="kv"><dt>Passages (3 h)</dt><dd>${s.calls.length}</dd><dt>En retard</dt><dd>${s.delayed}</dd><dt>Supprimés / non desservis</dt><dd>${s.canceled}</dd></dl>
    ${s.sits.length ? `<h2 style="margin-top:12px">Messages</h2><div class="list">${s.sits.map(sitItem).join('')}</div>` : ''}
    <h2 style="margin-top:16px">Départs et passages</h2><div class="list">${rows || '<div class="empty">Aucun train dans le flux pour les 3 prochaines heures. Le flux temps réel ne couvre que les trains ayant une information du jour.</div>'}</div>`);
  wireSheet(fav);
}
function openTrain(num) {
  const t = (S.M.byNum.get(num) || [])[0]; if (!t) return toast('Train introuvable dans le flux', 'unknown');
  const fav = { type: 'train', id: num };
  const now = nowMs() / 1000;
  const items = t.stops.map((s, i) => {
    const tt = s.dep || s.arr, past = tt < now;
    const st = s.skipped ? 'major' : s.delay >= 1800 ? 'major' : s.delay >= 300 ? 'delay' : 'ok';
    return `<li data-status="${st}"><span class="rr-time" style="color:${past ? 'var(--ink-faint)' : 'var(--ink)'}">${fmtT(tt)}</span><span class="dot" style="--c:var(--${'status-' + st})"></span>
      <span class="${s.skipped ? 'skip' : ''}" style="font-weight:${i === 0 || i === t.stops.length - 1 ? 700 : 500}">${esc(s.name || 'Arrêt ' + s.uic)}</span>
      <span class="delay" style="color:var(--c)">${s.skipped ? 'Non desservi' : s.delay >= 60 ? '+' + mins(s.delay) : ''}</span></li>`;
  }).join('');
  sheet(`${sheetHead(`${t.origin} → ${t.dest}`, `${t.kind} ${t.num}`, fav)}
    <div class="tags">${pill(t.canceled ? 'major' : t.status, t.canceled ? 'Supprimé' : t.delayNow >= 300 ? 'Retard ' + mins(t.delayNow) + ' min' : 'À l’heure')}<span class="rr-data rr-data--confirmed">GTFS-RT</span></div>
    ${t.sits.length ? `<div class="list" style="margin:12px 0">${t.sits.map(sitItem).join('')}</div>` : ''}
    ${t.canceled ? '' : `<div class="take" id="take"><button class="rr-btn rr-btn--primary" id="takebtn">${icon('train')} Je prends ce train</button></div>`}
    <ol class="timeline">${items}</ol>
    <p class="faint" style="font-size:12px;margin-top:14px">Horaires affichés : horaires estimés en temps réel (retard inclus). Heure de Paris.</p>`);
  wireSheet(fav);
  const tb = $('#takebtn'); tb && (tb.onclick = () => takeForm(t));
}
function openRoute(a, b) {
  const r = S.M.routeInfo(a, b); if (!r) return;
  const fav = { type: 'route', a, b };
  sheet(`${sheetHead(`${r.a.name} → ${r.b.name}`, 'Trajet', fav)}
    <div class="tags">${pill(r.trips.length ? r.status : 'unknown')}</div>
    <div class="list" style="margin-top:12px">${r.trips.map(x => {
      const st = x.tr.canceled || x.from.skipped || x.to.skipped ? 'major' : x.to.delay >= 1800 ? 'major' : x.to.delay >= 300 ? 'delay' : 'ok';
      return `<button class="item" data-status="${st}" data-train="${esc(x.tr.num)}"><span class="rr-time" style="color:var(--ink);font-size:14px">${fmtT((x.from.dep || x.from.arr) - x.from.delay)}</span>
      <span class="item__t"><span class="rr-line">${esc(x.tr.kind)} ${esc(x.tr.num)}</span>arr. ${fmtT((x.to.arr || x.to.dep) - x.to.delay)}</span>
      <span class="item__r"><span class="delay">${x.tr.canceled ? 'Supprimé' : delayTxt(x.to.delay)}</span></span><span class="item__m">vers ${esc(x.tr.dest)}</span></button>`;
    }).join('') || '<div class="empty">Aucun train direct trouvé dans le flux pour les 6 prochaines heures.</div>'}</div>`);
  wireSheet(fav);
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

/* ---------- Ajout de favori ---------- */
function openAdd() {
  sheet(`${sheetHead('Ajouter un favori', 'Recherche', null)}
    <div class="rr-seg" id="addseg" style="margin:12px 0"><span class="rr-thumb"></span><button aria-pressed="true" data-k="station">Gare</button><button aria-pressed="false" data-k="route">Trajet</button><button aria-pressed="false" data-k="train">Train</button></div>
    <div id="addbody"></div>`);
  wireSheet(null);
  let kind = 'station', a = null;
  const seg = $('#addseg'), th = $('.rr-thumb', seg);
  const move = b => { th.style.left = b.offsetLeft + 'px'; th.style.width = b.offsetWidth + 'px'; };
  const body = () => {
    const ph = kind === 'train' ? 'Numéro de train (ex. 6194)' : kind === 'route' ? (a ? `Arrivée depuis ${a.name}` : 'Gare de départ') : 'Nom de la gare';
    $('#addbody').innerHTML = `${a && kind === 'route' ? `<div class="tags">${pill('ok', 'Départ : ' + a.name, true)}</div>` : ''}<label class="field"><span class="faint">${icon('search')}</span><input id="addq" placeholder="${esc(ph)}" autocomplete="off" inputmode="${kind === 'train' ? 'numeric' : 'text'}"></label><div class="list" id="addres" style="margin-top:10px"></div>`;
    const inp = $('#addq'), res = $('#addres');
    inp.oninput = () => {
      const q = inp.value.trim();
      if (kind === 'train') {
        const nums = q ? Array.from(S.M.byNum.keys()).filter(n => n.startsWith(q)).slice(0, 10) : [];
        res.innerHTML = nums.map(n => { const t = S.M.byNum.get(n)[0]; return `<button class="item" data-pick="${esc(n)}"><span class="item__icon" data-status="${t.status}">${icon('train')}</span><span class="item__t"><span class="rr-line">${esc(t.kind)} ${esc(n)}</span></span><span class="item__m">${esc(t.origin)} → ${esc(t.dest)}</span></button>`; }).join('') || (q ? `<button class="item" data-pick="${esc(q)}"><span class="item__icon" data-status="unknown">${icon('train')}</span><span class="item__t">Suivre le train ${esc(q)}</span><span class="item__m">Absent du flux du jour, il sera suivi dès qu’il circule.</span></button>` : '');
      } else {
        res.innerHTML = S.M.searchStations(q, 8).map(s => `<button class="item" data-pick="${esc(s.uic)}"><span class="item__icon" data-status="unknown">${icon('pin')}</span><span class="item__t">${esc(s.name)}</span><span class="item__m">${S.M.hub(s.uic)} trains suivis aujourd’hui</span></button>`).join('');
      }
    };
    res.onclick = e => {
      const b = e.target.closest('[data-pick]'); if (!b) return; const v = b.dataset.pick;
      if (kind === 'train') { addFav({ type: 'train', id: v }); }
      else if (kind === 'station') { addFav({ type: 'station', id: v }); }
      else if (!a) { a = S.M.stations.get(v); body(); $('#addq').focus(); }
      else { addFav({ type: 'route', a: a.uic, b: v }); }
    };
    inp.focus();
  };
  const addFav = f => { if (!isFav(f)) { S.favs.push(f); saveFavs(); } closeSheet(); toast('Ajouté aux favoris', 'ok'); render(); };
  seg.onclick = e => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; a = null; $$('button', seg).forEach(x => x.setAttribute('aria-pressed', x === b)); move(b); body(); };
  requestAnimationFrame(() => move($('[aria-pressed="true"]', seg))); body();
}

/* ---------- Carte ---------- */
function vMap() {
  return `${sourceBanner()}<h1>Carte du réseau</h1><p class="lead">Chaque point est une gare, chaque trait un train du flux. Les couleurs signalent retards et suppressions. Touchez une gare pour sa fiche.</p>
  <div class="mapbox" id="mapbox"><canvas id="cv"></canvas><div class="sweep" aria-hidden="true"></div>
    <div class="legend">${pill('ok', 'À l’heure', true)}${pill('delay', 'Retard ≥ 5 min', true)}${pill('major', 'Grave / supprimé', true)}</div>
    <div class="maptip" id="tip" hidden></div>
    <div class="mapctl"><button id="zin" aria-label="Zoom avant">+</button><button id="zout" aria-label="Zoom arrière">−</button><button id="zfit" aria-label="Recentrer">${icon('pin', 18)}</button></div></div>`;
}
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

/* ---------- Autour de moi ---------- */
function vAround() {
  return `${sourceBanner()}<h1>Autour de moi</h1><p class="lead">Les gares proches et leur état. La position n’est utilisée que sur cet appareil.</p>
  <div class="toolbar"><button class="rr-btn rr-btn--primary" id="loc">${icon('pin')} Me localiser</button><span class="faint" style="font-size:13px">ou choisir une gare :</span>
  <label class="field" style="max-width:320px"><input id="hq" placeholder="Ville ou gare" autocomplete="off"></label></div>
  <div class="list" id="hres"></div><div id="near"></div>`;
}
function mountAround() {
  const show = (lat, lon, label) => {
    S.here = { lat, lon, label };
    const R = 6371, d2r = Math.PI / 180;
    const dist = s => 2 * R * Math.asin(Math.sqrt(Math.sin((s.lat - lat) * d2r / 2) ** 2 + Math.cos(lat * d2r) * Math.cos(s.lat * d2r) * Math.sin((s.lon - lon) * d2r / 2) ** 2));
    const seen = new Set();
    const near = Array.from(S.M.stations.values()).filter(s => S.M.hub(s.uic) > 0).map(s => [dist(s), s]).filter(x => x[0] < 40).sort((a, b) => a[0] - b[0]).filter(x => !seen.has(x[1].name) && seen.add(x[1].name)).slice(0, 15);
    const rows = near.map(([d, s]) => { const i = S.M.stationInfo(s.uic); return `<button class="item" data-status="${i.status}" data-station="${esc(s.uic)}"><span class="item__icon">${icon(i.status)}</span><span class="item__t">${esc(s.name)}</span><span class="item__r">${pill(i.status, null, true)}</span><span class="item__m">${d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1).replace('.', ',') + ' km'} · ${i.delayed} en retard sur ${i.calls.length}</span></button>`; }).join('');
    $('#near').innerHTML = `<h2>Près de ${esc(label)}</h2><div class="list">${rows || '<div class="empty">Aucune gare avec des trains suivis dans un rayon de 40 km.</div>'}</div>`;
    bindItems($('#near'));
  };
  $('#loc').onclick = () => {
    if (!navigator.geolocation) return toast('Localisation indisponible ici', 'unknown');
    navigator.geolocation.getCurrentPosition(p => show(p.coords.latitude, p.coords.longitude, 'votre position'),
      () => toast('Localisation refusée ou indisponible dans cette fenêtre. Choisissez une gare.', 'unknown'), { timeout: 10000, maximumAge: 300000 });
  };
  $('#hq').oninput = e => { $('#hres').innerHTML = S.M.searchStations(e.target.value, 5).map(s => `<button class="item" data-pick="${esc(s.uic)}"><span class="item__icon" data-status="unknown">${icon('pin')}</span><span class="item__t">${esc(s.name)}</span></button>`).join(''); };
  $('#hres').onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; const s = S.M.stations.get(b.dataset.pick); $('#hres').innerHTML = ''; $('#hq').value = s.name; show(s.lat, s.lon, s.name); };
  if (S.here) show(S.here.lat, S.here.lon, S.here.label);
}

/* ---------- Plus, Historique, Réglages ---------- */
function vMore() {
  return `<h1>Plus</h1><div class="list" style="max-width:560px">
    <a class="item" href="#historique" style="text-decoration:none;color:inherit"><span class="item__icon" data-status="unknown">${icon('delay')}</span><span class="item__t">Historique des perturbations</span><span class="item__r">${icon('chevron')}</span></a>
    <a class="item" href="#reglages" style="text-decoration:none;color:inherit"><span class="item__icon" data-status="unknown">${icon('bell')}</span><span class="item__t">Notifications et réglages</span><span class="item__r">${icon('chevron')}</span></a>
    <a class="item" href="#iphone" style="text-decoration:none;color:inherit"><span class="item__icon" data-status="ok">${icon('star')}</span><span class="item__t">Widget iPhone</span><span class="item__m">Installer le widget d’écran d’accueil</span><span class="item__r">${icon('chevron')}</span></a>
    <a class="item" href="#widget" style="text-decoration:none;color:inherit"><span class="item__icon" data-status="unknown">${icon('expand')}</span><span class="item__t">Mode widget</span><span class="item__m">Le widget compact seul, pour un coin d’écran</span><span class="item__r">${icon('chevron')}</span></a></div>`;
}
function record(prev) {
  const M = S.M, h = store.get('hist', []);
  const point = { t: M.at, src: M.source, delayed: M.stats.delayed, canceled: M.stats.canceled, sits: M.active.length };
  if (!h.length || h[h.length - 1].t !== point.t) { h.push(point); store.set('hist', h.slice(-288)); }
  const seen = store.get('seen', {});
  for (const s of M.active) { if (s.status === 'unknown') continue; const e = seen[s.id] || { first: M.at, title: s.title, status: s.status, where: where(s) }; e.last = M.at; seen[s.id] = e; }
  const keys = Object.keys(seen).sort((a, b) => seen[b].last - seen[a].last).slice(0, 400); const out = {}; keys.forEach(k => out[k] = seen[k]); store.set('seen', out);
}
function vHistory() {
  const h = store.get('hist', []), seen = store.get('seen', {});
  const max = Math.max(1, ...h.map(p => p.delayed));
  const list = Object.entries(seen).sort((a, b) => b[1].last - a[1].last).slice(0, 80);
  return `<h1>Historique</h1><p class="lead">Ce que RailRadar a vu à chaque actualisation, conservé sur cet appareil (${h.length} relevé${h.length > 1 ? 's' : ''}).</p>
  <div class="panel"><div class="rr-overline">Trains en retard de 5 min ou plus, par relevé</div>
  <div class="bars" role="img" aria-label="Évolution du nombre de trains en retard">${h.slice(-96).map(p => `<span style="height:${Math.max(3, p.delayed / max * 100)}%" title="${esc(fmtD(p.t))} : ${p.delayed}"></span>`).join('')}</div>
  <div style="display:flex;justify-content:space-between" class="rr-time"><span>${h.length ? esc(fmtD(h[Math.max(0, h.length - 96)].t)) : ''}</span><span>${h.length ? esc(fmtD(h[h.length - 1].t)) : ''}</span></div>
  ${h.length < 3 ? '<p class="faint" style="font-size:13px">L’historique se remplit à chaque actualisation en direct. Avec l’instantané figé, il ne contient qu’un relevé.</p>' : ''}</div>
  <h2>Perturbations observées</h2><div class="list">${list.map(([id, e]) => `<div class="item" data-status="${e.status}" style="cursor:default"><span class="item__icon">${icon(e.status)}</span><span class="item__t">${esc(e.title.slice(0, 90))}</span><span class="item__r"><span class="rr-time">${esc(fmtD(e.first))}</span></span><span class="item__m">${esc(e.where)}${e.last !== e.first ? ' · vu jusqu’à ' + esc(fmtD(e.last)) : ''}</span></div>`).join('') || '<div class="empty">Rien encore.</div>'}</div>
  <p style="margin-top:16px"><button class="rr-btn rr-btn--quiet" id="clearh">Effacer l’historique</button></p>`;
}
function vSettings() {
  const c = S.cfg, perm = 'Notification' in window ? Notification.permission : 'indisponible';
  const sw = (k, on) => `<button class="switch" role="switch" aria-checked="${on}" data-sw="${k}" aria-label="${k}"></button>`;
  const seg = (k, opts, v) => `<div class="rr-seg" data-seg="${k}"><span class="rr-thumb"></span>${opts.map(([val, l]) => `<button aria-pressed="${String(v) === String(val)}" data-v="${val}">${l}</button>`).join('')}</div>`;
  return `<h1>Réglages</h1><div class="panel" style="max-width:640px">
    <div class="setrow"><div>Thème<small>Auto suit le réglage de l’appareil.</small></div>${seg('theme', [['auto', 'Auto'], ['dark', 'Nuit'], ['light', 'Jour']], c.theme)}</div>
    <div class="setrow"><div>Actualisation automatique<small>En direct seulement.</small></div>${seg('refresh', [[0, 'Off'], [60, '1 min'], [120, '2 min'], [300, '5 min']], c.refresh)}</div>
    <div class="setrow"><div>Temps pour rejoindre la gare<small>Sert à l’alerte « Partez maintenant » de Mon trajet.</small></div>${seg('walk', [[5, '5'], [10, '10'], [15, '15'], [20, '20'], [30, '30 min']], c.walk)}</div>
    <div class="setrow"><div>Alertes sur mes favoris<small>Bandeau dans l’app à chaque nouvelle perturbation${perm === 'granted' ? ', plus notification système' : ''}.</small></div>${sw('notify', c.notify)}</div>
    <div class="setrow"><div>Seuil de retard<small>Alerter à partir de ce retard.</small></div>${seg('threshold', [[5, '5 min'], [10, '10'], [15, '15'], [30, '30']], c.threshold)}</div>
    <div class="setrow"><div>Inclure les travaux</div>${sw('notifyWorks', c.notifyWorks)}</div>
    <div class="setrow"><div>Notifications système<small>${perm === 'granted' ? 'Autorisées.' : perm === 'denied' ? 'Refusées dans le navigateur.' : perm === 'indisponible' ? 'Indisponibles ici. Sur iPhone : app ajoutée à l’écran d’accueil, iOS 16.4 ou plus.' : 'Pas encore autorisées.'}</small></div>${perm === 'default' ? '<button class="rr-btn" id="perm">Autoriser</button>' : ''}</div>
  </div>
  <h2>Sources de données</h2><div class="panel" style="max-width:640px;font-size:14px">
    <p style="margin-top:0">Mode actuel : <b>${S.M.source === 'live' ? 'direct' : 'instantané figé'}</b>${S.lastError && S.M.source !== 'live' ? ` <span class="faint">(flux direct inaccessible ici : ${esc(S.lastError)})</span>` : ''}.</p>
    <dl class="kv"><dt>Retards, suppressions</dt><dd>GTFS-RT Trip Updates · ${fmtD(S.M.tuAt)}</dd><dt>Messages</dt><dd>SIRI Lite Situation Exchange · ${fmtD(S.M.sxAt)}</dd><dt>Gares</dt><dd>Gares de voyageurs, open data SNCF</dd><dt>Diffusion</dt><dd>transport.data.gouv.fr</dd></dl>
    <p class="faint" style="margin-bottom:0">Le flux temps réel couvre les TER, TGV INOUI, OUIGO, Intercités et cars TER qui ont une information du jour. Les RER et Transilien n’y sont pas. RailRadar est indépendant et n’est pas un service SNCF.</p></div>
  <p style="margin-top:16px"><button class="rr-btn rr-btn--quiet" id="resetfav">Rétablir les favoris d’exemple</button></p>`;
}
function mountSettings() {
  $$('[data-seg]').forEach(seg => {
    const th = $('.rr-thumb', seg), move = b => { th.style.left = b.offsetLeft + 'px'; th.style.width = b.offsetWidth + 'px'; };
    requestAnimationFrame(() => move($('[aria-pressed="true"]', seg)));
    seg.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('[data-v]', seg).forEach(x => x.setAttribute('aria-pressed', x === b)); move(b);
      const k = seg.dataset.seg, v = b.dataset.v; S.cfg[k] = k === 'theme' ? v : +v; store.set('cfg', S.cfg); if (k === 'theme') applyTheme(); if (k === 'refresh') schedule(); };
  });
  $$('[data-sw]').forEach(b => b.onclick = () => { const k = b.dataset.sw; S.cfg[k] = !S.cfg[k]; b.setAttribute('aria-checked', S.cfg[k]); store.set('cfg', S.cfg); });
  const p = $('#perm'); p && (p.onclick = async () => { try { await Notification.requestPermission(); } catch (e) {} render(); });
  $('#resetfav').onclick = () => { S.favs = DEFAULT_FAVS.slice(); saveFavs(); toast('Favoris rétablis', 'ok'); };
}
document.addEventListener('click', e => { if (e.target.id === 'clearh') { store.set('hist', []); store.set('seen', {}); render(); } });

/* ---------- Alertes ---------- */
function notifyCheck() {
  if (!S.cfg.notify || !S.M) return;
  const fresh = [];
  for (const r of favRows()) {
    if (r.status === 'ok' || r.status === 'unknown' || (r.status === 'works' && !S.cfg.notifyWorks)) continue;
    if (r.f.type === 'train') { const t = S.M.byNum.get(r.f.id)?.[0]; if (t && !t.canceled && t.delayNow < S.cfg.threshold * 60) continue; }
    const key = favKey(r.f) + ':' + r.status;
    if (S.notified[key] && Date.now() - S.notified[key] < 3 * 3600e3) continue;
    S.notified[key] = Date.now(); fresh.push(r);
  }
  store.set('notified', S.notified);
  if (!fresh.length) return;
  const r = fresh[0];
  toast(`${r.name} : ${r.note}`, r.status);
  try { if (S.M.source === 'live' && 'Notification' in window && Notification.permission === 'granted') new Notification('RailRadar · ' + r.name, { body: r.note, tag: favKey(r.f) }); } catch (e) {}
}
let toastT;
function toast(msg, st) {
  const t = $('#toast'); t.innerHTML = `<span style="color:var(--c)" data-status="${st || 'ok'}">${icon(st || 'ok')}</span><span>${esc(msg)}</span>`;
  t.querySelector('[data-status]').style.color = `var(--status-${st || 'ok'})`;
  t.dataset.open = 'true'; clearTimeout(toastT); toastT = setTimeout(() => t.dataset.open = 'false', 3600);
}

/* ---------- Mode widget ---------- */
let wExpanded = false;
function vWidget() {
  const rows = favRows(), g = rows.length ? worst(rows.map(r => r.status === 'unknown' ? 'ok' : r.status)) : 'ok';
  const hit = rows.filter(r => r.status !== 'ok' && r.status !== 'unknown').sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status]);
  const head = { ok: 'Trafic normal sur vos favoris', delay: 'Trafic perturbé sur vos favoris', major: 'Perturbation importante', works: 'Travaux sur vos favoris' }[g];
  const top = hit[0];
  return `<div class="rr-widget rr-root" data-expanded="${wExpanded}">
    <div class="rr-widget__head">${mark(20)}<span class="rr-wordmark" style="font-size:13px">Rail<b>Radar</b></span><span class="rr-data ${S.M.source === 'live' ? 'rr-data--confirmed' : 'rr-data--estimated'}">${S.M.source === 'live' ? 'Direct' : 'Figé'}</span>
      <div class="rr-widget__tools"><button class="rr-iconbtn" data-w="refresh" aria-label="Actualiser">${icon('refresh')}</button><button class="rr-iconbtn" data-w="expand" aria-label="${wExpanded ? 'Réduire' : 'Agrandir'}">${icon(wExpanded ? 'collapse' : 'expand')}</button><a class="rr-iconbtn" href="#accueil" aria-label="Ouvrir l’app">${icon('chevron')}</a></div></div>
    <div class="rr-widget__state"><div>${pill(g)}<p class="rr-widget__headline">${head}</p></div><div class="rr-metric">${hit.length}<small>touché${hit.length > 1 ? 's' : ''}</small></div></div>
    ${top ? `<button class="rr-alert" data-status="${top.status}" data-fav="${S.favs.indexOf(top.f)}" style="border:0;width:calc(100% - 16px);text-align:left"><span class="rr-alert__icon">${icon(top.status)}</span><span><span class="rr-alert__title">${esc(top.name)}</span><br><span class="rr-alert__meta">${esc(top.note)}</span></span></button>` : `<div class="rr-alert" data-status="ok" style="cursor:default"><span class="rr-alert__icon">${icon('ok')}</span><span class="rr-alert__meta">Rien à signaler sur vos ${rows.length} favoris.</span></div>`}
    <div class="rr-more"><div><div class="rr-more__inner"><div class="rr-panel" style="min-height:0">${rows.map(r => `<button class="rr-fav" data-fav="${S.favs.indexOf(r.f)}" style="border:0;background:transparent;text-align:left;cursor:pointer;width:100%"><span class="rr-pill rr-pill--dot" data-status="${r.status}"></span><span class="rr-fav__name">${esc(r.name)}</span><span class="rr-fav__note">${esc(r.note)}</span></button>`).join('')}</div></div></div></div>
    <div class="rr-widget__foot"><span class="rr-fresh"><span class="rr-live"${S.M.source === 'live' ? '' : ' data-stale="true"'}></span><span class="rr-time">Màj ${fmtT(S.M.at / 1000)}</span></span><span class="rr-dots">${rows.map(r => `<span data-status="${r.status}" title="${esc(r.name)}"></span>`).join('')}</span></div></div>`;
}
function mountWidget() {
  const w = $('.rr-widget'); bindItems(w);
  w.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b) return; if (b.dataset.w === 'refresh') load(true); else { wExpanded = !wExpanded; w.dataset.expanded = wExpanded; b.innerHTML = icon(wExpanded ? 'collapse' : 'expand'); } });
}



/* ---------- Mon trajet : départ, G30, plan B, partage ---------- */
S.trip = store.get('trip', null);
const sameSt = (a, b) => { const x = S.M.stations.get(a), y = S.M.stations.get(b); return a === b || (x && y && x.name === y.name); };
const stName = u => (S.M.stations.get(u) || {}).name || 'Arrêt ' + u;
function takeForm(t) {
  const now = nowMs() / 1000;
  const opts = t.stops.map((s, i) => ({ i, s })).filter(x => x.s.name);
  const first = (opts.find(x => (x.s.dep || x.s.arr) >= now) || opts[0]).i;
  const favSt = opts.find(x => x.i >= first && S.favs.some(f => f.type === 'station' && sameSt(f.id, x.s.uic)));
  const from = favSt ? favSt.i : first;
  const o = (sel) => opts.map(x => `<option value="${x.i}"${x.i === sel ? ' selected' : ''}>${esc(fmtT((x.s.dep || x.s.arr) - x.s.delay))} · ${esc(x.s.name)}</option>`).join('');
  $('#take').innerHTML = `<div class="panel" style="padding:14px"><div class="rr-overline">Mon trajet</div>
    <label class="lbl">Je monte à<select id="tfrom" class="sel">${o(from)}</select></label>
    <label class="lbl">Je descends à<select id="tto" class="sel">${o(opts[opts.length - 1].i)}</select></label>
    <button class="rr-btn rr-btn--primary" id="tgo" style="width:100%;margin-top:6px">Suivre ce trajet</button></div>`;
  $('#tgo').onclick = () => {
    const a = +$('#tfrom').value, b = +$('#tto').value;
    if (b <= a) return toast('La gare d’arrivée doit être après la gare de départ', 'unknown');
    S.trip = { num: t.num, date: t.date, from: t.stops[a].uic, to: t.stops[b].uic, set: Date.now() };
    store.set('trip', S.trip); closeSheet(); toast('Trajet suivi : alertes de départ activées', 'ok');
    if (route() !== 'accueil') location.hash = 'accueil'; else render();
  };
}
function tripState(tp) {
  const M = S.M, now = nowMs() / 1000;
  const t = (M.byNum.get(tp.num) || [])[0];
  if (!t) return { missing: true };
  const i = t.stops.findIndex(s => sameSt(s.uic, tp.from)); const j = t.stops.findIndex((s, k) => k > i && sameSt(s.uic, tp.to));
  if (i < 0 || j < 0) return { missing: true, t };
  const A = t.stops[i], B = t.stops[j];
  const depEst = A.dep || A.arr, depSch = depEst - A.delay, arrEst = B.arr || B.dep, arrSch = arrEst - B.delay;
  const canceled = t.canceled || A.skipped || B.skipped;
  const leave = depEst - (S.cfg.walk || 0) * 60;
  const phase = canceled ? 'canceled' : now > arrEst + 300 ? 'arrived' : now >= depEst ? 'onboard' : 'before';
  let pos = i; for (let k = i; k <= j; k++) if ((t.stops[k].dep || t.stops[k].arr) <= now) pos = k;
  const progress = phase === 'onboard' ? Math.min(1, Math.max(0, (now - depEst) / Math.max(60, arrEst - depEst))) : phase === 'arrived' ? 1 : 0;
  const status = canceled ? 'major' : B.delay >= 1800 ? 'major' : (B.delay >= 300 || A.delay >= 300) ? 'delay' : 'ok';
  return { t, i, j, A, B, depEst, depSch, arrEst, arrSch, canceled, leave, phase, pos, progress, status, now };
}
const inMin = s => { const m = Math.round(s / 60); return m <= 0 ? 'maintenant' : m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
function planB(tp, st) {
  const r = S.M.routeInfo(tp.from, tp.to); if (!r) return [];
  const now = st.now;
  return r.trips.filter(x => x.tr.num !== tp.num && !x.tr.canceled && !x.from.skipped && !x.to.skipped && (x.from.dep || x.from.arr) >= now + 120)
    .sort((a, b) => (a.to.arr || a.to.dep) - (b.to.arr || b.to.dep)).slice(0, 3);
}
const G30_URL = kind => /INOUI|Intercit/i.test(kind) ? 'https://www.sncf-voyageurs.com/fr/contactez-nous/en-cas-de-retard/tgv-inoui-intercites/' : 'https://www.sncf-connect.com/aide/retard-de-votre-train-et-remboursement';
function tripCard() {
  if (!S.trip) return '';
  const tp = S.trip, st = tripState(tp);
  const head = `<div class="trip__top"><span class="rr-overline">Mon trajet</span><span class="grow"></span>
    <button class="rr-iconbtn" data-trip="share" aria-label="Partager le suivi">${icon('share')}</button><button class="rr-iconbtn" data-trip="stop" aria-label="Arrêter le suivi">${icon('close')}</button></div>`;
  if (st.missing) return `<section class="trip panel" data-status="unknown">${head}<p class="trip__h">Train ${esc(tp.num)}</p><p class="muted" style="margin:0">Ce train n’apparaît plus dans le flux temps réel (trajet terminé ou pas encore publié).</p></section>`;
  const { t, A, B } = st;
  let big = '', sub = '';
  if (st.phase === 'canceled') { big = t.canceled ? 'Train supprimé' : 'Arrêt non desservi'; sub = 'Voici les prochains trains pour le même trajet.'; }
  else if (st.phase === 'before') { const l = st.leave - st.now; big = l <= 0 ? 'Partez maintenant' : `Partez ${inMin(l)}`; sub = `à ${fmtT(st.leave)}, pour un départ ${A.delay >= 60 ? `estimé à ${fmtT(st.depEst)} (prévu ${fmtT(st.depSch)}, +${mins(A.delay)} min)` : `à ${fmtT(st.depEst)}, à l’heure`} · ${S.cfg.walk} min pour rejoindre la gare`; }
  else if (st.phase === 'onboard') { big = `Arrivée ${fmtT(st.arrEst)}`; sub = B.delay >= 60 ? `Prévue ${fmtT(st.arrSch)}, +${mins(B.delay)} min · prochain arrêt : ${esc(stName(t.stops[Math.min(st.pos + 1, st.j)].uic))}` : `À l’heure · prochain arrêt : ${esc(stName(t.stops[Math.min(st.pos + 1, st.j)].uic))}`; }
  else { big = `Arrivé à ${fmtT(st.arrEst)}`; sub = B.delay >= 60 ? `Avec ${mins(B.delay)} min de retard.` : 'À l’heure.'; }
  const g30 = !st.canceled && B.delay >= 1800 ? `<a class="g30" href="${G30_URL(t.kind)}" target="_blank" rel="noopener">${icon('bell')}<span><b>Retard de ${mins(B.delay)} min à l’arrivée : vous pouvez sans doute demander une compensation.</b><br><span class="muted">${/INOUI|Intercit/i.test(t.kind) ? 'Garantie G30 (TGV INOUI, Intercités), demande à faire en ligne.' : 'Les règles dépendent du train (TER : règles régionales ; OUIGO : conditions propres).'} Retard calculé par RailRadar d’après le flux : la décision revient au transporteur.</span></span>${icon('chevron')}</a>` : '';
  const alt = st.canceled || B.delay >= 1800 ? planB(tp, st) : [];
  const altHtml = alt.length ? `<div class="rr-overline" style="margin:14px 0 6px">Plan B · même trajet</div><div class="list">${alt.map(x => `<button class="item" data-train="${esc(x.tr.num)}" data-status="${x.to.delay >= 300 ? 'delay' : 'ok'}"><span class="rr-time" style="color:var(--ink);font-size:14px">${fmtT(x.from.dep || x.from.arr)}</span><span class="item__t"><span class="rr-line">${esc(x.tr.kind)} ${esc(x.tr.num)}</span>arr. ${fmtT(x.to.arr || x.to.dep)}</span><span class="item__r"><span class="delay">${delayTxt(x.to.delay)}</span></span><span class="item__m">${(x.to.arr || x.to.dep) < st.arrEst && !st.canceled ? 'Arrive avant votre train' : 'Départ ' + inMin((x.from.dep || x.from.arr) - st.now)}</span></button>`).join('')}</div>` : (st.canceled ? '<p class="muted">Aucun autre train direct dans les 6 prochaines heures dans le flux.</p>' : '');
  return `<section class="trip panel" data-status="${st.status}">${head}
    <div class="trip__route"><span class="rr-line">${esc(t.kind)} ${esc(t.num)}</span> ${esc(stName(A.uic))} → ${esc(stName(B.uic))}</div>
    <p class="trip__h" id="tripbig">${big}</p><p class="muted" style="margin:0;font-size:14px" id="tripsub">${sub}</p>
    <div class="trip__bar"><i style="width:${Math.round(st.progress * 100)}%"></i></div>
    <div class="trip__ends rr-time"><span>${fmtT(st.depEst)} ${esc(stName(A.uic))}</span><span>${esc(stName(B.uic))} ${fmtT(st.arrEst)}</span></div>
    ${g30}${altHtml}</section>`;
}
function shareLink(tp) { return location.origin + location.pathname + '#suivi-' + tp.num + '-' + tp.from + '-' + tp.to; }
async function shareTrip(tp) {
  const url = shareLink(tp), text = `Suivez mon train ${tp.num} (${stName(tp.from)} → ${stName(tp.to)}) en direct sur RailRadar`;
  if (S.M.source !== 'live') toast('Partagez depuis la version en ligne pour un lien utilisable', 'unknown');
  try { if (navigator.share) { await navigator.share({ title: 'RailRadar', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Lien de suivi copié', 'ok'); } catch (e) { toast('Copie impossible ici : ' + url, 'unknown'); }
}
function mountTrip() {
  const el = $('.trip'); if (!el) return;
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-trip]'); if (!b) return;
    if (b.dataset.trip === 'stop') { S.trip = null; store.set('trip', null); render(); toast('Suivi du trajet arrêté', 'ok'); }
    else shareTrip(S.trip);
  });
}
/* Alerte départ : vérifiée toutes les 20 s, déclenchée une fois par trajet */
function departureCheck() {
  if (!S.trip || !S.M) return;
  const st = tripState(S.trip); if (st.missing || st.phase !== 'before') return;
  const big = $('#tripbig'); if (big) { const l = st.leave - st.now; big.textContent = l <= 0 ? 'Partez maintenant' : `Partez ${inMin(l)}`; }
  const key = 'leave:' + S.trip.num + ':' + S.trip.from;
  if (st.leave - st.now <= 0 && !S.notified[key]) {
    S.notified[key] = Date.now(); store.set('notified', S.notified);
    const msg = `Partez maintenant : train ${S.trip.num} à ${fmtT(st.depEst)} de ${stName(S.trip.from)}${st.A.delay >= 60 ? ` (+${mins(st.A.delay)} min)` : ''}`;
    toast(msg, 'delay');
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('RailRadar', { body: msg, tag: key }); } catch (e) {}
  }
}
setInterval(departureCheck, 20000);

/* Vue partagée : suivi d'un train par un proche */
function followParams() { const m = /^suivi-(\d+)-(\d{8})-(\d{8})$/.exec(location.hash.slice(1)); return m ? { num: m[1], from: m[2], to: m[3] } : null; }
function vFollow() {
  const tp = followParams(); if (!tp) return '<div class="empty">Lien de suivi invalide.</div>';
  const st = tripState(tp);
  if (st.missing) return `<h1>Suivi du train ${esc(tp.num)}</h1><div class="empty">Ce train n’apparaît pas (ou plus) dans le flux temps réel. Le trajet est peut-être terminé.</div>`;
  const { t, A, B } = st;
  const stops = t.stops.slice(st.i, st.j + 1).map((s, k) => {
    const idx = st.i + k, passed = idx <= st.pos && st.phase !== 'before', tt = s.dep || s.arr;
    const c = s.skipped ? 'major' : s.delay >= 1800 ? 'major' : s.delay >= 300 ? 'delay' : 'ok';
    return `<li><span class="rr-time" style="color:${passed ? 'var(--ink-faint)' : 'var(--ink)'}">${fmtT(tt)}</span><span class="dot" style="--c:var(--status-${c})${idx === st.pos && st.phase === 'onboard' ? ';background:var(--status-' + c + ')' : ''}"></span><span class="${s.skipped ? 'skip' : ''}" style="font-weight:${k === 0 || idx === st.j ? 700 : 500}">${esc(s.name || 'Arrêt')}</span><span class="delay" style="color:var(--status-${c})">${s.delay >= 60 ? '+' + mins(s.delay) : ''}</span></li>`;
  }).join('');
  const headline = st.canceled ? 'Train supprimé' : st.phase === 'arrived' ? `Arrivé à ${fmtT(st.arrEst)}` : st.phase === 'onboard' ? `Arrivée estimée ${fmtT(st.arrEst)}` : `Départ ${fmtT(st.depEst)}, arrivée ${fmtT(st.arrEst)}`;
  return `${sourceBanner()}<section class="hero follow" data-status="${st.status}">${radarBg()}
    <div style="padding:18px"><div class="rr-overline">Suivi partagé</div><div class="trip__route" style="margin-top:6px"><span class="rr-line">${esc(t.kind)} ${esc(t.num)}</span> ${esc(stName(A.uic))} → ${esc(stName(B.uic))}</div>
    <p class="hero__h" style="font-size:24px;line-height:30px">${headline}</p>
    <div class="tags">${pill(st.status, st.canceled ? 'Supprimé' : B.delay >= 60 ? `Retard ${mins(B.delay)} min` : 'À l’heure')}<span class="rr-data rr-data--confirmed">${S.M.source === 'live' ? 'Direct' : 'Instantané'} · ${fmtT(S.M.at / 1000)}</span></div>
    <div class="trip__bar" style="margin-top:14px"><i style="width:${Math.round(st.progress * 100)}%"></i></div></div></section>
    <h2>Arrêts du trajet</h2><ol class="timeline panel" style="padding:8px 16px">${stops}</ol>
    <p class="faint" style="font-size:12px;margin-top:12px">Mis à jour automatiquement. Données : flux temps réel SNCF (open data). RailRadar est un outil indépendant.</p>
    <p><a class="rr-btn" href="#accueil" style="text-decoration:none">Découvrir RailRadar</a></p>`;
}
function mountFollow() {}

/* ---------- Widget iPhone (Scriptable) ---------- */
let widgetCode = '';
const favParam = () => S.favs.map(f => {
  const n = u => (S.M.stations.get(u) || {}).name || '';
  return f.type === 'train' ? f.id : f.type === 'route' ? `${n(f.a)} > ${n(f.b)}` : n(f.id);
}).filter(Boolean).join('; ');
function vIphone() {
  const step = (n, t, body) => `<li class="step"><span class="step__n">${n}</span><div><b>${t}</b><div class="muted" style="font-size:14px;margin-top:2px">${body}</div></div></li>`;
  return `<h1>Widget iPhone</h1><p class="lead">Un vrai widget d’écran d’accueil, en petit, moyen ou grand, qui lit le flux en direct. Il passe par l’app gratuite Scriptable.</p>
  <div class="grid2"><section class="panel"><ol class="steps">
    ${step(1, 'Installer Scriptable', 'Gratuite sur l’App Store. <a href="https://apps.apple.com/app/scriptable/id1405459188">Ouvrir l’App Store</a>')}
    ${step(2, 'Copier le script', `<button class="rr-btn rr-btn--primary" id="copyscript" style="margin-top:8px" disabled>Copier le script RailRadar</button>`)}
    ${step(3, 'Le coller dans Scriptable', 'Ouvrez Scriptable, touchez <b>+</b> en haut à droite, collez, puis touchez le titre pour le renommer « RailRadar ». Touchez ▶︎ pour vérifier.')}
    ${step(4, 'Ajouter le widget', 'Appui long sur l’écran d’accueil, <b>+</b> en haut à gauche, cherchez Scriptable, choisissez une taille, puis <b>Ajouter le widget</b>.')}
    ${step(5, 'Le relier à vos favoris', `Appui long sur le widget, <b>Modifier le widget</b> : Script = RailRadar, et dans <b>Parameter</b> collez :<div class="param" id="param">${esc(favParam())}</div><button class="rr-btn" id="copyparam">Copier le paramètre</button>`)}
  </ol></section>
  <section><div class="panel"><div class="rr-overline">Format du paramètre</div>
    <dl class="kv"><dt>Gare</dt><dd>Lyon Part Dieu</dd><dt>Trajet</dt><dd>Lyon Part Dieu &gt; Grenoble</dd><dt>Train</dt><dd>6194</dd><dt>Plusieurs</dt><dd>séparés par « ; », 6 au plus</dd></dl>
    <p class="faint" style="font-size:13px;margin:0">iOS actualise les widgets environ toutes les 5 à 15 minutes. Toucher le widget ouvre RailRadar. Le widget affiche retards et suppressions ; les messages détaillés restent dans l’app.</p></div>
  </section></div>`;
}
function mountIphone() {
  const b = $('#copyscript');
  const ready = () => { b.disabled = false; };
  if (widgetCode) ready(); else fetch('widget/RailRadar.js').then(r => r.ok ? r.text() : Promise.reject()).then(t => { widgetCode = t; ready(); }).catch(() => { b.textContent = 'Script indisponible ici'; });
  const copy = async (txt, okMsg) => { try { await navigator.clipboard.writeText(txt); toast(okMsg, 'ok'); } catch (e) { toast('Copie refusée ici. Ouvrez RailRadar dans Safari.', 'unknown'); } };
  b.onclick = () => copy(widgetCode, 'Script copié. Collez-le dans Scriptable.');
  $('#copyparam').onclick = () => copy(favParam(), 'Paramètre copié');
}

/* ---------- Démarrage ---------- */
let timer;
function schedule() { clearInterval(timer); if (S.cfg.refresh > 0) timer = setInterval(() => { if (!S.liveBlocked && document.visibilityState === 'visible') load(false); }, S.cfg.refresh * 1000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.M && S.M.source === 'live' && Date.now() - S.M.at > 120000) load(false); });
async function boot() {
  applyTheme();
  $('#nav').innerHTML = [['accueil', 'Accueil'], ['perturbations', 'Perturbations'], ['carte', 'Carte'], ['autour', 'Autour de moi'], ['plus', 'Plus']].map(([r, l]) => `<a href="#${r}" data-r="${r}">${navIcon(r)}<span>${l}</span></a>`).join('');
  $('#brand').innerHTML = mark(28) + '<span class="rr-wordmark">Rail<b>Radar</b></span>';
  $('#refresh').innerHTML = icon('refresh', 18); $('#refresh').onclick = () => load(true);
  $('#scrim').onclick = closeSheet;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
  window.addEventListener('hashchange', () => { closeSheet(); render(); window.scrollTo(0, 0); });
  render();
  try { S.stations = await (await fetch('stations.json')).json(); } catch (e) { $('#main').innerHTML = '<div class="empty">Impossible de charger la liste des gares.</div>'; return; }
  await load(false); schedule();
}
boot();
}
