// Animation ported from the supplied HTML; visual formulas preserved.
export function mountScene(THREE, lifecycle) {
 const addEventListener = lifecycle.onWindow;
 const requestAnimationFrame = lifecycle.frame;

  /* =========================================================
     THREE.JS — panel dasbor holografik yang berubah formasi saat scroll
     ========================================================= */
  (function(){
    const canvas = document.getElementById('scene');
    if (typeof THREE === 'undefined') { document.documentElement.classList.add('no-webgl'); return; }
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:'high-performance' }); }
    catch (e) { document.documentElement.classList.add('no-webgl'); return; }
    const C = { yellow:0xfedb03, purple2:0x6a3cc0, lav:0xcbb8f2 };
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene(); lifecycle.manageScene(scene, renderer); scene.fog = new THREE.Fog(0x0b0a26, 15, 36);
    const camera = new THREE.PerspectiveCamera(40, 1, .1, 120);
    scene.add(new THREE.AmbientLight(0x8a70ff, .55));
    const keyL = new THREE.DirectionalLight(0xffffff, .6); keyL.position.set(4, 8, 6); scene.add(keyL);
    const gold = new THREE.PointLight(C.yellow, 1.3, 16); scene.add(gold);
    const world = new THREE.Group(); scene.add(world);
    const ease = t => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
    const smooth = t => t * t * (3 - 2 * t);
    const lerp = (a, b, t) => a + (b - a) * t;
    const tmp = new THREE.Vector3();

    const grid = new THREE.GridHelper(60, 60, 0x6a3cc0, 0x241452); grid.material.transparent = true; grid.material.opacity = .4; grid.position.y = -3.4; world.add(grid);
    // proyektor (tampil di hero & CTA)
    const proj = new THREE.Group(); world.add(proj);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.65, .2, 48), new THREE.MeshStandardMaterial({ color:0x1d1046, metalness:.6, roughness:.35 })); proj.add(pad);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, .045, 10, 80), new THREE.MeshBasicMaterial({ color:C.yellow, transparent:true, opacity:.55 })); ring.rotation.x = Math.PI / 2; ring.position.y = .12; proj.add(ring);
    const coneMat = new THREE.MeshBasicMaterial({ color:C.purple2, transparent:true, opacity:.07, side:THREE.DoubleSide, depthWrite:false, blending:THREE.AdditiveBlending });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 1.3, 5.6, 48, 1, true), coneMat); cone.position.y = 2.85; proj.add(cone);

    // ---------- panel ----------
    function rr(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x+r,y); g.lineTo(x+w-r,y); g.quadraticCurveTo(x+w,y,x+w,y+r); g.lineTo(x+w,y+h-r); g.quadraticCurveTo(x+w,y+h,x+w-r,y+h); g.lineTo(x+r,y+h); g.quadraticCurveTo(x,y+h,x,y+h-r); g.lineTo(x,y+r); g.quadraticCurveTo(x,y,x+r,y); g.closePath(); }
    const defs = [
      { kind:'line', title:'Tren pesanan' }, { kind:'bars', title:'Laporan cabang' }, { kind:'donut', title:'Katalog' },
      { kind:'map', title:'Peta cabang' }, { kind:'rows', title:'Invoice' }, { kind:'area', title:'Ringkasan' }
    ];
    const mapDots = []; for (let i = 0; i < 80; i++) mapDots.push([Math.random(), Math.random()]);
    const panels = defs.map((d, k) => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 400;
      const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4;
      const mat = new THREE.MeshBasicMaterial({ map:tex, transparent:true, opacity:.94, side:THREE.DoubleSide, depthWrite:false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.06), mat); world.add(mesh);
      return { ...d, k, g:c.getContext('2d'), tex, mat, mesh, seed:k * 1.37, hover:0, spin:0, spinT:0, focus:0 };
    });
    function draw(p, t){
      const g = p.g, W = 640, H = 400;
      g.setTransform(1.25, 0, 0, 1.25, 0, 0);
      const w0 = 512, h0 = 320;
      g.clearRect(0, 0, w0, h0);
      rr(g, 4, 4, w0 - 8, h0 - 8, 22); g.fillStyle = 'rgba(36,18,86,.7)'; g.fill();
      g.lineWidth = 3; g.strokeStyle = (p.hover > .3 || p.focus > .5) ? 'rgba(254,219,3,.95)' : 'rgba(203,184,242,.5)'; g.stroke();
      g.fillStyle = '#fedb03'; g.beginPath(); g.arc(34, 38, 7, 0, 7); g.fill();
      g.fillStyle = '#efe9ff'; g.font = '600 23px "Plus Jakarta Sans Variable", system-ui, sans-serif'; g.fillText(p.title, 52, 46);
      g.fillStyle = 'rgba(203,184,242,.35)'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(w0 - 74 + i * 20, 38, 5, 0, 7); g.fill(); }
      const x0 = 30, y0 = 78, w = w0 - 60, h = h0 - 108;
      if (p.kind === 'line' || p.kind === 'area') {
        g.strokeStyle = 'rgba(203,184,242,.14)'; g.lineWidth = 1;
        for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(x0, y0 + h * i / 4); g.lineTo(x0 + w, y0 + h * i / 4); g.stroke(); }
        g.beginPath(); let lx = 0, ly = 0;
        for (let i = 0; i <= 44; i++) { const x = x0 + w * i / 44;
          const v = .5 + .26 * Math.sin(i * .42 + t * 1.5 + p.seed) + .12 * Math.sin(i * 1.3 - t * 2.2) + (p.kind === 'area' ? i / 44 * .15 - .08 : 0);
          const y = y0 + h * (1 - v); i ? g.lineTo(x, y) : g.moveTo(x, y); lx = x; ly = y; }
        if (p.kind === 'area') { g.lineTo(x0 + w, y0 + h); g.lineTo(x0, y0 + h); g.closePath();
          const grd = g.createLinearGradient(0, y0, 0, y0 + h); grd.addColorStop(0, 'rgba(254,219,3,.55)'); grd.addColorStop(1, 'rgba(254,219,3,0)'); g.fillStyle = grd; g.fill(); }
        else { g.strokeStyle = '#fedb03'; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(lx, ly, 7, 0, 7); g.fill(); }
      } else if (p.kind === 'bars') {
        const n = 9, bw = w / n * .62;
        for (let i = 0; i < n; i++) { const v = .25 + .65 * Math.abs(Math.sin(i * 1.7 + t * 1.1 + p.seed)); const x = x0 + i * w / n + (w / n - bw) / 2;
          g.fillStyle = i === n - 1 ? '#fedb03' : (i % 2 ? '#8f6bd9' : '#cbb8f2'); rr(g, x, y0 + h * (1 - v), bw, h * v, 6); g.fill(); }
      } else if (p.kind === 'donut') {
        const segs = [.34, .26, .22, .18], cols = ['#fedb03', '#6a3cc0', '#cbb8f2', '#8f6bd9']; let a = t * .6; const cx = x0 + 95, cy = y0 + h / 2;
        g.lineWidth = 30; segs.forEach((s, i) => { g.strokeStyle = cols[i]; g.beginPath(); g.arc(cx, cy, 74, a, a + s * Math.PI * 2 - .05); g.stroke(); a += s * Math.PI * 2; });
        cols.forEach((c, i) => { g.fillStyle = c; rr(g, x0 + 220, y0 + 22 + i * 44, 24, 24, 6); g.fill(); g.fillStyle = 'rgba(239,233,255,.35)'; rr(g, x0 + 258, y0 + 28 + i * 44, 150 - i * 22, 12, 6); g.fill(); });
      } else if (p.kind === 'map') {
        g.fillStyle = 'rgba(203,184,242,.35)'; mapDots.forEach(d => { g.beginPath(); g.arc(x0 + d[0] * w, y0 + d[1] * h, 2.6, 0, 7); g.fill(); });
        const hub = [x0 + w * .3, y0 + h * .62];
        [[.08,.2],[.55,.35],[.72,.7],[.9,.45],[.45,.85],[.2,.9]].forEach((d, i) => { const x = x0 + d[0] * w, y = y0 + d[1] * h;
          g.strokeStyle = 'rgba(254,219,3,.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(hub[0], hub[1]); g.quadraticCurveTo((hub[0] + x) / 2, Math.min(hub[1], y) - 40, x, y); g.stroke();
          const f = (t * .8 + i * .17) % 1; g.strokeStyle = `rgba(254,219,3,${1 - f})`; g.beginPath(); g.arc(x, y, 6 + f * 16, 0, 7); g.stroke();
          g.fillStyle = '#fedb03'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); });
        g.fillStyle = '#fff'; g.beginPath(); g.arc(hub[0], hub[1], 8, 0, 7); g.fill();
      } else if (p.kind === 'rows') {
        const hi = Math.floor(t * 1.1) % 5;
        for (let i = 0; i < 5; i++) { const y = y0 + 4 + i * 40;
          g.fillStyle = i === hi ? 'rgba(254,219,3,.22)' : 'rgba(239,233,255,.06)'; rr(g, x0, y, w, 32, 8); g.fill();
          g.fillStyle = 'rgba(239,233,255,.45)'; rr(g, x0 + 14, y + 11, 150 - (i % 3) * 25, 10, 5); g.fill();
          g.fillStyle = 'rgba(239,233,255,.25)'; rr(g, x0 + 230, y + 11, 90, 10, 5); g.fill();
          g.fillStyle = i <= hi ? '#fedb03' : 'rgba(203,184,242,.4)'; g.beginPath(); g.arc(x0 + w - 22, y + 16, 9, 0, 7); g.fill(); }
      }
      p.tex.needsUpdate = true;
    }

    // partikel
    const P = 340, pp = new Float32Array(P * 3), pv = new Float32Array(P), pc = new Float32Array(P * 3);
    const cy = new THREE.Color(C.yellow), cl = new THREE.Color(C.lav);
    for (let i = 0; i < P; i++) { pp[i*3] = (Math.random() - .5) * 32; pp[i*3+1] = -3.4 + Math.random() * 12; pp[i*3+2] = (Math.random() - .5) * 16 - 3; pv[i] = .2 + Math.random() * .5;
      const c = Math.random() < .5 ? cy : cl; pc[i*3] = c.r; pc[i*3+1] = c.g; pc[i*3+2] = c.b; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    scene.add(new THREE.Points(pg, new THREE.PointsMaterial({ size:.06, vertexColors:true, transparent:true, opacity:.7, depthWrite:false })));

    // ---------- ukuran & section ----------
    let wide = true, X = 4.6, XF = 4.4;
    const sections = [...document.querySelectorAll('[data-scene]')]; let centers = [];
    function measure(){ centers = sections.map(s => { const r = s.getBoundingClientRect(); return r.top + scrollY + r.height / 2; }); }
    function resize(){
      const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
      camera.aspect = w / h; wide = w > 980; camera.fov = wide ? 40 : 54; camera.updateProjectionMatrix();
      X = wide ? Math.min(5.8, 3.45 * camera.aspect) : 0; XF = wide ? Math.min(4.7, 2.8 * camera.aspect) : 0; measure();
    }
    addEventListener('resize', resize); addEventListener('load', measure); resize();
    document.fonts?.ready.then(() => { if (canvas.isConnected) measure(); });
    function progress(){
      const y = scrollY + innerHeight / 2;
      if (!centers.length || y <= centers[0]) return 0;
      for (let i = 0; i < centers.length - 1; i++) if (y < centers[i + 1]) return i + (y - centers[i]) / (centers[i + 1] - centers[i]);
      return centers.length - 1;
    }

    // formasi panel per section
    const FOCUS = { 1:[3], 2:[2], 3:[0, 4], 4:[1, 5] };
    const SIDE = { 1:-1, 2:1, 3:-1, 4:1 };
    function state(i, p, t, o){
      const k = p.k;
      if (i === 0 && wide) { // hero desktop: grid 2 kolom × 3 baris di kanan judul
        const col = k % 2, row = Math.floor(k / 2);
        o.x = X + (col - .5) * 2.1; o.y = .35 + (1 - row) * 1.32; o.z = row === 1 ? .25 : 0;
        o.ry = (col - .5) * -.36; o.s = .6; o.f = 0; return o;
      }
      if (i === 0 || i === 6) {
        const col = k % 3, row = Math.floor(k / 3), a = (col - 1) * .42, R = 8, CZ = 7;
        const sc = wide ? .7 : .5;
        const cx = i === 0 ? X : 0, cyy = wide ? (i === 0 ? .3 : 1.9) : (i === 0 ? 4.1 : 3.2);
        o.x = cx + Math.sin(a) * R * sc; o.y = cyy + ((.5 - row) * 2.4 + .55) * sc; o.z = (CZ - Math.cos(a) * R) * sc; o.ry = -a; o.s = sc; o.f = 0;
        return o;
      }
      if (i === 5) {
        const a = k / 6 * Math.PI * 2 + t * .22;
        const rad = wide ? 7 : 4.5;
        o.x = Math.sin(a) * rad; o.y = wide ? -1.2 : 3.6; o.z = Math.cos(a) * rad - 8; o.ry = a; o.s = wide ? .85 : .6; o.f = 0;
        return o;
      }
      const F = FOCUS[i], side = SIDE[i], idx = F.indexOf(k);
      if (idx >= 0) {
        const n = F.length;
        if (wide) {
          o.x = side * XF; o.y = n === 1 ? .1 : (idx === 0 ? 1.4 : -1.4); o.z = n === 1 ? .8 : .5;
          o.s = n === 1 ? 1.5 : 1.2; o.ry = -side * .18;
        } else {
          o.x = n === 1 ? 0 : (idx === 0 ? -1.15 : 1.15); o.y = n === 1 ? 3.7 : (idx === 0 ? 4.3 : 3.1); o.z = n === 1 ? 1 : (idx === 0 ? .4 : .8);
          o.s = n === 1 ? .95 : .68; o.ry = n === 1 ? 0 : (idx === 0 ? .2 : -.2);
        }
        o.f = 1; return o;
      }
      const others = [0,1,2,3,4,5].filter(j => !F.includes(j)), j = others.indexOf(k), m = others.length;
      o.x = (j - (m - 1) / 2) * 4.2 - side * 2; o.y = 3.8 + (j % 2) * .5; o.z = -12; o.ry = 0; o.s = 1; o.f = 0;
      return o;
    }
    const SA = {}, SB = {};

    // ---------- input ----------
    const ptr = { x:0, y:0, sx:0, sy:0, active:false };
    addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; ptr.active = true; }, { passive:true });
    lifecycle.onDocument('pointerleave', () => ptr.active = false);
    let lastScroll = scrollY, vel = 0, prog = progress(), lastT = 0, running = true, frameN = 0;
    const clock = new THREE.Clock(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), look = new THREE.Vector3();

    function frame(){
      const t = reduceMotion ? 20 : clock.getElapsedTime(), m = reduceMotion ? 0 : 1;
      const dt = Math.min(Math.max(t - lastT, .001), .05); lastT = t;
      const k = 1 - Math.pow(.0006, dt), tx = ptr.active ? ptr.x : 0, ty = ptr.active ? ptr.y : 0;
      ptr.sx += (tx - ptr.sx) * k; ptr.sy += (ty - ptr.sy) * k;
      const sy = scrollY, raw = (sy - lastScroll) / dt; lastScroll = sy;
      vel += (raw - vel) * Math.min(1, dt * 6);
      const tilt = Math.max(-.4, Math.min(.4, vel / 2600)) * m;
      prog += (progress() - prog) * (reduceMotion ? 1 : Math.min(1, dt * 5));
      const i0 = Math.floor(prog), i1 = Math.min(6, i0 + 1), f = smooth(prog - i0);

      camera.position.set(ptr.sx * 1.4, .6 - ptr.sy * 1.0, 14); camera.lookAt(look.set(0, .3, 0));
      world.rotation.set(ptr.sy * .08, ptr.sx * .14, 0);
      scene.updateMatrixWorld();

      const redraw = (frameN++ % 2) === 0;
      panels.forEach((p, n) => {
        state(i0, p, t, SA); state(i1, p, t, SB);
        const fp = ptr.active ? Math.max(0, 1 - (() => { p.mesh.getWorldPosition(tmp); tmp.project(camera); return Math.hypot((tmp.x - ptr.x) * camera.aspect, tmp.y + ptr.y); })() / (.12 + .1 * lerp(SA.s, SB.s, f))) : 0;
        p.hover += (fp - p.hover) * Math.min(1, dt * 10);
        p.focus = lerp(SA.f, SB.f, f);
        const intro = ease((t - .2 - n * .1) / .9);
        p.mesh.position.set(lerp(SA.x, SB.x, f), lerp(SA.y, SB.y, f) + Math.sin(t * 1.1 + p.seed) * .1 * m, lerp(SA.z, SB.z, f) + p.hover * 1 - (1 - intro) * 3);
        p.mesh.rotation.set(tilt + Math.sin(t * .7 + p.seed) * .04 * m + p.focus * ptr.sy * .12, lerp(SA.ry, SB.ry, f) + p.focus * ptr.sx * .25 + vel * .00025 * m, 0);
        p.mesh.scale.setScalar(Math.max(.001, lerp(SA.s, SB.s, f) * intro * (1 + p.hover * .07)));
        p.mat.opacity = .92 * intro + p.hover * .08;
        if (redraw || p.focus > .5 || p.hover > .05) draw(p, t * m);
      });

      // proyektor hanya di hero & CTA
      const w0 = Math.max(0, 1 - Math.abs(prog)), w6 = Math.max(0, 1 - Math.abs(prog - 6)), wp = Math.max(w0, w6);
      proj.position.set(w0 >= w6 ? X : 0, -3.3, -1.1);
      proj.scale.setScalar(wide ? Math.max(.001, wp * .8) : .001);
      coneMat.opacity = .07 * wp;
      for (let i = 0; i < P; i++) { pp[i*3+1] += pv[i] * dt * m * (1 + Math.min(4, Math.abs(vel) / 500)); if (pp[i*3+1] > 9) pp[i*3+1] = -3.4; }
      pg.attributes.position.needsUpdate = true;
      grid.position.z = (sy * .004) % 1;

      ndc.set(ptr.sx, -ptr.sy); ray.setFromCamera(ndc, camera);
      gold.position.copy(ray.ray.at(9, tmp)); gold.intensity = ptr.active ? 1.3 : .5;
      renderer.render(scene, camera);
    }
    function loop(){ if (!running) return; frame(); requestAnimationFrame(loop); }
    lifecycle.onDocument('visibilitychange', () => { if (document.hidden) running = false; else if (!running) { running = true; lastT = clock.getElapsedTime(); requestAnimationFrame(loop); } });
    requestAnimationFrame(() => { canvas.classList.add('ready'); loop(); });
  })();
  
}
