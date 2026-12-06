export function mountLandingDOM(lifecycle) {
 const addEventListener = lifecycle.onWindow;

  /* =========================================================
     EFEK DOM SAAT SCROLL
     ========================================================= */
  (function(){
    document.getElementById('year').textContent = new Date().getFullYear();
    const nav = document.getElementById('nav');
    const bar = document.querySelector('.progress span');
    const cue = document.getElementById('cue');
    const track = document.getElementById('track');
    const steps = [...track.querySelectorAll('.step')];

    const io = lifecycle.observer(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold:0.18, rootMargin:'0px 0px -6% 0px' });
    document.querySelectorAll('[data-reveal]').forEach(el => io.observe(el));

    function onScroll(){
      const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
      bar.style.setProperty('--p', max > 0 ? (y / max).toFixed(4) : 0);
      nav.classList.toggle('solid', y > 30);
      cue.style.opacity = Math.max(0, 1 - y / 200);
      // garis langkah terisi mengikuti scroll
      const r = track.getBoundingClientRect();
      const sp = Math.min(1, Math.max(0, (innerHeight * 0.75 - r.top) / (r.height + innerHeight * 0.25)));
      track.style.setProperty('--sp', sp.toFixed(3));
      steps.forEach((s, i) => s.classList.toggle('lit', sp >= (i + 0.5) / steps.length));
    }
    addEventListener('scroll', onScroll, { passive:true });
    addEventListener('resize', onScroll);
    onScroll();
  })();

  /* =========================================================
     Helper tekstur (kardus Grahita & kartu invoice)
     ========================================================= */

}
