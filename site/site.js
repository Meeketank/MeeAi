// Points the download buttons at the newest release, but only once a release with the installer exists,
// so nobody lands on a GitHub 404. Until then the buttons say the build is on its way.
(function () {
  var c = window.MEEAI, repo = c.RELEASES_REPO
  var direct = 'https://github.com/' + repo + '/releases/latest/download/' + c.FILE
  var btns = ['dl', 'dl2'].map(function (id) { return document.getElementById(id) }).filter(Boolean)
  var info = function (t) { ['dlinfo', 'dlinfo2'].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = t }) }
  fetch('https://api.github.com/repos/' + repo + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (r.status === 404) throw 'none'; if (!r.ok) throw 'api'; return r.json() })
    .then(function (rel) {
      var asset = (rel.assets || []).filter(function (a) { return a.name === c.FILE })[0]
      if (!asset) throw 'none'
      btns.forEach(function (a) { a.href = asset.browser_download_url })
      info(String(rel.name || rel.tag_name) + ', ' + (asset.size / 1048576).toFixed(0) + ' MB. Free.')
    })
    .catch(function (why) {
      if (why === 'none') {
        btns.forEach(function (a) { a.removeAttribute('href'); a.classList.add('disabled'); a.textContent = 'Windows build on its way' })
        info('The installer is being built. Check back in about 20 minutes.')
      } else {
        // GitHub API unreachable or rate limited: the direct link still works when a release exists.
        btns.forEach(function (a) { a.href = direct })
      }
    })
})()
