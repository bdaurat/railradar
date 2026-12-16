/* RailRadar — utilitaires partagés des aperçus (icônes, jeu de données fictif, formatage). Aucun accès réseau. */
(function () {
  var S = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  function svg(body, size) {
    size = size || 16;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 16 16" aria-hidden="true" ' + S + '>' + body + '</svg>';
  }
  var paths = {
    ok: '<circle cx="8" cy="8" r="6.2"/><path d="M5.3 8.2l1.8 1.8 3.6-3.8"/>',
    delay: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.8V8l2.2 1.5"/>',
    major: '<path d="M5.4 1.8h5.2l3.6 3.6v5.2l-3.6 3.6H5.4l-3.6-3.6V5.4z"/><path d="M5.2 8h5.6"/>',
    works: '<path d="M8 1.6l6.4 6.4L8 14.4 1.6 8z"/><path d="M8 5.4v3.4"/><path d="M8 10.9v.1"/>',
    unknown: '<circle cx="8" cy="8" r="6.2" stroke-dasharray="2.2 2.2"/><path d="M5.6 8h4.8"/>',
    refresh: '<path d="M13.2 6.4A5.4 5.4 0 0 0 3.4 5"/><path d="M3 2.4V5.2h2.8"/><path d="M2.8 9.6a5.4 5.4 0 0 0 9.8 1.4"/><path d="M13 13.6v-2.8h-2.8"/>',
    expand: '<path d="M9.6 2.6h3.8v3.8"/><path d="M13.4 2.6L9 7"/><path d="M6.4 13.4H2.6V9.6"/><path d="M2.6 13.4L7 9"/>',
    collapse: '<path d="M13 7H9V3"/><path d="M9 7l4.4-4.4"/><path d="M3 9h4v4"/><path d="M7 9l-4.4 4.4"/>',
    star: '<path d="M8 1.9l1.85 3.9 4.25.55-3.1 2.95.8 4.2L8 11.45 4.2 13.5l.8-4.2L1.9 6.35l4.25-.55z"/>',
    pin: '<path d="M8 14.4s4.6-4.1 4.6-7.6a4.6 4.6 0 0 0-9.2 0c0 3.5 4.6 7.6 4.6 7.6z"/><circle cx="8" cy="6.8" r="1.6"/>',
    bell: '<path d="M4 11.6V7.2a4 4 0 0 1 8 0v4.4l1.2 1.2H2.8z"/><path d="M6.6 14.2h2.8"/>',
    chevron: '<path d="M6 3.6L10.4 8 6 12.4"/>',
    search: '<circle cx="7.2" cy="7.2" r="4.6"/><path d="M10.6 10.6l3.2 3.2"/>',
    train: '<rect x="3.4" y="1.8" width="9.2" height="9.6" rx="2.6"/><path d="M3.4 7.2h9.2"/><path d="M5.4 14.2l1.2-2.8M10.6 14.2l-1.2-2.8"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    share: '<path d="M8 10V2.2"/><path d="M5.2 4.8L8 2l2.8 2.8"/><path d="M5 7H3.8v7h8.4V7H11"/>'
  };
  var icon = function (name, size) { return svg(paths[name] || paths.unknown, size); };

  /* Marque RailRadar : un rail horizontal et deux arcs de balayage. Dessin original, sans lien avec un logo existant. */
  var markN = 0;
  var mark = function (size) {
    size = size || 20;
    var gid = 'rrm' + (++markN);
    return '<svg class="rr-mark" width="' + size + '" height="' + size + '" viewBox="0 0 20 20" aria-hidden="true">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--brand)"/><stop offset="1" stop-color="var(--brand-end)"/></linearGradient></defs>' +
      '<rect width="20" height="20" rx="6" fill="url(#' + gid + ')"/>' +
      '<path d="M4.2 14.6h11.6" stroke="var(--on-brand)" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path class="rr-mark__a1" d="M6.4 11.6a3.6 3.6 0 0 1 7.2 0" fill="none" stroke="var(--on-brand)" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path class="rr-mark__a2" d="M3.8 11.6a6.2 6.2 0 0 1 12.4 0" fill="none" stroke="var(--on-brand)" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>' +
      '<circle class="rr-mark__blip" cx="14.4" cy="7.2" r="1.15" fill="var(--on-brand)"/>' +
      '</svg>';
  };

  var statusLabel = { ok: 'Normal', delay: 'Perturbé', major: 'Interrompu', works: 'Travaux', unknown: 'Inconnu' };

  /* JEU DE DONNÉES FICTIF — à ne jamais présenter comme réel. Chaque objet porte provenance:"fictive". */
  var demo = {
    provenance: 'fictive',
    favorites: [
      { kind: 'gare', name: 'Lyon Part-Dieu', status: 'delay', note: 'Retards jusqu’à 15 min' },
      { kind: 'ligne', code: 'TER 52', name: 'Lyon – Grenoble', status: 'major', note: 'Interrompu entre deux gares' },
      { kind: 'train', code: '6194', name: 'Marseille → Paris', status: 'ok', note: 'À l’heure' },
      { kind: 'ligne', code: 'TER 31', name: 'Valence – Chambéry', status: 'works', note: 'Travaux de nuit' }
    ],
    events: [
      { id: 'e1', status: 'major', line: 'TER 52', title: 'Circulation interrompue', where: 'Entre Voiron et Moirans', since: '11:52', eta: 'Reprise estimée 14:30', cause: 'Exemple fictif : obstacle sur la voie' },
      { id: 'e2', status: 'delay', line: 'Lyon Part-Dieu', title: 'Retards en gare', where: 'Départs grandes lignes', since: '12:10', eta: 'Jusqu’à 15 min', cause: 'Exemple fictif : régulation du trafic' },
      { id: 'e3', status: 'works', line: 'TER 31', title: 'Travaux programmés', where: 'Valence – Romans', since: '22:00', eta: 'Jusqu’au 20 déc.', cause: 'Exemple fictif : renouvellement de voie' }
    ]
  };

  var hhmm = function (d) { d = d || new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  var tag = function (t) { return /\d/.test(t) ? '<span class="rr-line">' + t + '</span>' : '<span>' + t + ' ·</span>'; };
  var reduced = function () { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; };


  /* ---------- Widget (compact + étendu) ---------- */
  var scenarios = [
    { status: 'delay', headline: 'Trafic perturbé sur vos favoris', count: 3, alert: 'e1' },
    { status: 'major', headline: 'Ligne interrompue sur votre trajet', count: 2, alert: 'e1' },
    { status: 'ok', headline: 'Trafic normal sur vos favoris', count: 0, alert: null }
  ];
  var nodes = { lyon: [70, 40, 'Lyon Part-Dieu'], vienne: [70, 78, 'Vienne'], valence: [64, 128, 'Valence'], romans: [104, 120, 'Romans'],
    moirans: [140, 92, 'Moirans'], voiron: [150, 70, 'Voiron'], grenoble: [176, 104, 'Grenoble'], chambery: [214, 46, 'Chambéry'] };
  var segs = [
    ['lyon', 'vienne', 'ok'], ['vienne', 'valence', 'ok'], ['valence', 'romans', 'works'], ['romans', 'moirans', 'ok'],
    ['lyon', 'voiron', 'major'], ['voiron', 'moirans', 'major'], ['moirans', 'grenoble', 'ok'], ['grenoble', 'chambery', 'ok'], ['lyon', 'chambery', 'ok']
  ];
  function map() {
    var g = '<svg class="rr-map" viewBox="0 0 260 150" role="img" aria-label="Schéma fictif du réseau, non géographique">';
    g += '<rect width="260" height="150" rx="14" fill="var(--map-land)"/>';
    for (var x = 13; x < 260; x += 13) for (var y = 13; y < 150; y += 13) g += '<circle cx="' + x + '" cy="' + y + '" r=".7" fill="var(--map-rail)" opacity=".5"/>';
    segs.forEach(function (sg) {
      var a = nodes[sg[0]], b = nodes[sg[1]], st = sg[2];
      var col = st === 'ok' ? 'var(--map-rail)' : 'var(--status-' + st + ')';
      g += '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="' + col + '" stroke-width="' + (st === 'ok' ? 2 : 3) + '" stroke-linecap="round"' + (st === 'works' ? ' stroke-dasharray="4 4"' : '') + '/>';
    });
    Object.keys(nodes).forEach(function (k) {
      var n = nodes[k];
      g += '<g class="rr-node" tabindex="0" data-name="' + n[2] + '"><circle cx="' + n[0] + '" cy="' + n[1] + '" r="9" fill="transparent"/><circle cx="' + n[0] + '" cy="' + n[1] + '" r="3.6" fill="var(--surface)" stroke="var(--ink-muted)" stroke-width="1.6"/></g>';
    });
    g += '<circle class="rr-ping" cx="145" cy="81" r="5" fill="none" stroke="var(--status-major)" stroke-width="1.5"/>';
    g += '<circle cx="145" cy="81" r="3.4" fill="var(--status-major)"/>';
    return g + '</svg>';
  }
  function widget(root, opts) {
    opts = opts || {};
    var i = opts.scenario || 0, expanded = !!opts.expanded, tab = 'fav';
    var at = new Date(); at.setSeconds(0);
    root.innerHTML =
      '<div class="rr-widget rr-root" data-expanded="' + expanded + '">' +
      '<div class="rr-widget__head">' + mark(20) + '<span class="rr-widget__brand">RailRadar</span>' +
      '<span class="rr-data rr-data--fictive" title="Toutes les informations de ce widget sont fictives">Démo</span>' +
      '<div class="rr-widget__tools"><button class="rr-iconbtn" data-act="refresh" aria-label="Actualiser">' + icon('refresh') + '</button>' +
      '<button class="rr-iconbtn" data-act="expand" aria-label="Agrandir">' + icon('expand') + '</button></div></div>' +
      '<div class="rr-widget__state"><div><span class="rr-pill" data-role="pill"></span><p class="rr-widget__headline" data-role="headline"></p></div>' +
      '<div class="rr-metric"><span data-role="count"></span><small>incidents</small></div></div>' +
      '<div data-role="alert"></div>' +
      '<div class="rr-more"><div><div class="rr-more__inner">' +
      '<div class="rr-seg" role="group" aria-label="Vue"><span class="rr-thumb"></span><button aria-pressed="true" data-tab="fav">Favoris</button><button aria-pressed="false" data-tab="ev">Événements</button><button aria-pressed="false" data-tab="map">Carte</button></div>' +
      '<div data-role="panel" class="rr-panel"></div></div></div></div>' +
      '<div class="rr-widget__foot"><span class="rr-fresh"><span class="rr-live"></span><span class="rr-time" data-role="time"></span></span><span class="rr-dots" data-role="dots"></span></div></div>';
    var w = root.firstChild, q = function (r) { return w.querySelector('[data-role="' + r + '"]'); };
    function pill(el, st, txt) {
      el.setAttribute('data-status', st);
      el.innerHTML = '<span class="rr-swap">' + icon(st, 14) + (txt || statusLabel[st]) + '</span>';
    }
    function render(first) {
      var sc = scenarios[i];
      pill(q('pill'), sc.status);
      var h = q('headline'); h.innerHTML = '<span class="rr-swap">' + sc.headline + '</span>';
      var c = q('count'), to = sc.count, from = first ? to : +c.textContent || 0;
      if (from === to || reduced()) c.textContent = to; else {
        var t0 = performance.now(); (function step(t) { var k = Math.min(1, (t - t0) / 360); c.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); })(t0);
      }
      var a = q('alert');
      if (sc.alert) {
        var e = demo.events.filter(function (x) { return x.id === sc.alert; })[0];
        var st = sc.status === 'ok' ? 'ok' : (sc.status === 'major' ? 'major' : e.status);
        a.innerHTML = '<a class="rr-alert rr-swap" data-status="' + st + '" tabindex="0"><span class="rr-alert__icon">' + icon(st) + '</span><span><span class="rr-alert__title">' + tag(e.line) + ' ' + e.title + '</span><br><span class="rr-alert__meta">' + e.where + ' · ' + e.eta + '</span></span></a>';
      } else a.innerHTML = '<div class="rr-alert rr-swap" data-status="ok" style="cursor:default"><span class="rr-alert__icon">' + icon('ok') + '</span><span class="rr-alert__meta">Aucun incident sur vos 4 favoris.</span></div>';
      q('time').textContent = 'Màj ' + hhmm(at);
      q('dots').innerHTML = demo.favorites.map(function (f) { var s = sc.status === 'ok' ? 'ok' : f.status; return '<span data-status="' + s + '" title="' + (f.code ? f.code + ' · ' : '') + f.name + '"></span>'; }).join('');
      panel();
    }
    function panel() {
      var p = q('panel'), sc = scenarios[i], html = '';
      if (tab === 'fav') html = demo.favorites.map(function (f) {
        var s = sc.status === 'ok' ? 'ok' : f.status;
        return '<div class="rr-fav rr-swap"><span class="rr-pill rr-pill--dot" data-status="' + s + '"></span><span class="rr-fav__name">' + (f.code ? '<span class="rr-line">' + f.code + '</span> ' : '') + f.name + '</span><span class="rr-fav__note">' + (s === 'ok' ? 'Normal' : f.note) + '</span></div>';
      }).join('');
      if (tab === 'ev') html = demo.events.map(function (e) {
        return '<div class="rr-fav rr-swap" data-status="' + e.status + '"><span class="rr-alert__icon" style="color:var(--c)">' + icon(e.status, 14) + '</span><span class="rr-fav__name">' + e.title + '<br><span class="rr-fav__note">' + e.line + ' · ' + e.where + '</span></span><span class="rr-time">' + e.since + '</span></div>';
      }).join('');
      if (tab === 'map') html = '<div class="rr-swap rr-mapwrap">' + map() + '<div class="rr-maptip rr-time">Schéma fictif · touchez une gare</div></div>';
      p.innerHTML = html;
      if (tab === 'map') Array.prototype.forEach.call(p.querySelectorAll('.rr-node'), function (n) {
        var show = function () { p.querySelector('.rr-maptip').textContent = n.getAttribute('data-name') + ' · exemple fictif'; };
        n.addEventListener('mouseenter', show); n.addEventListener('focus', show); n.addEventListener('click', show);
      });
    }
    function thumb() {
      var b = w.querySelector('.rr-seg [aria-pressed="true"]'), t = w.querySelector('.rr-thumb');
      t.style.left = b.offsetLeft + 'px'; t.style.width = b.offsetWidth + 'px';
    }
    w.addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'refresh') {
        b.classList.remove('rr-spin'); void b.offsetWidth; b.classList.add('rr-spin');
        setTimeout(function () { i = (i + 1) % scenarios.length; at = new Date(); render(false); }, reduced() ? 0 : 420);
      }
      if (b.dataset.act === 'expand') {
        expanded = !expanded; w.setAttribute('data-expanded', expanded);
        b.innerHTML = icon(expanded ? 'collapse' : 'expand'); b.setAttribute('aria-label', expanded ? 'Réduire' : 'Agrandir');
        requestAnimationFrame(thumb);
      }
      if (b.dataset.tab) {
        tab = b.dataset.tab; Array.prototype.forEach.call(w.querySelectorAll('.rr-seg button'), function (x) { x.setAttribute('aria-pressed', x === b); });
        thumb(); panel();
      }
    });
    render(true);
    if (expanded) { var eb = w.querySelector('[data-act="expand"]'); eb.innerHTML = icon('collapse'); eb.setAttribute('aria-label', 'Réduire'); }
    requestAnimationFrame(thumb);
    return { next: function () { w.querySelector('[data-act="refresh"]').click(); } };
  }

  window.RailRadar = { icon: icon, mark: mark, statusLabel: statusLabel, demo: demo, hhmm: hhmm, reducedMotion: reduced, widget: widget, map: map, tag: tag };
})();
