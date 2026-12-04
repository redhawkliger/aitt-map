// A map cut in pieces starts with its list of pieces (?basemap=….json, ?terrain=1). This asks for the lists while
// the map code is still downloading, so the first view does not wait an extra round trip for each. It is a file of
// its own because the page's security policy does not run scripts written into the page.
(function () {
  var q = new URLSearchParams(location.search);
  var lists = [q.get('basemap'), q.has('terrain') ? (q.get('terrain') === '1' ? '/data/us/terrain/pieces.json' : q.get('terrain')) : null];
  lists.forEach(function (u) {
    if (!u || !/\.json$/.test(u)) return;
    var l = document.createElement('link');
    l.rel = 'preload'; l.as = 'fetch'; l.crossOrigin = 'anonymous'; l.href = u;
    document.head.appendChild(l);
  });
})();
