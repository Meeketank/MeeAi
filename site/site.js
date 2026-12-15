// Points the download buttons at the newest release, but only once a release with the installer exists,
// so nobody lands on a GitHub 404. Until then the buttons say the build is on its way.
(function () {
  var c = window.MEEAI, repo = c.RELEASES_REPO
  var direct = 'https://github.com/' + repo + '/releases/latest/download/' + c.FILE
  var btns = ['dl', 'dl2'].map(function (id) { return document.getElementById(id) }).filter(Boolean)
  var info = function (t) { ['dlinfo', 'dlinfo2'].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = t }) }
  // The newest build by number, not GitHub's "latest" flag, which can lag behind.
  fetch('https://api.github.com/repos/' + repo + '/releases?per_page=15', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (!r.ok) throw 'api'; return r.json() })
    .then(function (list) {
      var num = function (r) { var m = /^build-(\d+)$/.exec(r.tag_name); return m ? Number(m[1]) : -1 }
      var withExe = list.filter(function (r) { return !r.draft && (r.assets || []).some(function (a) { return a.name === c.FILE }) })
      var rel = withExe.sort(function (a, b) { return num(b) - num(a) })[0]
      if (!rel) throw 'none'
      var asset = rel.assets.filter(function (a) { return a.name === c.FILE })[0]
      btns.forEach(function (a) { a.href = asset.browser_download_url })
      info(String(rel.name || rel.tag_name) + ', ' + (asset.size / 1048576).toFixed(1) + ' MB. Free.')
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
