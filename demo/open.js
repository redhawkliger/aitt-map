// Runs inside the page itself, before any other file arrives (vite.config.js writes it into demo/index.html, together
// with OPENING from demo/opening.json). For the usual opening view it
//  - shows a picture of that view in the chosen style, until the live map underneath has drawn the same thing;
//  - asks for the map pieces of that view now, all at once: where they are in the file is known when the site is built.
//    src/kept.js hands them to the map. A position that no longer fits is simply never asked for by the map.
// A link to another place gets the picture this browser kept the last time the map opened at that very view, if it
// has one (src/last-view.js, whose three functions are handed in here as they are). Any other link opens as before.
(function (OPENING, lastViewKey, lastViewFromHash, showLastView) {
  var q = new URLSearchParams(location.search);
  var has = function (k) { return q.has(k); };
  var linked = lastViewFromHash(location.hash);
  if (linked && innerWidth && innerHeight && !['center', 'zoom', 'pitch', 'basemap', 'skin', 'stateShields', 'terrain'].some(has)) {
    linked.width = innerWidth; linked.height = innerHeight; linked.ratio = devicePixelRatio;
    linked.file = new URL(OPENING.files[0].url, location.href).href;
    linked.theme = (q.get('theme') || 'day') + '@' + OPENING.look;
    window.__aittLastView = showLastView({ key: lastViewKey(linked), store: OPENING.lastStore, fixed: true });
  }
  if (location.hash.indexOf('/') > 0 || ['center', 'zoom', 'pitch', 'basemap'].some(has)) return;
  var w = innerWidth, h = innerHeight;
  if (!w || !h) return;

  var pic = OPENING.pictures[q.get('theme') || 'day'];
  if (pic && !['skin', 'layers', 'layer', 'sample', 'stateShields', 'terrain'].some(has)) {
    // The smallest picture that covers the window, twice as fine for a sharp screen.
    var sharp = pic.filter(function (p) { return p.x === (devicePixelRatio > 1 ? 2 : 1) && w <= p.w && h <= p.h; })[0];
    if (sharp) {
      var img = new Image();
      img.alt = ''; img.fetchPriority = 'high'; img.width = sharp.w; img.height = sharp.h;
      // To the same pixel as the map, whose middle is the middle of the window. Above the map, under its buttons.
      var box = document.createElement('div');
      box.id = 'opening'; box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;inset:0;overflow:hidden;z-index:1;pointer-events:none;transition:opacity .15s';
      img.style.cssText = 'position:absolute;max-width:none;left:' + Math.floor((w - sharp.w) / 2) + 'px;top:' + Math.floor((h - sharp.h) / 2) + 'px';
      img.onerror = function () { box.remove(); }; // a browser without AVIF: the map just appears when it is ready
      img.src = sharp.src;
      var gone = false;
      window.__opening = { done: function (now) {
        if (gone) return;
        gone = true;
        if (now) return box.remove();
        box.style.opacity = 0;
        setTimeout(function () { box.remove(); }, 200);
      } };
      // The live map can be moved before it has finished loading; a still picture over it would look frozen.
      var moved = function (e) {
        var on = e.target && e.target.closest && e.target.closest('.maplibregl-canvas-container, .maplibregl-ctrl-group');
        if (on && (e.type !== 'pointermove' || e.buttons)) window.__opening.done(true);
      };
      ['pointermove', 'wheel', 'touchmove', 'dblclick', 'click', 'keydown'].forEach(function (t) { addEventListener(t, moved, { capture: true, passive: true }); });
      // It covers the page only until the map is there; a map that never comes must not hide behind a picture.
      addEventListener('resize', function () { window.__opening.done(true); });
      setTimeout(function () { window.__opening.done(); }, 15000);
      box.appendChild(img);
      document.documentElement.appendChild(box); // the page's body does not exist yet
    }
  }

  // A phone gets the picture only: on its slower line, pieces asked for early held up the map's worker file.
  if (matchMedia('(pointer: coarse)').matches) return;

  // The map's code and the picture come first: on a home line, map pieces asked for alongside them made the map
  // movable 0.3 s later. So each piece waits until the code is in (or until the map asks for it, whichever is first).
  var early = window.__aittEarly = new Map();
  var starts = [];
  var codeIn = false;
  var start = function () { if (!codeIn) { codeIn = true; starts.forEach(function (f) { f(); }); } };
  try {
    new PerformanceObserver(function (list) {
      if (list.getEntries().some(function (e) { return OPENING.code && e.name.indexOf(OPENING.code) > 0; })) start();
    }).observe({ type: 'resource', buffered: true });
  } catch (e) { /* the map asks for them itself */ }
  var any = false; // was anything kept on an earlier visit? (src/kept.js leaves this mark)
  try { any = localStorage.getItem(OPENING.store) === '1'; } catch (e) { /* storage is off */ }
  var kept = any && window.caches ? caches.open(OPENING.store).catch(function () { return null; }) : Promise.resolve(null);
  // The map's worker file, which the map code only asks for once it runs: into the browser's cache meanwhile.
  if (OPENING.worker) starts.push(function () { fetch(OPENING.worker, { priority: 'low' }).catch(function () {}); });
  OPENING.files.forEach(function (f) {
    var url = new URL(f.url, location.href).href;
    var get = function (r) {
      var name = url + '?kept=' + r[0] + '-' + r[1];
      var asked;
      var ask = function () {
        return (asked = asked || fetch(url, { headers: { range: 'bytes=' + r[0] + '-' + (r[0] + r[1] - 1) }, cache: 'no-store', priority: f.later ? 'low' : 'high' })
          .then(function (res) { return res.status === 206 ? { res: res, kept: false } : null; }, function () { return null; }));
      };
      var look = kept.then(function (s) { return s && s.match(name); }).catch(function () {}).then(function (hit) {
        if (hit) asked = Promise.resolve({ res: hit, kept: true });
      });
      starts.push(function () { look.then(ask); });
      early.set(name, function () { return look.then(ask); });
    };
    f.index.forEach(get);
    // The pieces under this window: 512 px each at whole zooms.
    var size = 512 * Math.pow(2, OPENING.zoom - f.z);
    var x0 = Math.floor(f.x - w / 2 / size), x1 = Math.floor(f.x + w / 2 / size);
    var y0 = Math.floor(f.y - h / 2 / size), y1 = Math.floor(f.y + h / 2 / size);
    for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) { var t = f.tiles[x + '/' + y]; if (t) get(t); }
  });
})(OPENING)
