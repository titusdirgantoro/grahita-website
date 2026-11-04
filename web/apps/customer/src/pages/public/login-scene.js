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
     OPSI 2 — Keranjang Belanja (tangkap produk yang jatuh)
     ========================================================= */
  function SCENE(K){
    const { scene, camera, ptr, C, ease } = K;
    scene.fog = new THREE.Fog(0xf5f1ff, 22, 44);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xdcd0fa, .9));
    const sun = new THREE.DirectionalLight(0xffffff, .75); sun.position.set(-5, 10, 9); scene.add(sun);
    const std = (c, r = .5, m = 0) => new THREE.MeshStandardMaterial({ color:c, roughness:r, metalness:m });
    const boxTex = makeBoxTex();
    const invTex = [makeInvoiceTex('#4d2980'), makeInvoiceTex('#6a3cc0')];

    const world = new THREE.Group(); scene.add(world);
    const GROUND = -4.75;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshBasicMaterial({ map:K.radialTex('106,60,192', .22), transparent:true, depthWrite:false }));
    floor.rotation.x = -Math.PI / 2; floor.scale.set(1.5, .6, 1); floor.position.y = GROUND; world.add(floor);

    // ---- keranjang
    const cart = new THREE.Group(); cart.position.y = GROUND; world.add(cart);
    const body = new THREE.Group(); cart.add(body);
    const bGeo = new THREE.CylinderGeometry(1.75, 1.25, 1.45, 4, 1, true); bGeo.rotateY(Math.PI / 4);
    const basket = new THREE.Mesh(bGeo, new THREE.MeshStandardMaterial({ color:0xd9ccff, roughness:.4, transparent:true, opacity:.4, side:THREE.DoubleSide, depthWrite:false }));
    basket.position.y = 1.55; body.add(basket);
    const wireMat = new THREE.LineBasicMaterial({ color:C.purple });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(1.75, 1.25, 1.45, 4, 1, false).rotateY(Math.PI / 4)), wireMat); edges.position.y = 1.55; body.add(edges);
    // jeruji vertikal & horizontal
    for (let h = 1; h <= 3; h++) {
      const y = -.725 + h * 1.45 / 4, r = 1.25 + (1.75 - 1.25) * (h / 4);
      const sq = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[1,1],[1,-1],[-1,-1],[-1,1]].map(([a,b]) => new THREE.Vector3(a * r / Math.SQRT2 * 1, y, b * r / Math.SQRT2))), wireMat);
      sq.position.y = 1.55; body.add(sq);
    }
    for (let side = 0; side < 4; side++) for (let k = 1; k < 5; k++) {
      const f = k / 5, top = 1.75 / Math.SQRT2, bot = 1.25 / Math.SQRT2;
      const pts = [];
      [[-1,-1,1,-1],[1,-1,1,1],[1,1,-1,1],[-1,1,-1,-1]].slice(side, side + 1).forEach(([x1,z1,x2,z2]) => {
        const xa = x1 + (x2 - x1) * f, za = z1 + (z2 - z1) * f;
        pts.push(new THREE.Vector3(xa * bot, -.725, za * bot), new THREE.Vector3(xa * top, .725, za * top));
      });
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat); ln.position.y = 1.55; body.add(ln);
    }
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(1.8, .08, 1.8), std(C.purple, .5)); bottom.position.y = .85; body.add(bottom);
    const rimTop = new THREE.Mesh(new THREE.TorusGeometry(1.75, .05, 8, 4), std(C.yellow, .35, .4)); rimTop.rotation.set(Math.PI / 2, 0, Math.PI / 4); rimTop.position.y = 2.28; body.add(rimTop);
    const frame = std(C.purple, .45, .3);
    [[-.85, .7], [.85, .7], [-.85, -.7], [.85, -.7]].forEach(([x, z]) => { const leg = new THREE.Mesh(new THREE.BoxGeometry(.07, .62, .07), frame); leg.position.set(x, .53, z); body.add(leg); });
    const wheels = [];
    [[-.85, .7], [.85, .7], [-.85, -.7], [.85, -.7]].forEach(([x, z]) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, .14, 20), std(0x2a1a4a, .6)); w.rotation.x = Math.PI / 2; w.position.set(x, .22, z); cart.add(w); wheels.push(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, .16, 12), std(C.yellow, .4)); hub.rotation.x = Math.PI / 2; hub.position.copy(w.position); cart.add(hub);
    });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(.9, .07, .07), frame); bar.position.set(-1.65, 2.35, 0); bar.rotation.z = -.35; body.add(bar);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 1.9, 16), std(C.yellow, .35, .3)); handle.rotation.x = Math.PI / 2; handle.position.set(-2.05, 2.5, 0); body.add(handle);
    const cartShadow = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32), new THREE.MeshBasicMaterial({ map:K.radialTex('77,41,128', .45), transparent:true, depthWrite:false }));
    cartShadow.rotation.x = -Math.PI / 2; cartShadow.position.y = .01; cart.add(cartShadow);

    // ---- barang jatuh
    const boxGeo = new THREE.BoxGeometry(.62, .62, .62), coinGeo = new THREE.CylinderGeometry(.34, .34, .09, 28), cardGeo = new THREE.PlaneGeometry(.62, .82);
    const coinMats = [std(C.purple2, .4, .2), new THREE.MeshStandardMaterial({ color:C.yellow, roughness:.35, metalness:.25, emissive:0x5a4a00, emissiveIntensity:.25 })]; coinMats.push(coinMats[1]);
    const items = [];
    for (let i = 0; i < 18; i++) {
      const type = i % 3; // 0 kotak, 1 koin, 2 invoice
      const mesh = type === 0 ? new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ map:boxTex, roughness:.6 }))
                : type === 1 ? new THREE.Mesh(coinGeo, coinMats)
                : new THREE.Mesh(cardGeo, new THREE.MeshBasicMaterial({ map:invTex[i % 2], side:THREE.DoubleSide, transparent:true }));
      world.add(mesh);
      items.push({ mesh, type, state:'fall', x:0, y:0, z:0, vx:0, vy:0, rx:0, ry:0, rz:0, sx:0, sy:0, sz:0, slot:-1, timer:0, s:1 });
    }
    let W = 8;
    function spawn(it, x, y){
      it.state = 'fall'; it.x = x ?? (Math.random() * 2 - 1) * W; it.y = y ?? (7 + Math.random() * 5); it.z = (Math.random() - .5) * 1.2;
      it.vx = 0; it.vy = -Math.random() * 1.5; it.sx = (Math.random() - .5) * 3; it.sy = (Math.random() - .5) * 3; it.sz = (Math.random() - .5) * 3; it.s = 1; it.slot = -1;
    }
    items.forEach((it, i) => { spawn(it); it.y = 4 + i * .9; });
    const slots = []; for (let l = 0; l < 3; l++) for (let r = 0; r < 3; r++) slots.push(new THREE.Vector3((r - 1) * .55 + (l % 2) * .12, 1.05 + l * .42, ((r * 2 + l) % 3 - 1) * .4));
    let caught = 0, cartX = 0, cartV = 0, bounce = 0;
    function overflow(){
      items.forEach(it => { if (it.state === 'caught') { it.state = 'fall'; it.vy = 5 + Math.random() * 3; it.vx = (Math.random() - .5) * 6; it.x = cartX + slots[it.slot].x; it.y = GROUND + slots[it.slot].y; it.slot = -1; } });
      caught = 0; bounce = 1; ptr.pulse = 1;
    }

    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3(), look = new THREE.Vector3();
    return {
      resize(w, h, wide){ camera.fov = wide ? 40 : 58; W = wide ? 8.5 : 3.4; world.scale.setScalar(wide ? 1 : .75); world.position.y = wide ? 0 : -.6; },
      click(){ for (let k = 0; k < 3; k++) { const it = items.find(i => i.state === 'ground') || items.find(i => i.state === 'fall' && i.y > 4); if (it) spawn(it, cartX + (Math.random() - .5) * .8, 6 + k * 1.2); } },
      login(){ let n = 0; items.forEach(it => { if (it.state !== 'caught' && n < 9) { spawn(it, cartX + (Math.random() - .5) * .9, 6 + n * .9); n++; } }); bounce = 1; },
      key(){ bounce = Math.max(bounce, .35); },
      update(t, dt, m){
        camera.position.set(ptr.sx * 1.2, .6 - ptr.sy * .8, 15); camera.lookAt(look.set(0, -.6, 0));
        scene.updateMatrixWorld();
        // keranjang mengikuti kursor secara horizontal
        let target = Math.sin(t * .35) * W * .55 * m;
        if (ptr.active) {
          ndc.set(ptr.x, -ptr.y); ray.setFromCamera(ndc, camera);
          if (ray.ray.intersectPlane(plane, hit)) target = Math.max(-W, Math.min(W, hit.x / world.scale.x));
        }
        const prev = cartX;
        cartX += (target - cartX) * Math.min(1, dt * 9);
        cartV = (cartX - prev) / Math.max(dt, .001);
        bounce *= Math.pow(.04, dt);
        cart.position.set(cartX, GROUND + Math.abs(Math.sin(t * 14)) * bounce * .35, 0);
        body.rotation.z = Math.max(-.22, Math.min(.22, -cartV * .035));
        wheels.forEach(w => w.rotation.y -= (cartV * dt) / .22);
        cart.scale.setScalar(.8 + .2 * ease(t / .8));
        // barang
        items.forEach(it => {
          if (it.state === 'fall') {
            it.vy -= 5.2 * dt * (m || 1); it.x += it.vx * dt; it.y += it.vy * dt; it.vx *= Math.pow(.6, dt);
            it.rx += it.sx * dt; it.ry += it.sy * dt; it.rz += it.sz * dt;
            const top = GROUND + 2.25;
            if (it.vy < 0 && it.y < top + .2 && it.y > top - .5 && Math.abs(it.x - cartX) < 1.3 && caught < slots.length) {
              it.state = 'caught'; it.slot = caught++; bounce = Math.max(bounce, .5);
              if (caught >= slots.length) lifecycle.delay(overflow, 700);
            } else if (it.y < GROUND + .3) { it.state = 'ground'; it.y = GROUND + .3; it.timer = 1.4; }
            it.mesh.position.set(it.x, it.y, it.z);
            it.mesh.rotation.set(it.rx, it.ry, it.rz);
          } else if (it.state === 'caught') {
            const sl = slots[it.slot];
            it.mesh.position.set(cartX + sl.x, cart.position.y + sl.y, sl.z);
            it.mesh.rotation.set(it.type === 1 ? 0 : .2, it.ry, body.rotation.z);
          } else {
            it.timer -= dt; it.s = Math.max(0, Math.min(1, it.timer / .5));
            if (it.timer <= 0) spawn(it);
          }
          it.mesh.scale.setScalar(Math.max(.001, it.state === 'ground' ? it.s : 1));
        });
      }
    };
  }


  /* =========================================================
     THREE.JS — kerangka bersama
     ========================================================= */
  (function(){
    const canvas = document.getElementById('scene');
    if (typeof THREE === 'undefined') { document.documentElement.classList.add('no-webgl'); return; }
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:'high-performance' }); }
    catch (e) { document.documentElement.classList.add('no-webgl'); return; }
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene(); lifecycle.manageScene(scene, renderer);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
    const ptr = { x:0, y:0, sx:0, sy:0, active:false, pulse:0 };
    addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; ptr.active = true; }, { passive:true });
    lifecycle.onDocument('pointerleave', () => ptr.active = false);
    addEventListener('blur', () => ptr.active = false);
    const tmp = new THREE.Vector3();
    const K = {
      scene, camera, renderer, ptr, reduceMotion, wide:true,
      C:{ yellow:0xfedb03, yellowDeep:0xe0b800, purple:0x4d2980, purple2:0x6a3cc0, lav:0xcbb8f2 },
      ease: t => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3),
      now: () => performance.now() / 1000,
      screenDist(obj){ obj.getWorldPosition(tmp); tmp.project(camera); return Math.hypot((tmp.x - ptr.x) * camera.aspect, tmp.y + ptr.y); },
      screenPos(obj, out){ obj.getWorldPosition(out); return out.project(camera); },
      radialTex(rgb, a0){
        const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
        const grd = g.createRadialGradient(128,128,6,128,128,128);
        grd.addColorStop(0,`rgba(${rgb},${a0})`); grd.addColorStop(.5,`rgba(${rgb},${a0*.35})`); grd.addColorStop(1,`rgba(${rgb},0)`);
        g.fillStyle = grd; g.fillRect(0,0,256,256); return new THREE.CanvasTexture(c);
      },
      markTex: null
    };
    K.markTex = new THREE.TextureLoader().load('/branch-design/mark-grahita.png'); K.markTex.anisotropy = 4; lifecycle.onCleanup(() => K.markTex.dispose());
    const S = SCENE(K);
    function resize(){
      const w = innerWidth, h = innerHeight;
      renderer.setSize(w, h, false); camera.aspect = w / h; K.wide = w > 980;
      if (S.resize) S.resize(w, h, K.wide);
      camera.updateProjectionMatrix();
    }
    addEventListener('resize', resize); resize();
    addEventListener('pointerdown', e => { if (e.target.closest('.card, a, button, input, label')) return; ptr.pulse = 1; if (S.click) S.click(); });
    addEventListener('grahita:login', () => { ptr.pulse = 1; if (S.login) S.login(); });
    addEventListener('grahita:key', () => { if (S.key) S.key(); });
    const clock = new THREE.Clock();
    let lastT = 0, running = true;
    function frame(){
      const t = reduceMotion ? 20 : clock.getElapsedTime(), m = reduceMotion ? 0 : 1;
      const dt = reduceMotion ? 0.016 : Math.min(Math.max(t - lastT, 0), 0.05); lastT = t;
      const k = 1 - Math.pow(0.0006, dt);
      const tx = ptr.active ? ptr.x : 0, ty = ptr.active ? ptr.y : 0;
      ptr.sx += (tx - ptr.sx) * k; ptr.sy += (ty - ptr.sy) * k;
      ptr.pulse *= Math.pow(0.05, dt);
      S.update(t, reduceMotion ? 0 : dt, m);
      renderer.render(scene, camera);
    }
    function loop(){ if (!running) return; frame(); requestAnimationFrame(loop); }
    lifecycle.onDocument('visibilitychange', () => {
      if (document.hidden) running = false;
      else if (!running) { running = true; lastT = clock.getElapsedTime(); requestAnimationFrame(loop); }
    });
    requestAnimationFrame(() => { canvas.classList.add('ready'); loop(); });
  })();

}
