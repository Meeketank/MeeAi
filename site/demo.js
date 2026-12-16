// The hero illustration: a sentence is spoken and the companion carries it out on a pretend mail window.
(function () {
  var desk = document.getElementById('demo')
  if (!desk) return
  var buddy = document.getElementById('buddy'), said = document.getElementById('said'), status = document.getElementById('status')
  var el = function (t) { return desk.querySelector('[data-t="' + t + '"]') }
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms) }) }
  var type = function (node, text) {
    return text.split('').reduce(function (p, c) { return p.then(function () { node.textContent += c; return wait(28) }) }, Promise.resolve())
  }
  function fly(t, label) {
    var a = el(t).getBoundingClientRect(), d = desk.getBoundingClientRect()
    status.textContent = label
    buddy.className = 'buddy working'
    buddy.style.transform = 'translate(' + (a.left - d.left + Math.min(a.width, 90) - 8) + 'px,' + (a.top - d.top + a.height - 6) + 'px)'
    return wait(650).then(function () { el(t).classList.add('hit'); return wait(350) }).then(function () { el(t).classList.remove('hit') })
  }
  function show() {
    said.textContent = 'mail my manager that I need leave on Friday'
    el('to').textContent = 'To: Manager'
    el('body').textContent = 'Hello, I would like to take leave on Friday. Thank you.'
  }
  if (still) return show()
  function play() {
    said.textContent = ''; el('to').textContent = ''; el('body').textContent = ''
    buddy.className = 'buddy listening'; buddy.style.transform = ''; status.textContent = 'Listening'
    type(said, 'mail my manager that I need leave on Friday')
      .then(function () { return fly('new', 'Opening a new mail') })
      .then(function () { return fly('to', 'Filling in the address') })
      .then(function () { return type(el('to'), 'To: Manager') })
      .then(function () { return fly('body', 'Writing') })
      .then(function () { return type(el('body'), 'Hello, I would like to take leave on Friday. Thank you.') })
      .then(function () { return fly('send', 'Ready. You press Send.') })
      .then(function () { buddy.className = 'buddy asking'; return wait(3200) })
      .then(play)
  }
  play()
})()
// Sections ease in as they are scrolled to.
;(function () {
  if (!('IntersectionObserver' in window)) return
  var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }) })
  document.querySelectorAll('.reveal').forEach(function (n) { n.classList.add('wait'); io.observe(n) })
})()
