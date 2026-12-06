export function mountLandingDOM(lifecycle) {
const addEventListener = lifecycle.onWindow;
  /* =========================================================
     EFEK DOM SAAT SCROLL
     ========================================================= */
  (function(){
    document.getElementById('year').textContent = new Date().getFullYear();
    const nav = document.getElementById('nav'), bar = document.querySelector('.progress span'), cue = document.getElementById('cue');
    const track = document.getElementById('track'), steps = [...track.querySelectorAll('.step')];
    const links = [...document.querySelectorAll('.nav nav a')];
    const io = lifecycle.observer(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold:.18, rootMargin:'0px 0px -6% 0px' });
    document.querySelectorAll('[data-reveal]').forEach(el => io.observe(el));
    function onScroll(){
      const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
      bar.style.setProperty('--p', max > 0 ? (y / max).toFixed(4) : 0);
      nav.classList.toggle('solid', y > 30);
      cue.style.opacity = Math.max(0, 1 - y / 200);
      const r = track.getBoundingClientRect();
      const sp = Math.min(1, Math.max(0, (innerHeight * .75 - r.top) / (r.height + innerHeight * .25)));
      track.style.setProperty('--sp', sp.toFixed(3));
      steps.forEach((s, i) => s.classList.toggle('lit', sp >= (i + .5) / steps.length));
      // tautan menu aktif
      let cur = '';
      links.forEach(a => { const s = document.querySelector(a.getAttribute('href')); if (s && s.getBoundingClientRect().top < innerHeight * .5) cur = a.getAttribute('href'); });
      links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === cur));
    }
    addEventListener('scroll', onScroll, { passive:true }); addEventListener('resize', onScroll); onScroll();
  })();


}
