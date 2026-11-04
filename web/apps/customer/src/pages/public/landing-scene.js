// Animation ported from the supplied HTML; visual formulas preserved.
export function mountScene(THREE, lifecycle) {
 const addEventListener = lifecycle.onWindow;
 const requestAnimationFrame = lifecycle.frame;
  function makeBoxTex(){
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'); const tex = new THREE.CanvasTexture(c);
    function paint(img){
      g.fillStyle = '#fedb03'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = 'rgba(0,0,0,.05)'; for (let i = 0; i < 256; i += 8) g.fillRect(0, i, 256, 2);
      g.fillStyle = '#4d2980'; g.fillRect(108, 0, 40, 256);
      g.strokeStyle = 'rgba(77,41,128,.35)'; g.lineWidth = 6; g.strokeRect(3, 3, 250, 250);
      if (img) { const w = 120, h = w * img.height / img.width; g.fillStyle = '#fedb03'; g.fillRect(68, 128 - h/2 - 8, 120, h + 16); g.drawImage(img, 68, 128 - h/2, w, h); }
      tex.needsUpdate = true;
    }
    paint(null); const im = new Image(); lifecycle.onCleanup(() => { im.onload = null; }); im.onload = () => paint(im); im.src = '/branch-design/mark-grahita.png';
    return tex;
  }
  function makeInvoiceTex(accent){
    const c = document.createElement('canvas'); c.width = 256; c.height = 340; const g = c.getContext('2d'); const r = 22;
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(r,0); g.lineTo(256-r,0); g.quadraticCurveTo(256,0,256,r); g.lineTo(256,340-r); g.quadraticCurveTo(256,340,256-r,340);
    g.lineTo(r,340); g.quadraticCurveTo(0,340,0,340-r); g.lineTo(0,r); g.quadraticCurveTo(0,0,r,0); g.fill();
    g.fillStyle = accent; g.fillRect(0, 0, 256, 64);
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(24, 24, 96, 14);
    g.fillStyle = '#ece6f7'; [96,124,152,180].forEach((y,i) => { g.fillRect(24, y, i % 2 ? 140 : 190, 12); g.fillRect(200, y, 32, 12); });
    g.fillStyle = '#d8cdf0'; g.fillRect(24, 222, 208, 2);
    g.fillStyle = '#4d2980'; g.fillRect(24, 244, 110, 18);
    g.fillStyle = '#fedb03'; g.beginPath(); g.arc(206, 286, 26, 0, Math.PI*2); g.fill();
    g.strokeStyle = '#4d2980'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(194, 287); g.lineTo(203, 296); g.lineTo(219, 277); g.stroke();
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  /* =========================================================
     THREE.JS — Keranjang Belanja yang berubah formasi saat scroll
     ========================================================= */
  (function(){
    const canvas = document.getElementById('scene');
    if (typeof THREE === 'undefined') { document.documentElement.classList.add('no-webgl'); return; }
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:'high-performance' }); }
    catch (e) { document.documentElement.classList.add('no-webgl'); return; }
    const C = { yellow:0xfedb03, purple:0x4d2980, purple2:0x6a3cc0, lav:0xcbb8f2 };
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene(); lifecycle.manageScene(scene, renderer); scene.fog = new THREE.Fog(0xf5f1ff, 20, 42);
    const camera = new THREE.PerspectiveCamera(40, 1, .1, 120);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xdcd0fa, .9));
    const sun = new THREE.DirectionalLight(0xffffff, .75); sun.position.set(-5, 10, 9); scene.add(sun);
    const ease = t => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
    const smooth = t => t * t * (3 - 2 * t);
    const lerp = (a, b, t) => a + (b - a) * t;
    const std = (c, r = .5, m = 0) => new THREE.MeshStandardMaterial({ color:c, roughness:r, metalness:m });
    function radialTex(rgb, a0){ const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
      const grd = g.createRadialGradient(128,128,6,128,128,128); grd.addColorStop(0,`rgba(${rgb},${a0})`); grd.addColorStop(.5,`rgba(${rgb},${a0*.35})`); grd.addColorStop(1,`rgba(${rgb},0)`);
      g.fillStyle = grd; g.fillRect(0,0,256,256); return new THREE.CanvasTexture(c); }
    const boxTex = makeBoxTex(), invTex = [makeInvoiceTex('#4d2980'), makeInvoiceTex('#6a3cc0')];
    const world = new THREE.Group(); scene.add(world);

    // ---------- keranjang ----------
    const cart = new THREE.Group(); world.add(cart);
    const body = new THREE.Group(); cart.add(body);
    const bGeo = new THREE.CylinderGeometry(1.75, 1.25, 1.45, 4, 1, true); bGeo.rotateY(Math.PI / 4);
    const basket = new THREE.Mesh(bGeo, new THREE.MeshStandardMaterial({ color:0xd9ccff, roughness:.4, transparent:true, opacity:.4, side:THREE.DoubleSide, depthWrite:false })); basket.position.y = 1.55; body.add(basket);
    const wireMat = new THREE.LineBasicMaterial({ color:C.purple });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(1.75, 1.25, 1.45, 4, 1, false).rotateY(Math.PI / 4)), wireMat); edges.position.y = 1.55; body.add(edges);
    for (let h = 1; h <= 3; h++) { const y = -.725 + h * 1.45 / 4, r = (1.25 + .5 * h / 4) / Math.SQRT2;
      const sq = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[1,1],[1,-1],[-1,-1],[-1,1]].map(([a,b]) => new THREE.Vector3(a * r, y, b * r))), wireMat); sq.position.y = 1.55; body.add(sq); }
    const corners = [[-1,-1,1,-1],[1,-1,1,1],[1,1,-1,1],[-1,1,-1,-1]], top = 1.75 / Math.SQRT2, bot = 1.25 / Math.SQRT2;
    corners.forEach(([x1,z1,x2,z2]) => { for (let k = 1; k < 5; k++) { const f = k / 5, xa = x1 + (x2 - x1) * f, za = z1 + (z2 - z1) * f;
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(xa * bot, -.725, za * bot), new THREE.Vector3(xa * top, .725, za * top)]), wireMat); ln.position.y = 1.55; body.add(ln); } });
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(1.8, .08, 1.8), std(C.purple)); bottom.position.y = .85; body.add(bottom);
    const rimTop = new THREE.Mesh(new THREE.TorusGeometry(1.75, .05, 8, 4), std(C.yellow, .35, .4)); rimTop.rotation.set(Math.PI / 2, 0, Math.PI / 4); rimTop.position.y = 2.28; body.add(rimTop);
    const frameM = std(C.purple, .45, .3);
    [[-.85,.7],[.85,.7],[-.85,-.7],[.85,-.7]].forEach(([x,z]) => { const leg = new THREE.Mesh(new THREE.BoxGeometry(.07,.62,.07), frameM); leg.position.set(x,.53,z); body.add(leg); });
    const wheels = [];
    [[-.85,.7],[.85,.7],[-.85,-.7],[.85,-.7]].forEach(([x,z]) => { const w = new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.14,20), std(0x2a1a4a,.6)); w.rotation.x = Math.PI/2; w.position.set(x,.22,z); cart.add(w); wheels.push(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,.16,12), std(C.yellow,.4)); hub.rotation.x = Math.PI/2; hub.position.copy(w.position); cart.add(hub); });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(.9,.07,.07), frameM); bar.position.set(-1.65,2.35,0); bar.rotation.z = -.35; body.add(bar);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,1.9,16), std(C.yellow,.35,.3)); handle.rotation.x = Math.PI/2; handle.position.set(-2.05,2.5,0); body.add(handle);
    const cartShadow = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32), new THREE.MeshBasicMaterial({ map:radialTex('77,41,128',.45), transparent:true, depthWrite:false })); cartShadow.rotation.x = -Math.PI/2; cartShadow.position.y = .01; cart.add(cartShadow);

    // ---------- barang ----------
    const boxGeo = new THREE.BoxGeometry(.62,.62,.62), coinGeo = new THREE.CylinderGeometry(.34,.34,.09,28), cardGeo = new THREE.PlaneGeometry(.62,.82);
    const coinMats = [std(C.purple2,.4,.2), new THREE.MeshStandardMaterial({ color:C.yellow, roughness:.35, metalness:.25, emissive:0x5a4a00, emissiveIntensity:.25 })]; coinMats.push(coinMats[1]);
    const items = [];
    for (let i = 0; i < 18; i++) {
      const type = i % 3, j = Math.floor(i / 3);
      const mesh = type === 0 ? new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ map:boxTex, roughness:.6 }))
                : type === 1 ? new THREE.Mesh(coinGeo, coinMats)
                : new THREE.Mesh(cardGeo, new THREE.MeshBasicMaterial({ map:invTex[j % 2], side:THREE.DoubleSide, transparent:true }));
      world.add(mesh);
      items.push({ mesh, type, j, n:i, state:'fall', x:0, y:0, z:0, vx:0, vy:0, rx:0, ry:0, rz:0, sx:0, sy:0, sz:0, slot:-1, timer:0, s:1, seed:[Math.random(), Math.random(), Math.random()], push:0 });
    }
    let wide = true, X = 4.5, XF = 4.4, W = 8.5, GROUND = -4.3, rainC = 0, rainS = 4;
    function spawn(it, x, y){ it.state = 'fall'; it.x = x ?? rainC + (Math.random() * 2 - 1) * rainS; it.y = y ?? (6 + Math.random() * 5); it.z = (Math.random() - .5) * 1.2;
      it.vx = 0; it.vy = -Math.random() * 1.5; it.sx = (Math.random() - .5) * 3; it.sy = (Math.random() - .5) * 3; it.sz = (Math.random() - .5) * 3; it.s = 1; it.slot = -1; }
    items.forEach((it, i) => { spawn(it); it.y = 3 + i * .8; });
    const slots = []; for (let l = 0; l < 3; l++) for (let r = 0; r < 3; r++) slots.push(new THREE.Vector3((r - 1) * .55 + (l % 2) * .12, 1.05 + l * .42, ((r * 2 + l) % 3 - 1) * .4));
    let caught = 0, cartX = 0, cartV = 0, bounce = 0, overflowAt = 0;
    function releaseAll(up){ items.forEach(it => { if (it.state === 'caught') { const sl = slots[it.slot]; it.state = 'fall'; it.x = cart.position.x + sl.x; it.y = cart.position.y + sl.y; it.vy = up ? 5 + Math.random() * 3 : 0; it.vx = up ? (Math.random() - .5) * 6 : 0; it.slot = -1; } }); caught = 0; }

    // ---------- ukuran & section ----------
    const sections = [...document.querySelectorAll('[data-scene]')]; let centers = [];
    function measure(){ centers = sections.map(s => { const r = s.getBoundingClientRect(); return r.top + scrollY + r.height / 2; }); }
    function resize(){
      const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
      camera.aspect = w / h; wide = w > 980; camera.fov = wide ? 40 : 56; camera.updateProjectionMatrix();
      X = wide ? Math.min(6, 3.55 * camera.aspect) : 0; XF = wide ? Math.min(4.6, 2.75 * camera.aspect) : 0;
      W = wide ? 2.9 * camera.aspect + 1 : 3.2; GROUND = wide ? -4.3 : -4.6; measure();
    }
    addEventListener('resize', resize); addEventListener('load', measure); resize(); document.fonts?.ready.then(() => { if (canvas.isConnected) measure(); });
    function progress(){ const y = scrollY + innerHeight / 2; if (!centers.length || y <= centers[0]) return 0;
      for (let i = 0; i < centers.length - 1; i++) if (y < centers[i + 1]) return i + (y - centers[i]) / (centers[i + 1] - centers[i]); return centers.length - 1; }
    const isRain = i => i === 0 || i === 5;

    // formasi per section (null = mode hujan/fisika)
    function form(i, it, t, sy, o){
      const k = it.type, j = it.j, n = it.n;
      if (i === 1) { // rak katalog di kiri
        const G = { x: wide ? -XF : 0, y: wide ? .9 : 4.1 };
        if (k === 0) { const col = j % 3, row = Math.floor(j / 3); o.set(G.x + (col - 1) * 1.15, G.y + (.5 - row) * 1.15 + Math.sin(t * 1.4 + j) * .05, 0, .2, .55 + Math.sin(t * .8 + j) * .06, 0, wide ? 1.45 : 1); }
        else if (k === 1) { const a = j / 6 * Math.PI * 2 + t * .45; o.set(G.x + Math.cos(a) * (wide ? 2.6 : 1.9), G.y + Math.sin(a) * (wide ? 2.2 : 1.6), .7, Math.PI / 2, 0, t * 1.5, wide ? 1.2 : .9); }
        else o.set(G.x, G.y, -1, 0, 0, 0, .001);
        return o;
      }
      if (i === 2) { // invoice berjajar seperti kipas di kanan
        const R = { x: wide ? XF : 0, y: wide ? .8 : 4.2 };
        if (k === 2) { const q = j - 2.5; o.set(R.x + q * (wide ? .78 : .55), R.y - Math.abs(q) * .12 + Math.sin(t * 1.1 + j) * .05, j * .05, 0, -.2, -q * .12, wide ? 2 : 1.4); }
        else if (k === 1) { const sIdx = j % 2, lv = Math.floor(j / 2); o.set(R.x + (sIdx ? .75 : -.75), R.y - (wide ? 2.2 : 1.6) + lv * .1, 1.3, 0, it.seed[0] * 3, 0, wide ? 1.2 : .9); }
        else o.set(R.x + Math.cos(j * 1.9) * 5, R.y + Math.sin(j * 2.3) * 3, -9, t * .3, t * .4, 0, 1);
        return o;
      }
      if (i === 3) { // barisan bergelombang, bergeser saat scroll
        const span = wide ? 20 : 8, off = (sy * .004) % span;
        let x = (n / 18) * span + off; x = ((x % span) + span) % span - span / 2;
        o.set(x, (wide ? -4.4 : -4.6) + Math.sin(n * .8 + t * 1.6) * .22 + .35, -.5, k === 1 ? Math.PI / 2 : t * .6, t * .9 + n, 0, wide ? .95 : .7);
        return o;
      }
      // 4: menyebar ke belakang
      o.set((it.seed[0] - .5) * 26, (it.seed[1] - .5) * 14, -11 - it.seed[2] * 6, t * .3 + n, t * .4, 0, 1);
      return o;
    }
    function cartState(i, t, sy, ptrX, o){
      if (i === 0) { const c = wide ? X : 0, s = wide ? 2.2 : 2.4, lo = wide ? c - .9 : c - s; o.x = ptrX !== null ? Math.max(lo, Math.min(c + s, ptrX)) : c + .6 + Math.sin(t * .4) * 1.4; o.y = wide ? GROUND : 1.3; o.z = 0; o.s = 1; return o; }
      if (i === 5) { const s = wide ? 5 : 2.4; o.x = ptrX !== null ? Math.max(-s, Math.min(s, ptrX)) : Math.sin(t * .35) * s * .6; o.y = wide ? -.9 : 1.8; o.z = 0; o.s = wide ? .9 : 1; return o; }
      if (i === 1) { o.x = wide ? -XF : 0; o.y = wide ? GROUND + .2 : 1.2; o.z = -.6; o.s = wide ? 1 : .001; return o; }
      if (i === 2) { o.x = wide ? XF - 3 : 0; o.y = wide ? GROUND + .2 : 1.2; o.z = -1; o.s = wide ? .9 : .001; return o; }
      if (i === 3) { const span = wide ? 16 : 6; let x = (sy * .006) % span; o.x = x - span / 2; o.y = wide ? GROUND - .6 : -5.2; o.z = .8; o.s = wide ? .65 : .5; return o; }
      o.x = 0; o.y = GROUND; o.z = -9; o.s = .8; return o;
    }
    const FA = { set(x,y,z,rx,ry,rz,s){ this.x=x; this.y=y; this.z=z; this.rx=rx; this.ry=ry; this.rz=rz; this.s=s; return this; } };
    const fA = Object.create(FA), fB = Object.create(FA), cA = {}, cB = {};

    // ---------- input ----------
    const ptr = { x:0, y:0, sx:0, sy:0, active:false };
    addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; ptr.active = true; }, { passive:true });
    lifecycle.onDocument('pointerleave', () => ptr.active = false);
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3();
    const glow = document.querySelector('.glow');
    let lastScroll = scrollY, vel = 0, prog = progress(), lastT = 0, running = true, prevRain = 1;
    const clock = new THREE.Clock();

    function frame(){
      const t = reduceMotion ? 20 : clock.getElapsedTime(), m = reduceMotion ? 0 : 1;
      const dt = Math.min(Math.max(t - lastT, .001), .05); lastT = t;
      const k = 1 - Math.pow(.0006, dt), tx = ptr.active ? ptr.x : 0, ty = ptr.active ? ptr.y : 0;
      ptr.sx += (tx - ptr.sx) * k; ptr.sy += (ty - ptr.sy) * k;
      const sy = scrollY, raw = (sy - lastScroll) / dt; lastScroll = sy; vel += (raw - vel) * Math.min(1, dt * 6);
      prog += (progress() - prog) * (reduceMotion ? 1 : Math.min(1, dt * 5));
      const i0 = Math.floor(prog), i1 = Math.min(5, i0 + 1), f = smooth(prog - i0);
      const rainW = lerp(isRain(i0) ? 1 : 0, isRain(i1) ? 1 : 0, f);
      rainC = prog < 3 ? (wide ? X : 0) : 0; rainS = prog < 3 ? 2.4 : (wide ? 5 : 2.4); if (prog < 3 && wide) rainC = X + .7;

      camera.position.set(ptr.sx * 1.2, .6 - ptr.sy * .8, 15); camera.lookAt(look.set(0, -.4, 0));
      scene.updateMatrixWorld();

      // keranjang
      let px = null;
      if (ptr.active) { ndc.set(ptr.x, -ptr.y); ray.setFromCamera(ndc, camera); if (ray.ray.intersectPlane(plane, hit)) px = hit.x; }
      cartState(i0, t, sy, px, cA); cartState(i1, t, sy, px, cB);
      const prevX = cart.position.x;
      const tX = lerp(cA.x, cB.x, f);
      cartX += (tX - cartX) * Math.min(1, dt * (rainW > .5 ? 9 : 6));
      cartV = (cartX - prevX) / Math.max(dt, .001);
      bounce *= Math.pow(.04, dt);
      cart.position.set(cartX, lerp(cA.y, cB.y, f) + Math.abs(Math.sin(t * 14)) * bounce * .35, lerp(cA.z, cB.z, f));
      cart.scale.setScalar(Math.max(.001, lerp(cA.s, cB.s, f) * ease(t / .8)));
      body.rotation.z = Math.max(-.22, Math.min(.22, -cartV * .035));
      wheels.forEach(w => w.rotation.y -= (cartV * dt) / .22);
      if (rainW < .5 && caught) releaseAll(false);
      if (overflowAt && K_now() > overflowAt) { overflowAt = 0; releaseAll(true); bounce = 1; }

      items.forEach(it => {
        // fisika (selalu berjalan)
        if (it.state === 'fall' && !reduceMotion) {
          it.vy -= 5.2 * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.vx *= Math.pow(.6, dt);
          it.rx += it.sx * dt; it.ry += it.sy * dt; it.rz += it.sz * dt;
          const topY = cart.position.y + 2.25 * cart.scale.y;
          if (rainW > .8 && it.vy < 0 && it.y < topY + .2 && it.y > topY - .5 && Math.abs(it.x - cart.position.x) < 1.3 && caught < slots.length) {
            it.state = 'caught'; it.slot = caught++; bounce = Math.max(bounce, .5);
            if (caught >= slots.length) overflowAt = K_now() + .7;
          } else if (it.y < GROUND + .3) { it.state = 'ground'; it.y = GROUND + .3; it.timer = 1.2; }
        } else if (it.state === 'ground' && !reduceMotion) { it.timer -= dt; it.s = Math.max(0, Math.min(1, it.timer / .5)); if (it.timer <= 0) spawn(it); }
        let px2 = it.x, py = it.y, pz = it.z, rx = it.rx, ry = it.ry, rz = it.rz, ps = it.state === 'ground' ? it.s : 1;
        if (it.state === 'caught') { const sl = slots[it.slot]; px2 = cart.position.x + sl.x; py = cart.position.y + sl.y; pz = cart.position.z + sl.z; rx = it.type === 1 ? 0 : .2; rz = body.rotation.z; }
        const a = isRain(i0) ? null : form(i0, it, t, sy, fA), b = isRain(i1) ? null : form(i1, it, t, sy, fB);
        const A = a || { x:px2, y:py, z:pz, rx, ry, rz, s:ps }, B = b || { x:px2, y:py, z:pz, rx, ry, rz, s:ps };
        // dorongan kursor pada formasi
        it.mesh.getWorldPosition(tmp); tmp.project(camera);
        const d = Math.hypot((tmp.x - ptr.x) * camera.aspect, tmp.y + ptr.y), fp = ptr.active && rainW < .5 ? Math.max(0, 1 - d / .09) : 0;
        it.push += (fp - it.push) * Math.min(1, dt * 10);
        it.mesh.position.set(lerp(A.x, B.x, f), lerp(A.y, B.y, f) + it.push * .35, lerp(A.z, B.z, f) + it.push * .8);
        const tilt = Math.max(-.4, Math.min(.4, vel / 2600)) * (1 - rainW) * m;
        it.mesh.rotation.set(lerp(A.rx, B.rx, f) + tilt, lerp(A.ry, B.ry, f) + it.push * 2, lerp(A.rz, B.rz, f));
        it.mesh.scale.setScalar(Math.max(.001, lerp(A.s, B.s, f) * (1 + it.push * .3)));
      });

      cart.getWorldPosition(tmp); tmp.y += 1.4; tmp.project(camera);
      glow.style.setProperty('--gx', ((tmp.x + 1) * 50).toFixed(1) + '%'); glow.style.setProperty('--gy', ((1 - tmp.y) * 50).toFixed(1) + '%');
      renderer.render(scene, camera);
    }
    const K_now = () => performance.now() / 1000;
    addEventListener('pointerdown', e => {
      if (e.target.closest('a, button, .panel, .step, details, .box, .copy')) return;
      let n = 0; items.forEach(it => { if (it.state !== 'caught' && n < 4) { spawn(it, cart.position.x + (Math.random() - .5) * .8, 6 + n * 1.1); n++; } });
    });
    function loop(){ if (!running) return; frame(); requestAnimationFrame(loop); }
    lifecycle.onDocument('visibilitychange', () => { if (document.hidden) running = false; else if (!running) { running = true; lastT = clock.getElapsedTime(); requestAnimationFrame(loop); } });
    requestAnimationFrame(() => { canvas.classList.add('ready'); loop(); });
  })();

}
