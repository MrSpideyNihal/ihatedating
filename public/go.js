// ihatedating.pages.dev -> ihatedating.app. Runs before the page draws. Saved settings
// live per domain, so they ride along in the URL fragment (never sent to any server)
// and are written on the new domain only where nothing is saved there yet.
(function () {
  var KEYS = ['ihd.nick', 'ihd.answers', 'ihd.18', 'ihd.follow', 'ihd.g', 'ihd.w', 'ihd.free'];
  var NEW = 'https://ihatedating.app';
  try {
    if (location.hostname === 'ihatedating.pages.dev') {
      var data = {};
      KEYS.forEach(function (k) { var v = localStorage.getItem(k); if (v !== null) data[k] = v; });
      var carry = Object.keys(data).length ? '#carry=' + encodeURIComponent(JSON.stringify(data)) : '';
      location.replace(NEW + location.pathname + location.search + carry);
      return;
    }
    if (location.hash.indexOf('#carry=') === 0) {
      var got = JSON.parse(decodeURIComponent(location.hash.slice(7)));
      KEYS.forEach(function (k) {
        var v = got[k];
        if (typeof v === 'string' && v.length <= 200 && localStorage.getItem(k) === null) localStorage.setItem(k, v);
      });
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch (e) {}
})();
