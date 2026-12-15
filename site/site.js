// Points the download buttons at the newest release and shows its version and size when GitHub answers.
// If the lookup fails (offline, private repository, rate limit) the buttons still link to the latest release.
(function () {
  var c = window.MEEAI, repo = c.RELEASES_REPO
  var direct = 'https://github.com/' + repo + '/releases/latest/download/' + c.FILE
  var page = 'https://github.com/' + repo + '/releases/latest'
  ;['dl', 'dl2'].forEach(function (id) { var a = document.getElementById(id); if (a) a.href = direct })
  fetch('https://api.github.com/repos/' + repo + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (!r.ok) throw 0; return r.json() })
    .then(function (rel) {
      var asset = (rel.assets || []).filter(function (a) { return a.name === c.FILE })[0]
      var text = 'Version ' + String(rel.tag_name).replace(/^v/, '') + (asset ? ', ' + (asset.size / 1048576).toFixed(0) + ' MB' : '')
      ;['dlinfo', 'dlinfo2'].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = text + '. Free.' })
    })
    .catch(function () {
      var e = document.getElementById('dlinfo2')
      if (e) e.innerHTML = 'If the download does not start, open the <a href="' + page + '">releases page</a>.'
    })
})()
